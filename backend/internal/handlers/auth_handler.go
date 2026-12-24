package handlers

import (
	"errors"
	"net/mail"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"unbloated-jira/internal/auth"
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
	c.JSON(201, s.profile(u))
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
	c.JSON(200, s.profile(u))
}

func (s server) profile(u store.User) gin.H {
	response := gin.H{"id": u.ID, "name": u.Name, "email": u.Email, "jiraConfigured": len(u.Credentials) > 0}
	if credentials, err := s.credentials(u); err == nil && credentials.SiteURL != "" {
		response["jiraSiteUrl"] = credentials.SiteURL
		if credentials.Profile.AccountID != "" {
			response["jiraProfile"] = credentials.Profile
		}
	}
	return response
}

func (s server) me(c *gin.Context)     { c.JSON(200, s.profile(user(c))) }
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
