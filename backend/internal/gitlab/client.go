package gitlab

import (
	"cmp"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/trace"
)

const (
	maxGroups      = 20
	maxConcurrency = 6
)

type APIError struct {
	Status     int
	Message    string
	RetryAfter string
}

func (e *APIError) Error() string { return e.Message }

type User struct {
	Username string `json:"username"`
	Name     string `json:"name"`
}

type MergeRequest struct {
	ID          int64  `json:"id"`
	IID         int    `json:"iid"`
	ProjectID   int64  `json:"projectId"`
	ProjectName string `json:"projectName"`
	Title       string `json:"title"`
	State       string `json:"state"`
	Draft       bool   `json:"draft"`
	WebURL      string `json:"webUrl"`
	UpdatedAt   string `json:"updatedAt"`
}

type GroupError struct {
	Group   string `json:"group"`
	Message string `json:"message"`
}

type Client struct {
	baseURL string
	token   string
	http    *http.Client
}

var (
	defaultTransport  = trace.Transport(http.DefaultTransport)
	insecureTransport = newInsecureTransport()
)

func newInsecureTransport() http.RoundTripper {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	if tr.TLSClientConfig == nil {
		tr.TLSClientConfig = &tls.Config{}
	} else {
		tr.TLSClientConfig = tr.TLSClientConfig.Clone()
	}
	tr.TLSClientConfig.InsecureSkipVerify = true
	return trace.Transport(tr)
}

func IsTLSError(err error) bool {
	var unknownAuth x509.UnknownAuthorityError
	var certInvalid x509.CertificateInvalidError
	var hostErr x509.HostnameError
	var verifyErr *tls.CertificateVerificationError
	return errors.As(err, &unknownAuth) ||
		errors.As(err, &certInvalid) ||
		errors.As(err, &hostErr) ||
		errors.As(err, &verifyErr)
}

func New(baseURL, token string, insecureSkipVerify bool) *Client {
	transport := defaultTransport
	if insecureSkipVerify {
		transport = insecureTransport
	}
	return &Client{
		baseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		token:   token,
		http: &http.Client{
			Timeout:       25 * time.Second,
			Transport:     transport,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

func ValidateBaseURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", errors.New("Enter a valid GitLab base URL")
	}
	scheme := strings.ToLower(u.Scheme)
	if (scheme != "https" && scheme != "http") || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return "", errors.New("Enter a valid GitLab http:// or https:// base URL without query, fragment, or userinfo")
	}
	path := strings.TrimRight(u.Path, "/")
	return scheme + "://" + strings.ToLower(u.Host) + path, nil
}

func NormalizeGroups(groups []string) ([]string, error) {
	out := make([]string, 0, len(groups))
	seen := make(map[string]bool, len(groups))
	for _, raw := range groups {
		g := strings.Trim(strings.TrimSpace(raw), "/")
		if g == "" {
			return nil, errors.New("GitLab group path cannot be empty")
		}
		if strings.ContainsAny(g, "?#") {
			return nil, fmt.Errorf("Invalid GitLab group path %q", raw)
		}
		segments := strings.Split(g, "/")
		for _, seg := range segments {
			if seg == "" || seg == ".." || seg == "." {
				return nil, fmt.Errorf("Invalid GitLab group path %q", raw)
			}
		}
		if seen[g] {
			continue
		}
		seen[g] = true
		out = append(out, g)
		if len(out) > maxGroups {
			return nil, fmt.Errorf("Configure at most %d GitLab groups", maxGroups)
		}
	}
	return out, nil
}

func ExtractTicketNumber(issueKey string) (string, error) {
	if !jira.IssueKey.MatchString(issueKey) {
		return "", errors.New("Invalid Jira issue key")
	}
	idx := strings.LastIndex(issueKey, "-")
	return issueKey[idx+1:], nil
}

