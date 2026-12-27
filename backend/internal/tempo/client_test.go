package tempo

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func response(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}
}

func TestValidateRange(t *testing.T) {
	tests := []struct {
		from, to string
		valid    bool
	}{
		{"2024-02-01", "2024-03-02", true},
		{"2024-02-01", "2024-03-03", false},
		{"2026-12-01", "2026-12-31", true},
		{"2026-12-31", "2026-12-31", true},
		{"2026-12-31", "2026-12-30", false},
		{"2026-2-01", "2026-02-01", false},
		{"2026-02-29", "2026-03-01", false},
		{"", "2026-03-01", false},
	}
	for _, item := range tests {
		t.Run(item.from+" to "+item.to, func(t *testing.T) {
			if err := ValidateRange(item.from, item.to); (err == nil) != item.valid {
				t.Fatalf("valid=%v, error=%v", item.valid, err)
			}
		})
	}
}

func TestWorklogsRequestAndPagination(t *testing.T) {
	c := New("secret")
	requests := 0
	c.http.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		requests++
		if req.Method != "GET" || req.URL.Host != "api.tempo.io" || req.URL.EscapedPath() != "/4/worklogs/user/account%3A1%2F2" && req.URL.EscapedPath() != "/4/worklogs/user/account:1%2F2" ||
			req.Header.Get("Authorization") != "Bearer secret" {
			t.Fatalf("unexpected request: %s %s", req.Method, req.URL)
		}
		query := req.URL.Query()
		if query.Get("from") != "2026-12-01" || query.Get("to") != "2026-12-31" || query.Get("limit") != "100" {
			t.Fatalf("unexpected query %v", query)
		}
		switch requests {
		case 1:
			return response(200, `{"results":[{"tempoWorklogId":32,"issue":{"id":10023},"timeSpentSeconds":600,"startDate":"2026-12-01","description":"Example"}],"metadata":{"next":"https://api.tempo.io/4/worklogs/user/account:1%2F2?from=2026-12-01&to=2026-12-31&limit=100&offset=100"}}`), nil
		case 2:
			if query.Get("offset") != "100" {
				t.Fatalf("unexpected next page: %s", req.URL)
			}
			return response(200, `{"results":[{"tempoWorklogId":33,"issue":{"id":10024},"timeSpentSeconds":300,"startDate":"2026-12-25"}],"metadata":{}}`), nil
		default:
			t.Fatal("too many requests")
			return nil, nil
		}
	})
	logs, err := c.Worklogs(context.Background(), "account:1/2", "2026-12-01", "2026-12-31")
	if err != nil || len(logs) != 2 || logs[0].ID != 32 || logs[0].Issue.ID != 10023 || logs[0].Seconds != 600 || logs[0].Description != "Example" ||
		logs[1].Date != "2026-12-25" || logs[1].ID != 33 || requests != 2 {
		t.Fatalf("logs=%+v requests=%d error=%v", logs, requests, err)
	}
	if _, err := c.Worklogs(context.Background(), "account", "2026-12-01", "2027-01-01"); !errors.Is(err, ErrDateRange) || requests != 2 {
		t.Fatalf("invalid range made an HTTP request: %v", err)
	}
}

func TestWorklogsRejectUnsafeOrRepeatedNext(t *testing.T) {
	for _, next := range []string{
		"http://api.tempo.io/4/worklogs", "https://api.tempo.io.example.test/4/worklogs",
		"https://api.tempo.io:443/4/worklogs", "https://someone@api.tempo.io/4/worklogs",
		"//api.tempo.io/4/worklogs",
		endpoint("account", "2026-12-01", "2026-12-01", "100"),
	} {
		t.Run(next, func(t *testing.T) {
			c := New("secret")
			count := 0
			c.http.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
				count++
				return response(200, `{"results":[],"metadata":{"next":"`+next+`"}}`), nil
			})
			if _, err := c.Worklogs(context.Background(), "account", "2026-12-01", "2026-12-01"); err == nil || count != 1 {
				t.Fatalf("next=%q requests=%d error=%v", next, count, err)
			}
		})
	}
}

func TestWorklogsUpstreamErrorsAndConnectionTest(t *testing.T) {
	c := New("secret")
	for _, status := range []int{302, 401, 403, 429, 500} {
		c.http.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
			res := response(status, "private upstream response")
			res.Header.Set("Location", "https://example.test")
			res.Header.Set("Retry-After", "15")
			return res, nil
		})
		_, err := c.Worklogs(context.Background(), "account", "2026-12-01", "2026-12-01")
		var upstream *APIError
		if !errors.As(err, &upstream) || upstream.Status != status || upstream.RetryAfter != "15" || strings.Contains(err.Error(), "private") {
			t.Errorf("status=%d error=%v", status, err)
		}
	}
	for _, payload := range []string{`{"results":`, `{}`} {
		c.http.Transport = roundTripFunc(func(*http.Request) (*http.Response, error) {
			return response(200, payload), nil
		})
		if _, err := c.Worklogs(context.Background(), "account", "2026-12-01", "2026-12-01"); err == nil {
			t.Errorf("accepted malformed payload: %s", payload)
		}
	}
	requests := 0
	c.http.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		requests++
		query := req.URL.Query()
		if query.Get("limit") != "1" || query.Get("from") == "" || query.Get("from") != query.Get("to") {
			t.Fatalf("invalid test query: %v", query)
		}
		return response(200, `{"results":[],"metadata":{"next":"https://api.tempo.io/4/worklogs?offset=1"}}`), nil
	})
	if err := c.Test(context.Background(), "account"); err != nil || requests != 1 {
		t.Fatalf("test connection made %d requests: %v", requests, err)
	}
}
