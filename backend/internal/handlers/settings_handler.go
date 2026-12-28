package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
)

func (s server) credentials(u store.User) (jira.Credentials, error) {
	var out jira.Credentials
	if len(u.Credentials) == 0 {
		return out, nil
	}
	data, err := s.keys.Decrypt(u.Credentials, u.ID)
	if err != nil {
		return out, err
	}
	err = json.Unmarshal(data, &out)
	return out, err
}

func (s server) connection(c *gin.Context) {
	saved, err := s.credentials(user(c))
	result(c, 200, gin.H{"siteUrl": saved.SiteURL, "email": saved.Email, "configured": saved.Token != "", "tempoConfigured": saved.TempoToken != ""}, err)
}

func (s server) connectionInput(c *gin.Context) (jira.Credentials, bool) {
	var request struct{ SiteURL, Email, Token string }
	if !body(c, &request) {
		return jira.Credentials{}, false
	}
	input := jira.Credentials{SiteURL: request.SiteURL, Email: request.Email, Token: request.Token}
	saved, err := s.credentials(user(c))
	if err != nil {
		failure(c, err)
		return input, false
	}
	if input.SiteURL == "" {
		input.SiteURL = saved.SiteURL
	}
	if input.Email == "" {
		input.Email = saved.Email
	}
	input.SiteURL, err = jira.ValidateSite(input.SiteURL)
	if err != nil {
		problem(c, 400, err.Error())
		return input, false
	}
	input.Email = strings.TrimSpace(input.Email)
	input.Token = strings.TrimSpace(input.Token)
	if input.Token == "" && input.SiteURL == saved.SiteURL && strings.EqualFold(input.Email, saved.Email) {
		input.Token = saved.Token
	}
	if !validEmail(input.Email) || input.Token == "" || len(input.Token) > 8192 {
		problem(c, 400, "Enter an Atlassian email and API token")
		return input, false
	}
	return input, true
}
func (s server) testConnection(c *gin.Context) {
	input, ok := s.connectionInput(c)
	if !ok {
		return
	}
	info, err := jira.New(input).Raw(c.Request.Context(), jira.REST+"/myself")
	result(c, 200, gin.H{"profile": info}, err)
}
func (s server) saveConnection(c *gin.Context) {
	input, ok := s.connectionInput(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	err := jira.New(input).Do(ctx, "GET", jira.REST+"/myself", nil, &input.Profile)
	if err != nil {
		failure(c, err)
		return
	}
	if err = s.updateCredentials(ctx, user(c).ID, func(saved jira.Credentials) jira.Credentials {
		input.TempoToken = saved.TempoToken
		input.GitLab = saved.GitLab
		return input
	}); err != nil {
		failure(c, err)
		return
	}
	s.cache.Clear(user(c).ID)
	c.JSON(200, gin.H{"configured": true, "tempoConfigured": input.TempoToken != "", "siteUrl": input.SiteURL, "email": input.Email, "profile": input.Profile})
}

func (s server) updateCredentials(ctx context.Context, userID string, update func(jira.Credentials) jira.Credentials) error {
	for range 5 {
		u, err := s.store.User(ctx, userID)
		if err != nil {
			return err
		}
		saved, err := s.credentials(u)
		if err != nil {
			return err
		}
		next := update(saved)
		var sealed []byte
		if next.Token != "" || next.TempoToken != "" || (next.GitLab != nil && next.GitLab.Token != "") {
			value, err := json.Marshal(next)
			if err != nil {
				return err
			}
			sealed, err = s.keys.Encrypt(value, u.ID)
			if err != nil {
				return err
			}
		}
		err = s.store.ReplaceCredentials(ctx, userID, u.Credentials, sealed)
		if !errors.Is(err, store.ErrNotFound) {
			return err
		}
	}
	return errors.New("credentials changed concurrently")
}

func (s server) disconnect(c *gin.Context) {
	u := user(c)
	if err := s.updateCredentials(c.Request.Context(), u.ID, func(saved jira.Credentials) jira.Credentials {
		// Allow a Jira reconnection without re-entering the Tempo or GitLab tokens.
		return jira.Credentials{TempoToken: saved.TempoToken, GitLab: saved.GitLab}
	}); err != nil {
		failure(c, err)
		return
	}
	s.cache.Clear(u.ID)
	c.Status(204)
}
func (s server) refresh(c *gin.Context) { s.cache.Clear(user(c).ID); c.Status(204) }