func (c *Client) get(ctx context.Context, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("PRIVATE-TOKEN", c.token)
	req.Header.Set("Accept", "application/json")
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return gitlabError(res)
	}
	if out == nil {
		_, err = io.Copy(io.Discard, res.Body)
		return err
	}
	return json.NewDecoder(io.LimitReader(res.Body, 16<<20)).Decode(out)
}

func gitlabError(res *http.Response) error {
	if res.StatusCode >= 300 && res.StatusCode < 400 {
		return &APIError{
			Status:  res.StatusCode,
			Message: fmt.Sprintf("GitLab redirected the request (%d). Check your GitLab base URL (for example, https:// vs http://).", res.StatusCode),
		}
	}
	var payload struct {
		Message          any    `json:"message"`
		Error            string `json:"error"`
		ErrorDescription string `json:"error_description"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&payload)
	var parts []string
	if payload.ErrorDescription != "" {
		parts = append(parts, payload.ErrorDescription)
	} else if payload.Error != "" {
		parts = append(parts, payload.Error)
	}
	if s, ok := payload.Message.(string); ok && s != "" {
		parts = append(parts, s)
	}
	msg := strings.Join(parts, " · ")
	if msg == "" {
		msg = fmt.Sprintf("GitLab request failed (%d)", res.StatusCode)
	}
	return &APIError{
		Status:     res.StatusCode,
		Message:    msg,
		RetryAfter: res.Header.Get("Retry-After"),
	}
}

func (c *Client) Test(ctx context.Context, groups []string) (User, error) {
	var user User
	if err := c.get(ctx, "/api/v4/user", &user); err != nil {
		return User{}, err
	}
	if len(groups) == 0 {
		return user, nil
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	sem := make(chan struct{}, maxConcurrency)
	errs := make([]error, len(groups))
	var wg sync.WaitGroup
	for i, group := range groups {
		wg.Add(1)
		go func(idx int, g string) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				errs[idx] = ctx.Err()
				return
			}
			path := "/api/v4/groups/" + url.PathEscape(g) + "?with_projects=false"
			if err := c.get(ctx, path, nil); err != nil {
				var apiErr *APIError
				if errors.As(err, &apiErr) && apiErr.Status == http.StatusNotFound {
					errs[idx] = &APIError{
						Status:  apiErr.Status,
						Message: fmt.Sprintf("GitLab group %q was not found or is not accessible", g),
					}
				} else {
					errs[idx] = err
				}
				cancel()
			}
		}(i, group)
	}
	wg.Wait()
	var fallbackErr error
	for _, err := range errs {
		if err == nil {
			continue
		}
		if !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			return User{}, err
		}
		if fallbackErr == nil {
			fallbackErr = err
		}
	}
	if fallbackErr != nil {
		return User{}, fallbackErr
	}
	return user, nil
}

type rawMergeRequest struct {
	ID             int64  `json:"id"`
	IID            int    `json:"iid"`
	ProjectID      int64  `json:"project_id"`
	Title          string `json:"title"`
	State          string `json:"state"`
	Draft          bool   `json:"draft"`
	WorkInProgress bool   `json:"work_in_progress"`
	WebURL         string `json:"web_url"`
	UpdatedAt      string `json:"updated_at"`
	References     struct {
		Full string `json:"full"`
	} `json:"references"`
}

func extractProjectName(raw rawMergeRequest) string {
	if full := strings.TrimSpace(raw.References.Full); full != "" {
		if before, _, ok := strings.Cut(full, "!"); ok {
			before = strings.TrimRight(before, "/")
			if idx := strings.LastIndex(before, "/"); idx >= 0 && idx+1 < len(before) {
				return before[idx+1:]
			}
			if before != "" {
				return before
			}
		}
	}
	if raw.WebURL != "" {
		if u, err := url.Parse(raw.WebURL); err == nil {
			if before, _, ok := strings.Cut(u.Path, "/-/merge_requests/"); ok {
				before = strings.TrimRight(before, "/")
				if idx := strings.LastIndex(before, "/"); idx >= 0 && idx+1 < len(before) {
					return before[idx+1:]
				}
				if before != "" {
					return before
				}
			}
		}
	}
	return fmt.Sprintf("Project #%d", raw.ProjectID)
}

func sanitizeWebURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	if (scheme != "http" && scheme != "https") || u.Hostname() == "" {
		return ""
	}
	return trimmed
}

func normalizeState(state string) string {
	switch strings.ToLower(strings.TrimSpace(state)) {
	case "opened", "locked":
		return "open"
	case "merged":
		return "merged"
	case "closed":
		return "closed"
	default:
		return "closed"
	}
}

func compareUpdatedAtDesc(a, b string) int {
	ta, errA := time.Parse(time.RFC3339Nano, a)
	tb, errB := time.Parse(time.RFC3339Nano, b)
	if errA == nil && errB == nil {
		if ta.After(tb) {
			return -1
		}
		if ta.Before(tb) {
			return 1
		}
		return 0
	}
	return cmp.Compare(b, a)
}

func (c *Client) SearchMergeRequests(ctx context.Context, groups []string, searchTerm string) ([]MergeRequest, []GroupError, error) {
	if len(groups) == 0 {
		return []MergeRequest{}, []GroupError{}, nil
	}
	type groupResult struct {
		group string
		items []rawMergeRequest
		err   error
	}

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	sem := make(chan struct{}, maxConcurrency)
	results := make([]groupResult, len(groups))
	var wg sync.WaitGroup
	for i, group := range groups {
		wg.Add(1)
		go func(idx int, g string) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				results[idx] = groupResult{group: g, err: ctx.Err()}
				return
			}
			path := "/api/v4/groups/" + url.PathEscape(g) +
				"/merge_requests?scope=all&state=all&include_subgroups=true&search=" +
				url.QueryEscape(searchTerm) + "&per_page=50"
			var items []rawMergeRequest
			err := c.get(ctx, path, &items)
			if err != nil {
				var apiErr *APIError
				if errors.As(err, &apiErr) && apiErr.Status == http.StatusUnauthorized {
					cancel()
				}
			}
			results[idx] = groupResult{group: g, items: items, err: err}
		}(i, group)
	}
	wg.Wait()

	byID := make(map[int64]MergeRequest)
	groupErrors := []GroupError{}
	var authErr error
	var firstErr error
	succeeded := 0

	for _, res := range results {
		if res.err != nil {
			var apiErr *APIError
			if errors.As(res.err, &apiErr) && apiErr.Status == http.StatusUnauthorized {
				if authErr == nil {
					authErr = apiErr
				}
			}
			if firstErr == nil {
				firstErr = res.err
			}
			groupErrors = append(groupErrors, GroupError{
				Group:   res.group,
				Message: res.err.Error(),
			})
			continue
		}
		succeeded++
		for _, raw := range res.items {
			if _, exists := byID[raw.ID]; exists {
				continue
			}
			byID[raw.ID] = MergeRequest{
				ID:          raw.ID,
				IID:         raw.IID,
				ProjectID:   raw.ProjectID,
				ProjectName: extractProjectName(raw),
				Title:       raw.Title,
				State:       normalizeState(raw.State),
				Draft:       raw.Draft || raw.WorkInProgress,
				WebURL:      sanitizeWebURL(raw.WebURL),
				UpdatedAt:   raw.UpdatedAt,
			}
		}
	}

	if authErr != nil {
		return nil, nil, authErr
	}
	if succeeded == 0 && firstErr != nil {
		return nil, nil, firstErr
	}

	merged := make([]MergeRequest, 0, len(byID))
	for _, mr := range byID {
		merged = append(merged, mr)
	}
	slices.SortFunc(merged, func(a, b MergeRequest) int {
		if c := compareUpdatedAtDesc(a.UpdatedAt, b.UpdatedAt); c != 0 {
			return c
		}
		if c := cmp.Compare(a.ProjectName, b.ProjectName); c != 0 {
			return c
		}
		return cmp.Compare(a.IID, b.IID)
	})
	return merged, groupErrors, nil
}
