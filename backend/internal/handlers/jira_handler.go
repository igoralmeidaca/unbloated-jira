package handlers

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
	"unbloated-jira/internal/trace"
)

var idPattern = regexp.MustCompile(`^[1-9][0-9]*$`)

func (s server) memo(c *gin.Context, key string, load func() (json.RawMessage, error)) (json.RawMessage, error) {
	return s.memoUser(c.Request.Context(), user(c), key, load)
}

func (s server) memoUser(ctx context.Context, u store.User, key string, load func() (json.RawMessage, error)) (json.RawMessage, error) {
	signature := sha256.Sum256(u.Credentials)
	cacheKey := fmt.Sprintf("%x:%s", signature, key)
	rec := trace.FromContext(ctx)
	if rec == nil {
		return s.cache.Get(u.ID, cacheKey, load)
	}
	started := time.Now()
	data, hit, err := s.cache.GetWithStatus(u.ID, cacheKey, load)
	label := key
	if path, _, ok := strings.Cut(label, "?"); ok {
		label = path
	}
	rec.RecordCache("Cache · "+label, started, hit, err)
	return data, err
}
func (s server) cached(c *gin.Context, client *jira.Client, key, path string) (json.RawMessage, error) {
	return s.memo(c, key, func() (json.RawMessage, error) { return client.Raw(c.Request.Context(), path) })
}
func (s server) fields(c *gin.Context) {
	data, err := s.cached(c, cloud(c), "fields", jira.REST+"/field")
	result(c, 200, data, err)
}
func (s server) metadata(c *gin.Context) {
	client, ctx := cloud(c), c.Request.Context()
	data, err := s.memo(c, "metadata", func() (json.RawMessage, error) {
		projects, err := jira.Pages[json.RawMessage](ctx, client, jira.REST+"/project/search", nil)
		if err != nil {
			return nil, err
		}
		payload := gin.H{"projects": projects}
		for _, item := range []struct{ key, path string }{{"statuses", "/status"}, {"issueTypes", "/issuetype"}} {
			value, err := client.Raw(ctx, jira.REST+item.path)
			if err != nil {
				return nil, err
			}
			payload[item.key] = value
		}
		priorities, err := jira.Pages[json.RawMessage](ctx, client, jira.REST+"/priority/search", nil)
		if err != nil {
			return nil, err
		}
		payload["priorities"] = priorities
		return json.Marshal(payload)
	})
	result(c, 200, data, err)
}
func (s server) users(c *gin.Context) {
	query := strings.TrimSpace(c.Query("query"))
	if query == "" {
		c.JSON(200, []any{})
		return
	}
	if len(query) > 150 {
		problem(c, 400, "User search is too long")
		return
	}
	params := url.Values{"query": {query}, "maxResults": {"25"}}
	path := jira.REST + "/user/search"
	if key := strings.ToUpper(c.Query("issueKey")); jira.IssueKey.MatchString(key) {
		path = jira.REST + "/user/assignable/search"
		params.Set("issueKey", key)
	}
	target := path + "?" + params.Encode()
	data, err := s.cached(c, cloud(c), target, target)
	result(c, 200, data, err)
}
func (s server) search(c *gin.Context) {
	var req struct {
		JQL           string
		NextPageToken string
		MaxResults    int
	}
	if !body(c, &req) {
		return
	}
	if strings.TrimSpace(req.JQL) == "" || len(req.JQL) > 32000 {
		problem(c, 400, "Enter a JQL query")
		return
	}
	data, err := cloud(c).Search(c.Request.Context(), jira.SearchInput{JQL: req.JQL, NextPageToken: req.NextPageToken, MaxResults: req.MaxResults})
	result(c, 200, data, err)
}
func (s server) dashboard(c *gin.Context) {
	client, ctx := cloud(c), c.Request.Context()
	query := jira.SearchInput{JQL: "assignee = currentUser() ORDER BY updated DESC", MaxResults: 100}
	issues := []jira.Issue{}
	counts := map[string]int{"open": 0, "indeterminate": 0, "new": 0, "done": 0, "high": 0}
	statuses := map[string]int{}
	seen := map[string]bool{}
	for {
		page, err := client.Search(ctx, query)
		if err != nil {
			failure(c, err)
			return
		}
		issues = append(issues, page.Issues...)
		for _, issue := range page.Issues {
			var status struct {
				Name           string
				StatusCategory struct{ Key string }
			}
			_ = json.Unmarshal(issue.Fields["status"], &status)
			if status.Name != "" {
				statuses[status.Name]++
			}
			group := status.StatusCategory.Key
			if group != "" {
				counts[group]++
			}
			if group != "done" {
				counts["open"]++
				var priority struct{ Name string }
				_ = json.Unmarshal(issue.Fields["priority"], &priority)
				if strings.EqualFold(priority.Name, "high") || strings.EqualFold(priority.Name, "highest") {
					counts["high"]++
				}
			}
		}
		if page.IsLast || page.NextPageToken == "" {
			break
		}
		if seen[page.NextPageToken] {
			problem(c, 502, "Jira returned a repeated search page")
			return
		}
		seen[page.NextPageToken] = true
		query.NextPageToken = page.NextPageToken
	}
	c.JSON(200, gin.H{"issues": issues, "counts": counts, "statuses": statuses})
}
func (s server) quickSearch(c *gin.Context) {
	query := strings.TrimSpace(c.Query("q"))
	if query == "" {
		c.JSON(200, jira.IssuePage{Issues: []jira.Issue{}})
		return
	}
	if len(query) > 250 {
		problem(c, 400, "Search is too long")
		return
	}
	data, err := cloud(c).QuickSearch(c.Request.Context(), query)
	result(c, 200, data, err)
}
func keyParam(c *gin.Context) string {
	key := strings.ToUpper(c.Param("key"))
	if !jira.IssueKey.MatchString(key) {
		problem(c, 400, "Invalid issue key")
		return ""
	}
	return key
}
func (s server) detail(c *gin.Context) {
	if key := keyParam(c); key != "" {
		client, ctx := cloud(c), c.Request.Context()
		data, err := client.Detail(ctx, key, "")
		if err == nil {
			data.MediaIDs = client.ResolveMediaIDs(ctx, data.Issue)
		}
		result(c, 200, data, err)
	}
}
func (s server) children(c *gin.Context) {
	if key := keyParam(c); key != "" {
		data, err := cloud(c).Search(c.Request.Context(), jira.SearchInput{JQL: "parent = " + jira.JQLString(key) + " ORDER BY key ASC", MaxResults: 50, NextPageToken: c.Query("nextPageToken")})
		result(c, 200, data, err)
	}
}
func (s server) updateIssue(c *gin.Context) {
	key := keyParam(c)
	if key == "" {
		return
	}
	var req struct {
		Fields   map[string]any    `json:"fields"`
		Update   map[string]any    `json:"update"`
		Markdown map[string]string `json:"markdown"`
	}
	if !body(c, &req) {
		return
	}
	if req.Fields == nil {
		req.Fields = make(map[string]any)
	}
	for field, value := range req.Markdown {
		req.Fields[field] = jira.MarkdownToADF(value)
	}
	if len(req.Fields) == 0 && len(req.Update) == 0 {
		problem(c, 400, "Choose at least one field to update")
		return
	}
	client, ctx := cloud(c), c.Request.Context()
	if err := client.UpdateIssue(ctx, key, req.Fields, req.Update); err != nil {
		failure(c, err)
		return
	}
	data, err := client.Raw(ctx, jira.IssuePath(key)+jira.DetailProjection)
	result(c, 200, data, err)
}
func (s server) transitions(c *gin.Context) {
	if key := keyParam(c); key != "" {
		data, err := cloud(c).Transitions(c.Request.Context(), key)
		result(c, 200, data, err)
	}
}
func (s server) transition(c *gin.Context) {
	key := keyParam(c)
	if key == "" {
		return
	}
	var req struct {
		TransitionID string         `json:"transitionId"`
		Fields       map[string]any `json:"fields"`
	}
	if !body(c, &req) {
		return
	}
	if !idPattern.MatchString(req.TransitionID) {
		problem(c, 400, "Select a valid Jira transition")
		return
	}
	result(c, 204, nil, cloud(c).Transition(c.Request.Context(), key, req.TransitionID, req.Fields))
}

