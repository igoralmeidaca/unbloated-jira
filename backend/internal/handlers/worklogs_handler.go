package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
	"unbloated-jira/internal/tempo"
)

func (s server) classifications(c *gin.Context) {
	items, err := s.store.Classifications(c.Request.Context(), user(c).ID)
	result(c, 200, items, err)
}

func (s server) saveClassification(c *gin.Context) {
	var req struct{ Name, Color string }
	if !body(c, &req) {
		return
	}
	id := c.Param("id")
	item, err := s.store.SaveClassification(c.Request.Context(), user(c).ID, store.Classification{
		ID: id, Name: req.Name, Color: req.Color,
	})
	if errors.Is(err, store.ErrConflict) {
		problem(c, 409, "A classification with that name already exists")
		return
	}
	status := http.StatusOK
	if id == "" {
		status = http.StatusCreated
	}
	result(c, status, item, err)
}

func (s server) deleteClassification(c *gin.Context) {
	err := s.store.DeleteClassification(c.Request.Context(), user(c).ID, c.Param("id"))
	if errors.Is(err, store.ErrConflict) {
		problem(c, 409, "This classification is in use. Reclassify its work logs before deleting it.")
		return
	}
	result(c, 204, nil, err)
}

func (s server) workLogs(c *gin.Context) {
	items, err := s.store.WorkLogs(c.Request.Context(), user(c).ID, store.WorkLogFilter{
		Mode: c.Query("mode"), Period: c.Query("period"), ClassificationID: c.Query("classificationId"), Text: c.Query("text"),
	})
	result(c, 200, items, err)
}

func (s server) workLogSummary(c *gin.Context) {
	summary, err := s.store.WorkLogSummary(c.Request.Context(), user(c).ID, c.Query("mode"), c.Query("period"))
	result(c, 200, summary, err)
}

type tempoPreviewItem struct {
	store.WorkLogFields
	TempoWorklogID string `json:"tempoWorklogId"`
	IssueKey       string `json:"issueKey"`
	IssueSummary   string `json:"issueSummary"`
}

func (s server) confirmWorkLogs(c *gin.Context) {
	var req struct{ Items []tempoPreviewItem }
	if !body(c, &req) {
		return
	}
	if len(req.Items) == 0 {
		problem(c, 400, "Select work logs to save")
		return
	}
	logs := make([]store.WorkLog, 0, len(req.Items))
	for _, item := range req.Items {
		id, err := strconv.ParseInt(item.TempoWorklogID, 10, 64)
		if err != nil || id < 1 || strconv.FormatInt(id, 10) != item.TempoWorklogID || !jira.IssueKey.MatchString(item.IssueKey) {
			problem(c, 400, "Each entry needs a valid Tempo worklog ID and Jira issue key")
			return
		}
		logs = append(logs, store.WorkLog{
			WorkLogFields: item.WorkLogFields, TempoWorklogID: item.TempoWorklogID,
			IssueKey: item.IssueKey, IssueSummary: item.IssueSummary,
		})
	}
	counts, err := s.store.SaveWorkLogs(c.Request.Context(), user(c).ID, logs)
	result(c, 200, counts, err)
}

func (s server) updateWorkLogClassification(c *gin.Context) {
	var req struct {
		ClassificationID string `json:"classificationId"`
	}
	if body(c, &req) {
		result(c, 204, nil, s.store.UpdateWorkLogClassification(c.Request.Context(), user(c).ID, c.Param("id"), req.ClassificationID))
	}
}

func (s server) deleteWorkLog(c *gin.Context) {
	result(c, 204, nil, s.store.DeleteWorkLog(c.Request.Context(), user(c).ID, c.Param("id")))
}

func tempoTokenInput(c *gin.Context) (string, bool) {
	var req struct{ Token string }
	if !body(c, &req) {
		return "", false
	}
	token := strings.TrimSpace(req.Token)
	if len(token) > 8192 || strings.ContainsAny(token, " \t\r\n") {
		problem(c, 400, "Enter a valid Tempo API token")
		return "", false
	}
	return token, true
}

