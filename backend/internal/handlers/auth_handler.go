package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/mail"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"unbloated-jira/internal/auth"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
)

func validEmail(email string) bool {
	parsed, err := mail.ParseAddress(email)
	return err == nil && parsed.Address == email && len(email) <= 254
}
func (s server) register(c *gin.Context) {
	var req struct{ Email, Name, Password string }
	if !body(c, &req) {
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	req.Name = strings.TrimSpace(req.Name)
	if !validEmail(req.Email) || req.Name == "" || len(req.Name) > 150 {
		problem(c, 400, "Enter a valid email address and display name")
		return
	}
	hash, err := auth.Hash(req.Password)
	if err != nil {
		problem(c, 400, "Use a password of 8 to 72 bytes")
		return
	}
	u := store.User{ID: uuid.NewString(), Name: req.Name, Email: req.Email, Password: hash}
	if err = s.store.CreateUser(c.Request.Context(), u); err != nil {
		failure(c, err)
		return
	}
	if err = s.auth.Start(c, u.ID); err != nil {
		failure(c, err)
		return
	}
	c.JSON(201, s.profile(c.Request.Context(), u))
}
func (s server) login(c *gin.Context) {
	var req struct{ Email, Password string }
	if !body(c, &req) {
		return
	}
	u, err := s.store.UserByEmail(c.Request.Context(), strings.TrimSpace(req.Email))
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		failure(c, err)
		return
	}
	if !auth.Matches(u.Password, req.Password) {
		problem(c, 401, "Email or password is incorrect")
		return
	}
	if err = s.auth.Start(c, u.ID); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, s.profile(c.Request.Context(), u))
}

func (s server) profile(ctx context.Context, u store.User) gin.H {
	response := gin.H{
		"id":               u.ID,
		"name":             u.Name,
		"email":            u.Email,
		"jiraConfigured":   false,
		"tempoConfigured":  false,
		"gitlabConfigured": false,
		"gitlabAutoFind":   false,
	}
	credentials, err := s.credentials(u)
	if err != nil {
		return response
	}
	response["tempoConfigured"] = credentials.TempoToken != ""
	response["jiraConfigured"] = credentials.Token != ""
	gitlabConfigured := credentials.GitLab != nil && credentials.GitLab.Token != "" && credentials.GitLab.BaseURL != ""
	response["gitlabConfigured"] = gitlabConfigured
	response["gitlabAutoFind"] = gitlabConfigured && credentials.GitLab.AutoFind
	if credentials.SiteURL == "" {
		return response
	}
	response["jiraSiteUrl"] = credentials.SiteURL
	profile := credentials.Profile
	if len(profile.AvatarURLs) == 0 && credentials.Token != "" {
		lookup, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		raw, err := s.memoUser(ctx, u, "avatar-profile", func() (json.RawMessage, error) {
			return jira.New(credentials).Raw(lookup, jira.REST+"/myself")
		})
		var current jira.Profile
		if err == nil && json.Unmarshal(raw, &current) == nil && current.AccountID != "" {
			profile = current
		}
	}
	if profile.AccountID != "" {
		response["jiraProfile"] = profile
	}
	return response
}

func (s server) me(c *gin.Context) {
	c.JSON(200, s.profile(c.Request.Context(), user(c)))
}
func (s server) logout(c *gin.Context) { result(c, 204, nil, s.auth.End(c)) }
func (s server) password(c *gin.Context) {
	var req struct{ CurrentPassword, NewPassword string }
	if !body(c, &req) {
		return
	}
	u := user(c)
	if !auth.Matches(u.Password, req.CurrentPassword) {
		problem(c, 400, "Current password is incorrect")
		return
	}
	if err := s.auth.ChangePassword(c.Request.Context(), u, req.NewPassword); err != nil {
		if errors.Is(err, store.ErrInvalid) {
			problem(c, 400, "Use a password of 8 to 72 bytes")
			return
		}
		failure(c, err)
		return
	}
	result(c, 204, nil, s.auth.Start(c, u.ID))
}
