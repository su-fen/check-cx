package checker

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"
	"time"

	"github.com/check-cx/check-cx/backend/internal/models"
)

// Checker defines the interface for all API checkers.
type Checker interface {
	Check(ctx context.Context, ep models.Endpoint) (*models.CheckResult, error)
}

// Dispatcher routes endpoints to the appropriate checker and runs checks.
type Dispatcher struct {
	checkers            map[string]Checker
	pingTimeout         time.Duration
	checkTimeout        time.Duration
	degradedThresholdMs int
}

// NewDispatcher creates a new Dispatcher with all registered checkers.
func NewDispatcher(pingTimeout time.Duration, checkTimeout time.Duration, degradedThresholdMs int) *Dispatcher {
	d := &Dispatcher{
		checkers:            make(map[string]Checker),
		pingTimeout:         pingTimeout,
		checkTimeout:        checkTimeout,
		degradedThresholdMs: degradedThresholdMs,
	}
	d.checkers["anthropic"] = &AnthropicChecker{}
	d.checkers["openai_responses"] = &OpenAIResponsesChecker{}
	d.checkers["openai_chat"] = &OpenAIChatChecker{}
	d.checkers["gemini_native"] = &GeminiNativeChecker{}
	d.checkers["gemini_compat"] = &GeminiCompatChecker{}
	return d
}

// Dispatch determines which checker to use based on endpoint type and URL.
func (d *Dispatcher) Dispatch(ep models.Endpoint) Checker {
	switch ep.Type {
	case "anthropic":
		return d.checkers["anthropic"]
	case "openai":
		if strings.Contains(ep.EndpointURL, "/responses") {
			return d.checkers["openai_responses"]
		}
		return d.checkers["openai_chat"]
	case "gemini":
		if strings.Contains(ep.EndpointURL, "generateContent") {
			return d.checkers["gemini_native"]
		}
		return d.checkers["gemini_compat"]
	default:
		return d.checkers["openai_chat"]
	}
}

// RunCheck performs ping + API check for an endpoint.
func (d *Dispatcher) RunCheck(ctx context.Context, ep models.Endpoint) *models.CheckResult {
	result := &models.CheckResult{
		EndpointID: ep.ID,
		CheckedAt:  time.Now(),
	}

	pingMs := d.measurePing(ep.EndpointURL)
	result.PingMs = pingMs

	checkCtx := ctx
	if d.checkTimeout > 0 {
		var cancel context.CancelFunc
		checkCtx, cancel = context.WithTimeout(ctx, d.checkTimeout)
		defer cancel()
	}

	checker := d.Dispatch(ep)
	apiResult, err := checker.Check(checkCtx, ep)
	if err != nil {
		result.Status = classifyRequestError(err)
		errMsg := err.Error()
		result.ErrorMessage = &errMsg
	} else {
		result.Status = apiResult.Status
		result.StatusCode = apiResult.StatusCode
		result.LatencyMs = apiResult.LatencyMs
		if apiResult.ErrorMessage != nil {
			result.ErrorMessage = apiResult.ErrorMessage
		}
		if apiResult.ResponseBody != nil {
			result.ResponseBody = apiResult.ResponseBody
		}
	}

	if result.Status == "ok" && d.degradedThresholdMs > 0 && result.LatencyMs != nil && *result.LatencyMs > d.degradedThresholdMs {
		result.Status = "degraded"
	}

	return result
}

func classifyRequestError(err error) string {
	if err == nil {
		return "error"
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return "timeout"
	}
	var netErr interface{ Timeout() bool }
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "timeout"
	}
	return "error"
}

// measurePing does a TCP connect to measure network latency.
func (d *Dispatcher) measurePing(endpointURL string) *int {
	parsed, err := url.Parse(endpointURL)
	if err != nil {
		return nil
	}

	host := parsed.Hostname()
	port := parsed.Port()
	if port == "" {
		switch parsed.Scheme {
		case "https":
			port = "443"
		case "http":
			port = "80"
		default:
			port = "443"
		}
	}

	addr := fmt.Sprintf("%s:%s", host, port)
	start := time.Now()
	conn, err := net.DialTimeout("tcp", addr, d.pingTimeout)
	if err != nil {
		return nil
	}
	defer conn.Close()

	ms := int(time.Since(start).Milliseconds())
	return &ms
}