func pageParams(c *gin.Context) string {
	start, _ := strconv.Atoi(c.Query("startAt"))
	return "?startAt=" + strconv.Itoa(max(0, start)) + "&maxResults=50"
}
func (s server) comments(c *gin.Context) {
	if key := keyParam(c); key != "" {
		ctx, client := c.Request.Context(), cloud(c)
		var data map[string]json.RawMessage
		err := client.Do(ctx, http.MethodGet, jira.IssuePath(key)+"/comment"+pageParams(c)+"&orderBy=-created", nil, &data)
		if err == nil {
			if ids := client.ResolveCommentMediaIDs(ctx, key, data["comments"]); len(ids) != 0 {
				data["mediaIds"], err = json.Marshal(ids)
			}
		}
		result(c, 200, data, err)
	}
}
func (s server) activity(c *gin.Context) {
	if key := keyParam(c); key != "" {
		start, _ := strconv.Atoi(c.Query("startAt"))
		size, _ := strconv.Atoi(c.Query("maxResults"))
		if size < 1 {
			size = 50
		}
		data, err := cloud(c).Changelog(c.Request.Context(), key, max(0, start), size)
		result(c, 200, data, err)
	}
}
func (s server) writeComment(c *gin.Context) {
	key := keyParam(c)
	if key == "" {
		return
	}
	var req struct {
		Markdown, ReplyTo string
		Body              *jira.Node
		Mentions          []jira.Mention
	}
	if !body(c, &req) {
		return
	}
	if (strings.TrimSpace(req.Markdown) == "" && req.Body == nil) || (req.Body != nil && (req.Body.Type != "doc" || req.Body.Version != 1 || (req.Markdown != "" || len(req.Mentions) > 0))) {
		problem(c, 400, "Enter a comment")
		return
	}
	client, ctx := cloud(c), c.Request.Context()
	doc, err := jira.CommentADF(req.Markdown, req.Mentions)
	if err != nil {
		problem(c, 400, err.Error())
		return
	}
	if req.Body != nil {
		doc = *req.Body
	}
	id := c.Param("id")
	if id != "" && !idPattern.MatchString(id) {
		problem(c, 400, "Invalid comment ID")
		return
	}
	if id != "" && !s.ownsComment(c, key, id) {
		return
	}
	if req.ReplyTo != "" {
		if id != "" || req.Body != nil || !idPattern.MatchString(req.ReplyTo) {
			problem(c, 400, "Invalid parent comment")
			return
		}
		raw, err := client.Comment(ctx, key, req.ReplyTo, http.MethodGet, nil)
		if err != nil {
			failure(c, err)
			return
		}
		var parent struct {
			Body   jira.Node
			Author struct{ DisplayName string }
		}
		if err = json.Unmarshal(raw, &parent); err != nil {
			failure(c, err)
			return
		}
		doc = jira.QuoteReply(doc, parent.Author.DisplayName, parent.Body.PlainText())
	}
	data, err := client.Comment(ctx, key, id, c.Request.Method, &doc)
	status := 200
	if id == "" {
		status = 201
	}
	result(c, status, data, err)
}
func (s server) deleteComment(c *gin.Context) {
	key := keyParam(c)
	if key == "" {
		return
	}
	id := c.Param("id")
	if !idPattern.MatchString(id) {
		problem(c, 400, "Invalid comment ID")
		return
	}
	if !s.ownsComment(c, key, id) {
		return
	}
	_, err := cloud(c).Comment(c.Request.Context(), key, id, http.MethodDelete, nil)
	result(c, 204, nil, err)
}
func (s server) ownsComment(c *gin.Context, key, id string) bool {
	ctx, client := c.Request.Context(), cloud(c)
	accountID := client.Credentials.Profile.AccountID
	if accountID == "" {
		info, err := s.cached(c, client, "profile", jira.REST+"/myself")
		var profile jira.Profile
		if err == nil {
			err = json.Unmarshal(info, &profile)
		}
		if err != nil {
			failure(c, err)
			return false
		}
		accountID = profile.AccountID
	}
	data, err := client.Comment(ctx, key, id, http.MethodGet, nil)
	if err != nil {
		failure(c, err)
		return false
	}
	var comment struct{ Author jira.Profile }
	if err = json.Unmarshal(data, &comment); err != nil {
		failure(c, err)
		return false
	}
	if accountID == "" || comment.Author.AccountID != accountID {
		problem(c, 403, "Only the comment author can make this change")
		return false
	}
	return true
}

