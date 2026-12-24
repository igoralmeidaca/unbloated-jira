package jira

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

var issueNumber = regexp.MustCompile(`^[0-9]+$`)

func (c *Client) QuickSearch(ctx context.Context, query string) (IssuePage, error) {
	key := strings.ToUpper(query)
	page := IssuePage{Issues: []Issue{}, IsLast: true}
	seen := map[string]bool{}
	if IssueKey.MatchString(key) {
		params := url.Values{"fields": {strings.Join(ListFields, ",")}}
		var issue Issue
		err := c.Do(ctx, http.MethodGet, IssuePath(key)+"?"+params.Encode(), nil, &issue)
		var upstream *APIError
		if err != nil && (!errors.As(err, &upstream) || (upstream.Status != http.StatusNotFound && upstream.Status != http.StatusForbidden)) {
			return page, err
		}
		if issue.Key != "" {
			page.Issues = append(page.Issues, issue)
			seen[issue.Key] = true
		}
	}
	params := url.Values{"query": {query}, "showSubTasks": {"true"}, "currentJQL": {"ORDER BY updated DESC"}}
	var picker struct {
		Sections []struct {
			Issues []struct {
				ID          json.Number
				Key         string
				Summary     string
				SummaryText string
			}
		}
	}
	err := c.Do(ctx, http.MethodGet, REST+"/issue/picker?"+params.Encode(), nil, &picker)
	if err != nil {
		var upstream *APIError
		switch {
		case len(page.Issues) > 0:
			return page, nil
		case !errors.As(err, &upstream) || (upstream.Status != http.StatusNotFound && upstream.Status != http.StatusBadRequest):
			return page, err
		}
	}
	for _, section := range picker.Sections {
		for _, hit := range section.Issues {
			if hit.Key == "" || seen[hit.Key] {
				continue
			}
			seen[hit.Key] = true
			summary := hit.SummaryText
			if summary == "" {
				summary = hit.Summary
			}
			raw, _ := json.Marshal(summary)
			page.Issues = append(page.Issues, Issue{ID: hit.ID.String(), Key: hit.Key, Fields: map[string]json.RawMessage{"summary": raw}})
		}
	}
	if len(page.Issues) == 0 {
		return c.Search(ctx, SearchInput{JQL: "text ~ " + JQLString(query) + " ORDER BY updated DESC", MaxResults: 10})
	}
	numeric := issueNumber.MatchString(key)
	rank := func(candidate string) int {
		switch {
		case candidate == key:
			return 0
		case numeric && strings.HasSuffix(candidate, "-"+key):
			return 1
		case strings.Contains(candidate, key):
			return 2
		default:
			return 3
		}
	}
	slices.SortStableFunc(page.Issues, func(a, b Issue) int { return rank(a.Key) - rank(b.Key) })
	page.Issues = page.Issues[:min(10, len(page.Issues))]
	return page, nil
}