func (s server) saveTempo(c *gin.Context) {
	token, ok := tempoTokenInput(c)
	if !ok {
		return
	}
	if token == "" {
		problem(c, 400, "Enter a Tempo API token")
		return
	}
	result(c, 204, nil, s.updateCredentials(c.Request.Context(), user(c).ID, func(saved jira.Credentials) jira.Credentials {
		saved.TempoToken = token
		return saved
	}))
}

func (s server) removeTempo(c *gin.Context) {
	result(c, 204, nil, s.updateCredentials(c.Request.Context(), user(c).ID, func(saved jira.Credentials) jira.Credentials {
		saved.TempoToken = ""
		return saved
	}))
}

func tempoFailure(c *gin.Context, err error) {
	var apiErr *tempo.APIError
	if errors.As(err, &apiErr) {
		switch apiErr.Status {
		case 401, 403:
			problem(c, 403, "Tempo rejected the token or denied access to your work logs")
			return
		case 429:
			if apiErr.RetryAfter != "" {
				c.Header("Retry-After", apiErr.RetryAfter)
			}
			problem(c, 429, "Tempo rate limit reached. Try again shortly.")
			return
		}
	}
	problem(c, 502, "Could not fetch work logs from Tempo")
}

func jiraAccountID(c *gin.Context, client *jira.Client) (string, bool) {
	profile := client.Credentials.Profile
	if profile.AccountID == "" {
		if err := client.Do(c.Request.Context(), http.MethodGet, jira.REST+"/myself", nil, &profile); err != nil {
			failure(c, err)
			return "", false
		}
	}
	if profile.AccountID == "" {
		problem(c, 502, "Jira did not return an account ID")
		return "", false
	}
	return profile.AccountID, true
}

func (s server) testTempo(c *gin.Context) {
	token, ok := tempoTokenInput(c)
	if !ok {
		return
	}
	saved, err := s.credentials(user(c))
	if err != nil {
		failure(c, err)
		return
	}
	if token == "" {
		token = saved.TempoToken
	}
	if token == "" || saved.Token == "" {
		problem(c, 400, "Connect Jira and enter a Tempo API token")
		return
	}
	accountID, ok := jiraAccountID(c, jira.New(saved))
	if !ok {
		return
	}
	if err := tempo.New(token).Test(c.Request.Context(), accountID); err != nil {
		tempoFailure(c, err)
		return
	}
	c.Status(204)
}

