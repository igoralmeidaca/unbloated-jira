package jira

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

type replyTarget struct {
	ParentID json.RawMessage `json:"parentId"`
	Body     Node            `json:"body"`
	Author   struct {
		DisplayName string `json:"displayName"`
	} `json:"author"`
}

// ReplyComment posts to the root thread. If Jira rejects the native request with
// a bad request, quote the comment the user selected and retry without parentId.
func (c *Client) ReplyComment(ctx context.Context, key, replyTo string, body Node) (json.RawMessage, error) {
	rootID := replyTo
	visited := make(map[string]bool)
	var target replyTarget
	for {
		if !numericID.MatchString(rootID) || visited[rootID] {
			return nil, &APIError{Status: http.StatusBadRequest, Message: "Invalid parent comment"}
		}
		visited[rootID] = true
		raw, err := c.Comment(ctx, key, rootID, http.MethodGet, nil, "")
		if err != nil {
			return nil, err
		}
		var comment replyTarget
		if err := json.Unmarshal(raw, &comment); err != nil {
			return nil, err
		}
		if rootID == replyTo {
			target = comment
		}

		parent := bytes.TrimSpace(comment.ParentID)
		if len(parent) == 0 || bytes.Equal(parent, []byte("null")) {
			break
		}
		var next string
		if parent[0] == '"' {
			if err := json.Unmarshal(parent, &next); err != nil {
				return nil, fmt.Errorf("decode parent comment ID: %w", err)
			}
		} else {
			next = string(parent)
		}
		if next == "" || next == "0" {
			break
		}
		rootID = next
	}

	out, err := c.Comment(ctx, key, "", http.MethodPost, &body, rootID)
	var upstream *APIError
	if errors.As(err, &upstream) && upstream.Status == http.StatusBadRequest {
		quoted := QuoteReply(body, target.Author.DisplayName, target.Body.PlainText())
		return c.Comment(ctx, key, "", http.MethodPost, &quoted, "")
	}
	return out, err
}
