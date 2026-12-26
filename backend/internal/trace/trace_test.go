package trace

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestTransportRecordsSanitizedSpanAndBytes(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"key":"PROJ-142"}`))
	}))
	defer upstream.Close()

	client := &http.Client{Transport: Transport(upstream.Client().Transport)}

	// Without recorder: fast path passes through cleanly.
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, upstream.URL+"/rest/api/3/issue/PROJ-142?secret=token", nil)
	if err != nil {
		t.Fatal(err)
	}
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.ReadAll(res.Body)
	res.Body.Close()

	// With recorder: captures method + sanitized path (no query string), status, bytes, duration.
	ctx, rec := WithRecorder(context.Background())
	req, err = http.NewRequestWithContext(ctx, http.MethodGet, upstream.URL+"/rest/api/3/issue/PROJ-142?secret=token", nil)
	if err != nil {
		t.Fatal(err)
	}
	res, err = client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()

	payload := rec.Snapshot()
	if len(payload.Spans) != 1 {
		t.Fatalf("got %d spans, want 1", len(payload.Spans))
	}
	span := payload.Spans[0]
	if span.Name != "GET /rest/api/3/issue/PROJ-142" {
		t.Fatalf("span name = %q, want sanitized path without query string", span.Name)
	}
	if span.Kind != "jira" || span.Status != 200 || span.Bytes != int64(len(body)) {
		t.Fatalf("unexpected span: %+v", span)
	}
}

func TestRecorderConcurrentCapAndSanitization(t *testing.T) {
	_, rec := WithRecorder(context.Background())
	var wg sync.WaitGroup
	for range maxSpans + 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec.RecordCache("Cache\nline\tmetadata", time.Now(), true, nil)
		}()
	}
	wg.Wait()

	encoded := rec.Encode()
	if strings.ContainsAny(encoded, "\r\n") {
		t.Fatalf("encoded header contains newline: %q", encoded)
	}
	var payload Payload
	if err := json.Unmarshal([]byte(encoded), &payload); err != nil {
		t.Fatalf("invalid JSON payload: %v", err)
	}
	if len(payload.Spans) != maxSpans {
		t.Fatalf("got %d spans, want cap %d", len(payload.Spans), maxSpans)
	}
	if payload.Spans[0].Hit == nil || !*payload.Spans[0].Hit {
		t.Fatalf("expected cache hit=true, got %+v", payload.Spans[0])
	}
	if strings.ContainsAny(payload.Spans[0].Name, "\n\t") {
		t.Fatalf("control chars were not sanitized: %q", payload.Spans[0].Name)
	}
}
