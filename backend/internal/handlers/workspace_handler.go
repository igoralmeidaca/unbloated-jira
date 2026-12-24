package handlers

import (
	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/store"
)

func (s server) templates(c *gin.Context) {
	data, err := s.store.Templates(c.Request.Context(), user(c).ID)
	result(c, 200, data, err)
}
func (s server) exportTemplates(c *gin.Context) {
	c.Header("Content-Disposition", `attachment; filename="unbloated-jira-templates.json"`)
	s.templates(c)
}
func (s server) saveTemplate(c *gin.Context) {
	var req struct {
		IssueType string `json:"issueType"`
		store.Layout
	}
	if body(c, &req) {
		result(c, 204, nil, s.store.SaveTemplate(c.Request.Context(), user(c).ID, req.IssueType, req.Layout))
	}
}
func (s server) deleteTemplate(c *gin.Context) {
	result(c, 204, nil, s.store.DeleteTemplate(c.Request.Context(), user(c).ID, c.Param("issueType")))
}
func (s server) importTemplates(c *gin.Context) {
	var req store.Templates
	if body(c, &req) {
		result(c, 204, nil, s.store.ImportTemplates(c.Request.Context(), user(c).ID, req, c.Query("replace") == "true"))
	}
}
func (s server) filters(c *gin.Context) {
	data, err := s.store.Filters(c.Request.Context(), user(c).ID)
	result(c, 200, data, err)
}
func (s server) exportFilters(c *gin.Context) {
	c.Header("Content-Disposition", `attachment; filename="unbloated-jira-filters.json"`)
	s.filters(c)
}
func (s server) saveFilter(c *gin.Context) {
	var req store.Filter
	if !body(c, &req) {
		return
	}
	req.ID = c.Param("id")
	status := 200
	if req.ID == "" {
		status = 201
	}
	data, err := s.store.SaveFilter(c.Request.Context(), user(c).ID, req, status == 201)
	result(c, status, data, err)
}
func (s server) deleteFilter(c *gin.Context) {
	result(c, 204, nil, s.store.DeleteFilter(c.Request.Context(), user(c).ID, c.Param("id")))
}
func (s server) importFilters(c *gin.Context) {
	var req store.Filters
	if body(c, &req) {
		result(c, 204, nil, s.store.ImportFilters(c.Request.Context(), user(c).ID, req, c.Query("replace") == "true"))
	}
}

func (s server) preferences(c *gin.Context) {
	data, err := s.store.Preferences(c.Request.Context(), user(c).ID)
	result(c, 200, data, err)
}

func (s server) savePreferences(c *gin.Context) {
	var update store.PreferenceUpdate
	if !body(c, &update) {
		return
	}
	data, err := s.store.SavePreferences(c.Request.Context(), user(c).ID, update)
	result(c, 200, data, err)
}
