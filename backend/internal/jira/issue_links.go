package jira

import (
	"context"
	"net/http"
	"net/url"
)

const IssueLinkTypesPath = REST + "/issueLinkType"

func (c *Client) CreateIssueLink(ctx context.Context, typeName, fromKey, toKey string) error {
	payload := map[string]map[string]string{
		"type":         {"name": typeName},
		"inwardIssue":  {"key": fromKey},
		"outwardIssue": {"key": toKey},
	}
	return c.Do(ctx, http.MethodPost, REST+"/issueLink", payload, nil)
}

func (c *Client) DeleteIssueLink(ctx context.Context, id string) error {
	return c.Do(ctx, http.MethodDelete, REST+"/issueLink/"+url.PathEscape(id), nil, nil)
}
