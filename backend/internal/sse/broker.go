package sse

import (
	"sync"
	"time"

	"github.com/check-cx/check-cx/backend/internal/models"
)

// Broker is an SSE fan-out broker.
type Broker struct {
	clients    map[chan models.SSEEvent]struct{}
	register   chan chan models.SSEEvent
	unregister chan chan models.SSEEvent
	broadcast  chan models.SSEEvent
	mu         sync.RWMutex
}

// NewBroker creates a new SSE broker.
func NewBroker() *Broker {
	return &Broker{
		clients:    make(map[chan models.SSEEvent]struct{}),
		register:   make(chan chan models.SSEEvent),
		unregister: make(chan chan models.SSEEvent),
		broadcast:  make(chan models.SSEEvent, 256),
	}
}

// Run starts the broker's background event loop.
func (b *Broker) Run() {
	heartbeat := time.NewTicker(30 * time.Second)
	defer heartbeat.Stop()

	for {
		select {
		case ch := <-b.register:
			b.mu.Lock()
			b.clients[ch] = struct{}{}
			b.mu.Unlock()

		case ch := <-b.unregister:
			b.mu.Lock()
			if _, ok := b.clients[ch]; ok {
				delete(b.clients, ch)
				close(ch)
			}
			b.mu.Unlock()

		case event := <-b.broadcast:
			b.mu.RLock()
			for ch := range b.clients {
				select {
				case ch <- event:
				default:
					// Drop message if client buffer is full
				}
			}
			b.mu.RUnlock()

		case <-heartbeat.C:
			b.mu.RLock()
			for ch := range b.clients {
				select {
				case ch <- models.SSEEvent{Type: "heartbeat", Data: nil}:
				default:
				}
			}
			b.mu.RUnlock()
		}
	}
}

// Subscribe creates a new client channel and registers it.
func (b *Broker) Subscribe() chan models.SSEEvent {
	ch := make(chan models.SSEEvent, 64)
	b.register <- ch
	return ch
}

// Unsubscribe removes a client channel.
func (b *Broker) Unsubscribe(ch chan models.SSEEvent) {
	b.unregister <- ch
}

// Publish sends an event to all connected clients.
func (b *Broker) Publish(event models.SSEEvent) {
	b.broadcast <- event
}
