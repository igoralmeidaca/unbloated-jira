package handlers

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/jira"
)

func (s server) boards(c *gin.Context) {
	ctx, client := c.Request.Context(), cloud(c)
	data, err := s.memo(c, "boards", func() (json.RawMessage, error) {
		items, err := jira.Pages[jira.Board](ctx, client, jira.Agile+"/board", nil)
		if err != nil {
			return nil, err
		}
		return json.Marshal(items)
	})
	if err != nil {
		failure(c, err)
		return
	}
	var items []jira.Board
	if err = json.Unmarshal(data, &items); err != nil {
		failure(c, err)
		return
	}
	name, kind := strings.ToLower(strings.TrimSpace(c.Query("name"))), c.Query("type")
	matches := []jira.Board{}
	for _, board := range items {
		if (kind == "" || kind == board.Type) && matchesBoardName(board, name) {
			matches = append(matches, board)
		}
	}
	c.JSON(200, matches)
}
func matchesBoardName(board jira.Board, name string) bool {
	if strings.Contains(strings.ToLower(board.Name), name) {
		return true
	}
	if board.Location == nil {
		return false
	}
	for _, value := range []string{board.Location.ProjectKey, board.Location.ProjectName, board.Location.DisplayName} {
		if strings.Contains(strings.ToLower(value), name) {
			return true
		}
	}
	return false
}
func (s server) board(c *gin.Context) {
	id := c.Param("boardId")
	sprint := c.Query("sprint")
	if !idPattern.MatchString(id) || (sprint != "" && !idPattern.MatchString(sprint)) {
		problem(c, 400, "Invalid board or sprint ID")
		return
	}
	client, ctx := cloud(c), c.Request.Context()
	path := jira.BoardPath(id)
	data, err := s.cached(c, client, "board:"+id, path+"/configuration")
	if err != nil {
		failure(c, err)
		return
	}
	var config struct{ Type string }
	if err = json.Unmarshal(data, &config); err != nil {
		failure(c, err)
		return
	}
	sprints := json.RawMessage("[]")
	if strings.EqualFold(config.Type, "scrum") {
		sprints, err = s.memo(c, "sprints:"+id, func() (json.RawMessage, error) {
			values, err := jira.Pages[json.RawMessage](ctx, client, path+"/sprint", url.Values{"state": {"active,future,closed"}})
			if err != nil {
				var upstream *jira.APIError
				if errors.As(err, &upstream) && upstream.Status == http.StatusBadRequest {
					return json.RawMessage("[]"), nil
				}
				return nil, err
			}
			return json.Marshal(values)
		})
		if err != nil {
			failure(c, err)
			return
		}
	}
	clauses := []string{}
	if c.Query("mine") == "true" {
		clauses = append(clauses, "assignee = currentUser()")
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		if len(q) > 250 {
			problem(c, 400, "Board search is too long")
			return
		}
		if jira.IssueKey.MatchString(strings.ToUpper(q)) {
			clauses = append(clauses, "key = "+jira.JQLString(strings.ToUpper(q)))
		} else {
			clauses = append(clauses, "text ~ "+jira.JQLString(q))
		}
	}
	page, err := client.BoardIssues(ctx, id, sprint, strings.Join(clauses, " AND "), c.Query("nextPageToken"))
	result(c, 200, gin.H{"configuration": data, "sprints": sprints, "issues": page.Issues, "nextPageToken": page.NextPageToken}, err)
}
