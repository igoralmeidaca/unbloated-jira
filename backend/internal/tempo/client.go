package tempo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"unbloated-jira/internal/trace"
)

const baseURL = "https://api.tempo.io/4"

var ErrDateRange = errors.New("Choose valid from and to dates spanning at most 31 days")

type Client struct {
	token string
	http  *http.Client
}

type Worklog struct {
	ID    int64 `json:"tempoWorklogId"`
	Issue struct {
		ID      int64  `json:"id"`
		Key     string `json:"key"`
		Summary string `json:"summary"`
	} `json:"issue"`
	Seconds     int64  `json:"timeSpentSeconds"`
	Date        string `json:"startDate"`
	Description string `json:"description"`
}

type page struct {
	Results  []Worklog `json:"results"`
	Metadata struct {
		Next string `json:"next"`
	} `json:"metadata"`
}

type APIError struct {
	Status     int
	RetryAfter string
}

func (e *APIError) Error() string { return fmt.Sprintf("Tempo returned HTTP %d", e.Status) }

func New(token string) *Client {
	return &Client{token: token, http: &http.Client{
		Timeout:       25 * time.Second,
		Transport:     trace.Transport(http.DefaultTransport),
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func ValidateRange(from, to string) error {
	first, firstErr := time.Parse(time.DateOnly, from)
	last, lastErr := time.Parse(time.DateOnly, to)
	if firstErr != nil || lastErr != nil || first.Year() < 1 || first.Format(time.DateOnly) != from || last.Format(time.DateOnly) != to ||
		last.Before(first) || last.After(first.AddDate(0, 0, 30)) {
		return ErrDateRange
	}
	return nil
}

func endpoint(accountID, from, to, limit string) string {
	query := url.Values{"from": {from}, "to": {to}, "limit": {limit}}
	return baseURL + "/worklogs/user/" + url.PathEscape(accountID) + "?" + query.Encode()
}

func (c *Client) get(ctx context.Context, address string) (page, error) {
	var out page
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "https" || !strings.EqualFold(u.Host, "api.tempo.io") || u.User != nil || u.Fragment != "" {
		return out, errors.New("Invalid Tempo pagination URL")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return out, err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return out, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return out, &APIError{Status: resp.StatusCode, RetryAfter: resp.Header.Get("Retry-After")}
	}
	err = json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&out)
	if err == nil && out.Results == nil {
		err = errors.New("Tempo response is missing worklogs")
	}
	return out, err
}

func (c *Client) Test(ctx context.Context, accountID string) error {
	today := time.Now().UTC().Format(time.DateOnly)
	_, err := c.get(ctx, endpoint(accountID, today, today, "1"))
	return err
}

func (c *Client) Worklogs(ctx context.Context, accountID, from, to string) ([]Worklog, error) {
	if err := ValidateRange(from, to); err != nil {
		return nil, err
	}
	items := []Worklog{}
	seen := map[string]bool{}
	for next := endpoint(accountID, from, to, "100"); next != ""; {
		if seen[next] || len(seen) >= 1000 {
			return nil, errors.New("Tempo pagination did not complete")
		}
		seen[next] = true
		page, err := c.get(ctx, next)
		if err != nil {
			return nil, err
		}
		items = append(items, page.Results...)
		next = page.Metadata.Next
	}
	return items, nil
}
