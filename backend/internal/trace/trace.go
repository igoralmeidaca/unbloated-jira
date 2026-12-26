package trace

import (
	"context"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	RequestHeader  = "X-Trace"
	ResponseHeader = "X-Trace-Spans"
	maxSpans       = 32
	maxLabelLen    = 140
)

type Span struct {
	Name       string  `json:"name"`
	Kind       string  `json:"kind"`
	StartMs    float64 `json:"startMs"`
	DurationMs float64 `json:"durationMs"`
	Status     int     `json:"status,omitempty"`
	Bytes      int64   `json:"bytes,omitempty"`
	Hit        *bool   `json:"hit,omitempty"`
	Error      string  `json:"error,omitempty"`
}

type Payload struct {
	DurationMs float64 `json:"durationMs"`
	Spans      []Span  `json:"spans,omitempty"`
}

type contextKey struct{}

type Recorder struct {
	mu    sync.Mutex
	start time.Time
	spans []Span
}

func WithRecorder(ctx context.Context) (context.Context, *Recorder) {
	rec := &Recorder{start: time.Now()}
	return context.WithValue(ctx, contextKey{}, rec), rec
}

func FromContext(ctx context.Context) *Recorder {
	if ctx == nil {
		return nil
	}
	rec, _ := ctx.Value(contextKey{}).(*Recorder)
	return rec
}

func (r *Recorder) Record(span Span) {
	if r == nil {
		return
	}
	span.Name = sanitize(span.Name)
	span.Error = sanitize(span.Error)
	span.StartMs = roundMs(span.StartMs)
	span.DurationMs = roundMs(span.DurationMs)
	r.mu.Lock()
	if len(r.spans) < maxSpans {
		r.spans = append(r.spans, span)
	}
	r.mu.Unlock()
}

func (r *Recorder) RecordCache(name string, started time.Time, hit bool, err error) {
	if r == nil {
		return
	}
	span := Span{
		Name:       name,
		Kind:       "cache",
		StartMs:    sinceMs(r.start, started),
		DurationMs: float64(time.Since(started)) / float64(time.Millisecond),
		Hit:        &hit,
	}
	if err != nil {
		span.Error = err.Error()
	}
	r.Record(span)
}

func (r *Recorder) Snapshot() Payload {
	if r == nil {
		return Payload{}
	}
	r.mu.Lock()
	spans := make([]Span, len(r.spans))
	copy(spans, r.spans)
	duration := float64(time.Since(r.start)) / float64(time.Millisecond)
	r.mu.Unlock()
	return Payload{
		DurationMs: roundMs(duration),
		Spans:      spans,
	}
}

func (r *Recorder) Encode() string {
	data, err := json.Marshal(r.Snapshot())
	if err != nil {
		return ""
	}
	return string(data)
}

type roundTripper struct {
	base http.RoundTripper
}

func Transport(base http.RoundTripper) http.RoundTripper {
	if base == nil {
		base = http.DefaultTransport
	}
	return roundTripper{base: base}
}

func (t roundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	rec := FromContext(req.Context())
	if rec == nil {
		return t.base.RoundTrip(req)
	}
	started := time.Now()
	name := req.Method + " " + req.URL.Path
	res, err := t.base.RoundTrip(req)
	if err != nil {
		rec.Record(Span{
			Name:       name,
			Kind:       "jira",
			StartMs:    sinceMs(rec.start, started),
			DurationMs: float64(time.Since(started)) / float64(time.Millisecond),
			Error:      err.Error(),
		})
		return nil, err
	}
	res.Body = &trackedBody{
		ReadCloser: res.Body,
		rec:        rec,
		name:       name,
		started:    started,
		status:     res.StatusCode,
	}
	return res, nil
}

type trackedBody struct {
	io.ReadCloser
	rec     *Recorder
	name    string
	started time.Time
	status  int
	bytes   int64
	once    sync.Once
}

func (b *trackedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	b.bytes += int64(n)
	return n, err
}

func (b *trackedBody) Close() error {
	err := b.ReadCloser.Close()
	b.once.Do(func() {
		b.rec.Record(Span{
			Name:       b.name,
			Kind:       "jira",
			StartMs:    sinceMs(b.rec.start, b.started),
			DurationMs: float64(time.Since(b.started)) / float64(time.Millisecond),
			Status:     b.status,
			Bytes:      b.bytes,
		})
	})
	return err
}

func sinceMs(origin, at time.Time) float64 {
	d := at.Sub(origin)
	if d < 0 {
		return 0
	}
	return float64(d) / float64(time.Millisecond)
}

func roundMs(v float64) float64 {
	if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return math.Round(v*100) / 100
}

func sanitize(s string) string {
	s = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, strings.TrimSpace(s))
	if len(s) > maxLabelLen {
		return s[:maxLabelLen-3] + "..."
	}
	return s
}
