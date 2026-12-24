package jira

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

var mediaPath = regexp.MustCompile(`^/file/([0-9a-fA-F-]{36})(?:/|$)`)

// ResolveMediaIDs matches Jira attachment IDs to the file IDs used by ADF.
// Jira's attachment redirect carries the file ID without requiring a binary download.
func (c *Client) ResolveMediaIDs(ctx context.Context, issue Issue) map[string]string {
	var doc Node
	if json.Unmarshal(issue.Fields["description"], &doc) != nil {
		return nil
	}
	pending := make(map[string]bool)
	collectMedia(doc, pending)
	return c.resolveMediaIDs(ctx, issue.Fields["attachment"], pending)
}

// ResolveCommentMediaIDs looks up attachments for media referenced on a comment page.
func (c *Client) ResolveCommentMediaIDs(ctx context.Context, key string, comments json.RawMessage) map[string]string {
	var page []struct{ Body Node }
	if json.Unmarshal(comments, &page) != nil {
		return nil
	}
	pending := make(map[string]bool)
	for _, comment := range page {
		collectMedia(comment.Body, pending)
	}
	if len(pending) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	var issue Issue
	if c.Do(ctx, http.MethodGet, IssuePath(key)+"?fields=attachment", nil, &issue) != nil {
		return nil
	}
	return c.resolveMediaIDs(ctx, issue.Fields["attachment"], pending)
}

func (c *Client) resolveMediaIDs(ctx context.Context, raw json.RawMessage, pending map[string]bool) map[string]string {
	if len(pending) == 0 {
		return nil
	}
	var attachments []struct {
		ID string `json:"id"`
	}
	if json.Unmarshal(raw, &attachments) != nil || len(attachments) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	jobs := make(chan string, len(attachments))
	for _, item := range attachments {
		if numericID.MatchString(item.ID) {
			jobs <- item.ID
		}
	}
	close(jobs)
	matches := make(map[string]string)
	var mu sync.Mutex
	var work sync.WaitGroup
	for range min(6, len(attachments)) {
		work.Go(func() {
			for attachmentID := range jobs {
				if ctx.Err() != nil {
					return
				}
				fileID := c.mediaFileID(ctx, attachmentID)
				if !pending[fileID] {
					continue
				}
				mu.Lock()
				matches[fileID] = attachmentID
				complete := len(matches) == len(pending)
				mu.Unlock()
				if complete {
					cancel()
					return
				}
			}
		})
	}
	work.Wait()
	return matches
}

func collectMedia(node Node, ids map[string]bool) {
	if node.Type == "media" || node.Type == "mediaInline" {
		if id, ok := node.Attrs["id"].(string); ok && id != "" && !numericID.MatchString(id) {
			ids[id] = true
		}
	}
	for _, child := range node.Content {
		collectMedia(child, ids)
	}
}

func (c *Client) mediaFileID(ctx context.Context, id string) string {
	endpoint := REST + "/attachment/content/" + id + "?redirect=true"
	req, err := c.request(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return ""
	}
	client := *c.HTTP
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode < 300 || res.StatusCode >= 400 {
		return ""
	}
	target, err := res.Location()
	if err != nil || target.Scheme != "https" || !(target.Hostname() == "api.media.atlassian.com" || strings.HasSuffix(target.Hostname(), ".media.atlassian.com")) {
		return ""
	}
	if parts := mediaPath.FindStringSubmatch(target.Path); len(parts) == 2 {
		return parts[1]
	}
	return ""
}
