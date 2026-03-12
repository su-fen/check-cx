package scheduler

import (
	"context"
	"log"
	"math/rand"
	"sync"
	"time"

	"github.com/check-cx/check-cx/backend/internal/checker"
	"github.com/check-cx/check-cx/backend/internal/models"
)

// DBInterface defines what the scheduler needs from the database layer.
type DBInterface interface {
	GetAllEnabled(ctx context.Context) ([]models.Endpoint, error)
	InsertResult(ctx context.Context, result *models.CheckResult) error
}

// BrokerInterface defines what the scheduler needs from the SSE broker.
type BrokerInterface interface {
	Publish(event models.SSEEvent)
}

// LeaderElector optionally gates jobs to a single leader instance.
type LeaderElector interface {
	WithLock(ctx context.Context, fn func(context.Context)) (ok bool, err error)
}

// Scheduler periodically checks all enabled endpoints.
type Scheduler struct {
	db          DBInterface
	broker      BrokerInterface
	checker     *checker.Dispatcher
	interval    time.Duration
	concurrency int
	degradedMs  int
	leader      LeaderElector
	stopCh      chan struct{}
	doneCh      chan struct{}
	updateCh    chan struct{}
	mu          sync.RWMutex
}

// NewScheduler creates a new Scheduler.
func NewScheduler(db DBInterface, dispatcher *checker.Dispatcher, broker BrokerInterface, interval time.Duration, concurrency int, degradedThresholdMs int, leader LeaderElector) *Scheduler {
	if interval <= 0 {
		interval = 5 * time.Minute
	}
	if concurrency < 1 {
		concurrency = 1
	}
	if dispatcher == nil {
		// Should never happen; keep a safe default.
		dispatcher = checker.NewDispatcher(5*time.Second, 30*time.Second, degradedThresholdMs)
	}
	return &Scheduler{
		db:          db,
		checker:     dispatcher,
		broker:      broker,
		interval:    interval,
		concurrency: concurrency,
		degradedMs:  degradedThresholdMs,
		leader:      leader,
		stopCh:      make(chan struct{}),
		doneCh:      make(chan struct{}),
		updateCh:    make(chan struct{}, 1),
	}
}

func (s *Scheduler) getInterval() time.Duration {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.interval <= 0 {
		return 5 * time.Minute
	}
	return s.interval
}

func (s *Scheduler) notifyUpdate() {
	select {
	case s.updateCh <- struct{}{}:
	default:
	}
}

// Run starts the scheduler. It runs the first check immediately, then on a ticker.
func (s *Scheduler) Run() {
	go func() {
		defer close(s.doneCh)

		// Run first check immediately
		s.runCycle()

		ticker := time.NewTicker(s.getInterval())
		defer ticker.Stop()

		for {
			select {
			case <-s.stopCh:
				return
			case <-ticker.C:
				s.runCycle()
			case <-s.updateCh:
				ticker.Stop()
				ticker = time.NewTicker(s.getInterval())
			}
		}
	}()
}

// Stop signals the scheduler to stop and waits for the current cycle to finish.
func (s *Scheduler) Stop() {
	close(s.stopCh)
	<-s.doneCh
}

func (s *Scheduler) runCycle() {
	ctx := context.Background()

	if s.leader != nil {
		ok, err := s.leader.WithLock(ctx, s.runCycleWithContext)
		if err != nil {
			log.Printf("[scheduler] leader election error: %v", err)
			return
		}
		if !ok {
			log.Printf("[scheduler] skipping cycle (not leader)")
			return
		}
		return
	}

	s.runCycleWithContext(ctx)
}

func (s *Scheduler) runCycleWithContext(ctx context.Context) {
	endpoints, err := s.db.GetAllEnabled(ctx)
	if err != nil {
		log.Printf("[scheduler] error fetching endpoints: %v", err)
		return
	}

	s.mu.RLock()
	concurrency := s.concurrency
	dispatcher := s.checker
	s.mu.RUnlock()

	if concurrency < 1 {
		concurrency = 1
	}

	sem := make(chan struct{}, concurrency)
	var wg sync.WaitGroup

	for _, ep := range endpoints {
		ep := ep // capture loop variable

		wg.Add(1)
		sem <- struct{}{} // acquire semaphore

		go func() {
			defer wg.Done()
			defer func() { <-sem }() // release semaphore
			defer func() {
				if r := recover(); r != nil {
					log.Printf("[scheduler] panic checking endpoint %s: %v", ep.ID, r)
				}
			}()

			// Handle maintenance endpoints
			if ep.IsMaintenance {
				result := &models.CheckResult{
					EndpointID: ep.ID,
					CheckedAt:  time.Now(),
					Status:     "maintenance",
				}
				if err := s.db.InsertResult(ctx, result); err != nil {
					log.Printf("[scheduler] error inserting maintenance result for %s: %v", ep.ID, err)
				}
				s.broker.Publish(models.SSEEvent{
					Type: "check_result",
					Data: result,
				})
				return
			}

			// Add random jitter 0-5 seconds
			jitter := time.Duration(rand.Intn(5000)) * time.Millisecond
			time.Sleep(jitter)

			result := dispatcher.RunCheck(ctx, ep)

			if err := s.db.InsertResult(ctx, result); err != nil {
				log.Printf("[scheduler] error inserting result for %s: %v", ep.ID, err)
			}

			s.broker.Publish(models.SSEEvent{
				Type: "check_result",
				Data: result,
			})
		}()
	}

	wg.Wait()
}

// TriggerCheck runs a check cycle asynchronously.
func (s *Scheduler) TriggerCheck() {
	go s.runCycle()
}

// UpdateSettings applies runtime check settings without requiring a restart.
// Current checks may continue using the previous settings; changes apply to the
// next runs/cycles.
func (s *Scheduler) UpdateSettings(interval time.Duration, concurrency int, pingTimeout time.Duration, checkTimeout time.Duration) {
	if interval <= 0 {
		interval = 5 * time.Minute
	}
	if concurrency < 1 {
		concurrency = 1
	}
	if pingTimeout < 0 {
		pingTimeout = 0
	}
	if checkTimeout < 0 {
		checkTimeout = 0
	}

	// Swap dispatcher so concurrent checks don't race on mutable timeout fields.
	dispatcher := checker.NewDispatcher(pingTimeout, checkTimeout, s.degradedMs)

	s.mu.Lock()
	intervalChanged := s.interval != interval
	s.interval = interval
	s.concurrency = concurrency
	s.checker = dispatcher
	s.mu.Unlock()

	if intervalChanged {
		s.notifyUpdate()
	}
}

// RunSingleCheck runs a check for a single endpoint and returns the result.
func (s *Scheduler) RunSingleCheck(ctx context.Context, ep models.Endpoint) *models.CheckResult {
	s.mu.RLock()
	dispatcher := s.checker
	s.mu.RUnlock()
	return dispatcher.RunCheck(ctx, ep)
}
