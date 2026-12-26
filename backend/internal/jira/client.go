package jira

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"unbloated-jira/internal/trace"
)

const REST = "/rest/api/3"
const Agile = "/rest/agile/1.0"
const DetailProjection = "?fields=*all,-comment,-worklog&expand=names"

var ListFields = []string{"summary", "status", "priority", "issuetype", "assignee", "reporter", "updated", "project", "labels"}
var IssueKey = regexp.MustCompile(`^[A-Z][A-Z0-9_]*-[1-9][0-9]*$`)
var numericID = regexp.MustCompile(`^[1-9][0-9]*$`)

type APIError struct {
	Status     int
	Message    string
	RetryAfter string
}

func (e *APIError) Error() string { return e.Message }

type Client struct {
	Credentials Credentials
	HTTP        *http.Client
}

func ValidateSite(input string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(input))
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return "", errors.New("enter an HTTPS Jira Cloud site URL")
	}
	host := strings.ToLower(u.Hostname())
	if !regexp.MustCompile(`^[a-z0-9][a-z0-9-]*\.atlassian\.net$`).MatchString(host) {
		return "", errors.New("enter a Jira Cloud site ending in .atlassian.net")
	}
	return "https://" + host, nil
}

func New(credentials Credentials) *Client {
	return &Client{Credentials: credentials, HTTP: &http.Client{
		Timeout:   25 * time.Second,
		Transport: trace.Transport(http.DefaultTransport),
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}}
}

func (c *Client) request(ctx context.Context, method, path string, body any) (*http.Request, error) {
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.Credentials.SiteURL+path, reader)
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(c.Credentials.Email, c.Credentials.Token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return req, nil
}

func jiraError(res *http.Response) error {
	var payload struct {
		ErrorMessages []string          `json:"errorMessages"`
		Errors        map[string]string `json:"errors"`
		Message       string            `json:"message"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&payload)
	messages := payload.ErrorMessages
	for field, message := range payload.Errors {
		messages = append(messages, field+": "+message)
	}
	if payload.Message != "" {
		messages = append(messages, payload.Message)
	}
	message := strings.Join(messages, " · ")
	if message == "" {
		message = fmt.Sprintf("Jira request failed (%d)", res.StatusCode)
	}
	return &APIError{Status: res.StatusCode, Message: message, RetryAfter: res.Header.Get("Retry-After")}
}

func (c *Client) Do(ctx context.Context, method, path string, body, out any) error {
	req, err := c.request(ctx, method, path, body)
	if err != nil {
		return err
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return jiraError(res)
	}
	if out == nil {
		_, err = io.Copy(io.Discard, res.Body)
		return err
	}
	return json.NewDecoder(io.LimitReader(res.Body, 64<<20)).Decode(out)
}
func (c *Client) Raw(ctx context.Context, path string) (json.RawMessage, error) {
	var out json.RawMessage
	err := c.Do(ctx, http.MethodGet, path, nil, &out)
	return out, err
}

func (c *Client) Search(ctx context.Context, query SearchInput) (IssuePage, error) {
	query.Fields = ListFields
	if query.MaxResults < 1 || query.MaxResults > 100 {
		query.MaxResults = 50
	}
	page := IssuePage{Issues: []Issue{}}
	err := c.Do(ctx, http.MethodPost, REST+"/search/jql", query, &page)
	return page, err
}

func JQLString(s string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`, "\n", " ", "\r", " ", "\t", " ").Replace(s) + `"`
}

func IssuePath(key string) string { return REST + "/issue/" + url.PathEscape(key) }
func (c *Client) Transitions(ctx context.Context, key string) (json.RawMessage, error) {
	return c.Raw(ctx, IssuePath(key)+"/transitions?expand=transitions.fields")
}
func (c *Client) Transition(ctx context.Context, key, id string, fields map[string]any) error {
	payload := map[string]any{"transition": map[string]string{"id": id}}
	if len(fields) != 0 {
		payload["fields"] = fields
	}
	return c.Do(ctx, http.MethodPost, IssuePath(key)+"/transitions", payload, nil)
}

func (c *Client) Detail(ctx context.Context, key, childrenToken string) (Detail, error) {
	var detail Detail
	path := IssuePath(key)
	results := make(chan error, 4)
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() { results <- c.Do(ctx, http.MethodGet, path+DetailProjection, nil, &detail.Issue) }()
	go func() {
		var err error
		detail.EditMeta, err = c.Raw(ctx, path+"/editmeta")
		if forbidden(err) {
			detail.EditMeta, err = json.RawMessage(`{"fields":{}}`), nil
		}
		results <- err
	}()
	go func() {
		var err error
		detail.Transitions, err = c.Transitions(ctx, key)
		if forbidden(err) {
			detail.Transitions, err = json.RawMessage(`{"transitions":[]}`), nil
		}
		results <- err
	}()
	go func() {
		page, err := c.Search(ctx, SearchInput{JQL: "parent = " + JQLString(key) + " ORDER BY key ASC", MaxResults: 50, NextPageToken: childrenToken})
		detail.Children, detail.ChildrenNextPageToken = page.Issues, page.NextPageToken
		results <- err
	}()
	var first error
	for range 4 {
		if err := <-results; err != nil && first == nil {
			first = err
			cancel()
		}
	}
	return detail, first
}

func forbidden(err error) bool {
	var upstream *APIError
	return errors.As(err, &upstream) && upstream.Status == http.StatusForbidden
}

