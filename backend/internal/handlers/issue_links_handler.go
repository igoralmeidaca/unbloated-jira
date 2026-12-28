package handlers

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/jira"
)

func (s server) issueLinkTypes(c *gin.Context) {
	data, err := s.cached(c, cloud(c), "issue-link-types", jira.IssueLinkTypesPath)
	result(c, http.StatusOK, data, err)
}

func (s server) createIssueLink(c *gin.Context) {
	key := keyParam(c)
	if key == "" {
		return
	}
	var req struct {
		TypeName  string `json:"typeName"`
		Direction string `json:"direction"`
		TargetKey string `json:"targetKey"`
	}
	if !body(c, &req) {
		return
	}
	targetKey := strings.ToUpper(strings.TrimSpace(req.TargetKey))
	if !jira.IssueKey.MatchString(targetKey) {
		problem(c, http.StatusBadRequest, "Invalid target issue key")
		return
	}
	if targetKey == key {
		problem(c, http.StatusBadRequest, "An issue cannot be linked to itself")
		return
	}
	typeName := strings.TrimSpace(req.TypeName)
	if typeName == "" || utf8.RuneCountInString(typeName) > 200 {
		problem(c, http.StatusBadRequest, "Issue link type must be between 1 and 200 characters")
		return
	}
	fromKey, toKey := key, targetKey
	switch req.Direction {
	case "outward":
	case "inward":
		fromKey, toKey = targetKey, key
	default:
		problem(c, http.StatusBadRequest, "Issue link direction must be outward or inward")
		return
	}
	result(c, http.StatusNoContent, nil, cloud(c).CreateIssueLink(c.Request.Context(), typeName, fromKey, toKey))
}

func (s server) deleteIssueLink(c *gin.Context) {
	if keyParam(c) == "" {
		return
	}
	id := c.Param("id")
	if !idPattern.MatchString(id) {
		problem(c, http.StatusBadRequest, "Invalid issue link ID")
		return
	}
	result(c, http.StatusNoContent, nil, cloud(c).DeleteIssueLink(c.Request.Context(), id))
}