func (s server) avatar(c *gin.Context) {
	s.serveAvatar(c, cloud(c).Avatar)
}

func (s server) serveAvatar(c *gin.Context, fetch func(context.Context, *url.URL) (jira.Avatar, error)) {
	target, err := cloud(c).AvatarURL(c.Query("url"))
	if err != nil {
		failure(c, err)
		return
	}
	u := user(c)
	signature := sha256.Sum256(u.Credentials)
	key := fmt.Sprintf("%s:%x:%s", u.ID, signature, target.String())
	image, err := s.avatars.get(key, func() (jira.Avatar, error) { return fetch(c.Request.Context(), target) })
	if err != nil {
		failure(c, err)
		return
	}
	c.Header("Cache-Control", "private, max-age=86400")
	c.Writer.Header().Add("Vary", "Cookie")
	c.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	c.Data(http.StatusOK, image.ContentType, image.Data)
}

func (s server) attachment(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Minute)
	defer cancel()
	res, err := cloud(c).Attachment(ctx, c.Param("id"), c.GetHeader("Range"), c.Query("thumbnail") == "true")
	if err != nil {
		failure(c, err)
		return
	}
	defer res.Body.Close()
	typ, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	disposition := "attachment"
	switch typ {
	case "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp", "video/mp4", "video/webm", "audio/mpeg", "audio/ogg", "audio/wav":
		if c.Query("download") != "true" {
			disposition = "inline"
		}
	default:
		typ = "application/octet-stream"
	}
	_, params, _ := mime.ParseMediaType(res.Header.Get("Content-Disposition"))
	c.Header("Content-Type", typ)
	c.Header("Content-Disposition", mime.FormatMediaType(disposition, params))
	c.Header("Content-Security-Policy", "default-src 'none'; sandbox")
	for _, key := range []string{"Content-Length", "Content-Range", "Accept-Ranges"} {
		if value := res.Header.Get(key); value != "" {
			c.Header(key, value)
		}
	}
	c.Status(res.StatusCode)
	_, _ = io.Copy(c.Writer, res.Body)
}