func (c *Client) UpdateIssue(ctx context.Context, key string, fields, updates map[string]any) error {
	payload := map[string]any{}
	if len(fields) > 0 {
		payload["fields"] = fields
	}
	if len(updates) > 0 {
		payload["update"] = updates
	}
	return c.Do(ctx, http.MethodPut, IssuePath(key), payload, nil)
}
func (c *Client) Comment(ctx context.Context, key, id, method string, body *Node, parentID string) (json.RawMessage, error) {
	path := IssuePath(key) + "/comment"
	if id != "" {
		path += "/" + url.PathEscape(id)
	}
	if method == http.MethodDelete {
		return nil, c.Do(ctx, method, path, nil, nil)
	}
	var payload any
	if body != nil {
		fields := map[string]any{"body": body}
		if method == http.MethodPost && parentID != "" {
			fields["parentId"] = parentID
		}
		payload = fields
	}
	var out json.RawMessage
	err := c.Do(ctx, method, path, payload, &out)
	return out, err
}

func Pages[T any](ctx context.Context, c *Client, path string, q url.Values) ([]T, error) {
	if q == nil {
		q = make(url.Values)
	}
	out := []T{}
	for start := 0; ; {
		q.Set("startAt", strconv.Itoa(start))
		q.Set("maxResults", "50")
		var page Page[T]
		if err := c.Do(ctx, http.MethodGet, path+"?"+q.Encode(), nil, &page); err != nil {
			return nil, err
		}
		out = append(out, page.Values...)
		next := start + len(page.Values)
		if page.IsLast || next == start || (page.Total != nil && next >= *page.Total) {
			return out, nil
		}
		start = next
	}
}

func BoardPath(id string) string { return Agile + "/board/" + url.PathEscape(id) }
func (c *Client) BoardIssues(ctx context.Context, id, sprint, query, token string) (IssuePage, error) {
	path := "/board/" + url.PathEscape(id)
	if sprint != "" {
		path += "/sprint/" + url.PathEscape(sprint)
	}
	path += "/issue"
	params := url.Values{"fields": {strings.Join(ListFields, ",")}, "maxResults": {"100"}}
	if query != "" {
		params.Set("jql", query)
	}
	page := IssuePage{Issues: []Issue{}}
	start, cursor, legacy := 0, token, false
	prefix, rest, _ := strings.Cut(token, ":")
	switch prefix {
	case "offset", "board":
		rawOffset, rawCursor, hasCursor := strings.Cut(rest, ":")
		offset, err := strconv.Atoi(rawOffset)
		legacy = prefix == "offset"
		if err != nil || offset < 0 || legacy == hasCursor || (!legacy && rawCursor == "") {
			return page, &APIError{Status: http.StatusBadRequest, Message: "Invalid board page token"}
		}
		start, cursor = offset, rawCursor
	}
	if !legacy {
		if cursor != "" {
			params.Set("nextPageToken", cursor)
		}
		err := c.Do(ctx, http.MethodGet, "/rest/software/1.0"+path+"?"+params.Encode(), nil, &page)
		if err == nil {
			if page.NextPageToken != "" && (token == "" || prefix == "board") {
				// Retain the position so a later page can switch to offset pagination.
				page.NextPageToken = fmt.Sprintf("board:%d:%s", start+len(page.Issues), page.NextPageToken)
			}
			return page, nil
		}
		var upstream *APIError
		if !errors.As(err, &upstream) || upstream.Status != http.StatusNotFound || (token != "" && prefix != "board") {
			return page, err
		}
		params.Del("nextPageToken")
	}

	params.Set("startAt", strconv.Itoa(start))
	legacyPage := struct {
		Issues     []Issue `json:"issues"`
		Total      *int    `json:"total"`
		MaxResults int     `json:"maxResults"`
		IsLast     *bool   `json:"isLast"`
	}{Issues: []Issue{}}
	if err := c.Do(ctx, http.MethodGet, Agile+path+"?"+params.Encode(), nil, &legacyPage); err != nil {
		return page, err
	}
	count := len(legacyPage.Issues)
	next := start + count
	page.Issues = legacyPage.Issues
	switch {
	case count == 0:
		page.IsLast = true
	case legacyPage.IsLast != nil && *legacyPage.IsLast:
		page.IsLast = true
	case legacyPage.Total != nil:
		page.IsLast = next >= *legacyPage.Total
	case legacyPage.IsLast == nil:
		page.IsLast = count < max(1, legacyPage.MaxResults)
	}
	if !page.IsLast {
		page.NextPageToken = fmt.Sprintf("offset:%d", next)
	}
	return page, nil
}

func (c *Client) Attachment(ctx context.Context, id, rangeHeader string, thumbnail bool) (*http.Response, error) {
	if !numericID.MatchString(id) {
		return nil, &APIError{Status: 400, Message: "Invalid attachment ID"}
	}
	path := REST + "/attachment/content/" + id
	if thumbnail {
		path = REST + "/attachment/thumbnail/" + id
	}
	req, err := c.request(ctx, http.MethodGet, path+"?redirect=false", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "*/*")
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	client := *c.HTTP
	client.Timeout = 0
	client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		host := req.URL.Hostname()
		if len(via) > 4 || req.URL.Scheme != "https" || req.URL.Port() != "" || (host != via[0].URL.Hostname() && host != "api.media.atlassian.com" && host != "media.atlassian.com" && !strings.HasSuffix(host, ".media.atlassian.com")) {
			return http.ErrUseLastResponse
		}
		if host != via[0].URL.Hostname() {
			req.Header.Del("Authorization")
		}
		return nil
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusPartialContent {
		defer res.Body.Close()
		return nil, jiraError(res)
	}
	return res, nil
}