func (s server) previewTempo(c *gin.Context) {
	var req struct{ From, To string }
	if !body(c, &req) {
		return
	}
	if err := tempo.ValidateRange(req.From, req.To); err != nil {
		problem(c, 400, err.Error())
		return
	}
	client := cloud(c)
	if client.Credentials.TempoToken == "" {
		problem(c, 409, "Connect Tempo in Settings to continue")
		return
	}
	accountID, ok := jiraAccountID(c, client)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	logs, err := tempo.New(client.Credentials.TempoToken).Worklogs(ctx, accountID, req.From, req.To)
	if err != nil {
		tempoFailure(c, err)
		return
	}
	ids := make([]string, 0, len(logs))
	inRange := logs[:0]
	for _, log := range logs {
		date, dateErr := time.Parse(time.DateOnly, log.Date)
		if log.ID < 1 || log.Seconds < 1 || dateErr != nil || date.Format(time.DateOnly) != log.Date {
			problem(c, 502, "Tempo returned an invalid work log")
			return
		}
		if log.Date < req.From || log.Date > req.To {
			continue
		}
		inRange = append(inRange, log)
		ids = append(ids, strconv.FormatInt(log.ID, 10))
	}
	existing, err := s.store.ExistingTempoWorklogIDs(ctx, user(c).ID, ids)
	if err != nil {
		failure(c, err)
		return
	}
	unsynced := make([]tempo.Worklog, 0, len(inRange))
	skipped := map[string]bool{}
	seen := map[string]bool{}
	missing := map[int64]bool{}
	for i, log := range inRange {
		id := ids[i]
		if existing[id] {
			skipped[id] = true
			continue
		}
		if seen[id] {
			continue
		}
		seen[id] = true
		unsynced = append(unsynced, log)
		if log.Issue.ID > 0 && (log.Issue.Key == "" || log.Issue.Summary == "") {
			missing[log.Issue.ID] = true
		}
	}
	issues, err := resolveTempoIssues(ctx, client, missing)
	if err != nil {
		failure(c, err)
		return
	}
	items := make([]tempoPreviewItem, 0, len(unsynced))
	for _, log := range unsynced {
		key, summary := log.Issue.Key, log.Issue.Summary
		if issue, ok := issues[log.Issue.ID]; ok {
			if key == "" {
				key = issue.Key
			}
			if summary == "" {
				_ = json.Unmarshal(issue.Fields["summary"], &summary)
			}
		} else if missing[log.Issue.ID] {
			key = ""
		}
		if !jira.IssueKey.MatchString(key) {
			key = ""
		}
		items = append(items, tempoPreviewItem{
			TempoWorklogID: strconv.FormatInt(log.ID, 10), IssueKey: key, IssueSummary: summary,
			WorkLogFields: store.WorkLogFields{WorkedDate: log.Date, Seconds: log.Seconds, Note: log.Description},
		})
	}
	c.JSON(200, gin.H{"items": items, "skippedCount": len(skipped)})
}

func resolveTempoIssues(ctx context.Context, client *jira.Client, missing map[int64]bool) (map[int64]jira.Issue, error) {
	ids := make([]int64, 0, len(missing))
	for id := range missing {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	issues := make(map[int64]jira.Issue, len(ids))
	for batch := range slices.Chunk(ids, 100) {
		values := make([]string, 0, len(batch))
		for _, id := range batch {
			values = append(values, strconv.FormatInt(id, 10))
		}
		query := jira.SearchInput{JQL: "id in (" + strings.Join(values, ",") + ")", MaxResults: 100, Fields: []string{"summary"}}
		seen := map[string]bool{}
		for {
			var page jira.IssuePage
			if err := client.Do(ctx, http.MethodPost, jira.REST+"/search/jql", query, &page); err != nil {
				var apiErr *jira.APIError
				if !errors.As(err, &apiErr) || apiErr.Status != http.StatusBadRequest {
					return nil, err
				}
				if err := fetchTempoIssuesIndividually(ctx, client, batch, issues); err != nil {
					return nil, err
				}
				break
			}
			for _, issue := range page.Issues {
				if id, err := strconv.ParseInt(issue.ID, 10, 64); err == nil && missing[id] {
					issues[id] = issue
				}
			}
			if page.IsLast || page.NextPageToken == "" {
				break
			}
			if seen[page.NextPageToken] || len(seen) >= 100 {
				return nil, &jira.APIError{Status: 502, Message: "Jira issue pagination did not complete"}
			}
			seen[page.NextPageToken] = true
			query.NextPageToken = page.NextPageToken
		}
	}
	return issues, nil
}

func fetchTempoIssuesIndividually(ctx context.Context, client *jira.Client, ids []int64, issues map[int64]jira.Issue) error {
	for _, id := range ids {
		var issue jira.Issue
		path := jira.IssuePath(strconv.FormatInt(id, 10)) + "?fields=summary"
		if err := client.Do(ctx, http.MethodGet, path, nil, &issue); err != nil {
			var apiErr *jira.APIError
			if errors.As(err, &apiErr) && (apiErr.Status == http.StatusForbidden || apiErr.Status == http.StatusNotFound) {
				delete(issues, id)
				continue
			}
			return err
		}
		issues[id] = issue
	}
	return nil
}
