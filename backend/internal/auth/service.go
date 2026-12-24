package auth

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"unbloated-jira/internal/crypto"
	"unbloated-jira/internal/store"
)

const cookieName = "unbloated_session"
const lifetime = 7 * 24 * time.Hour

var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("invalid-account"), bcrypt.DefaultCost)

type Service struct {
	Store  store.Store
	Keys   *crypto.Keys
	Secure bool
}

func Hash(password string) ([]byte, error) {
	if len(password) < 8 || len(password) > 72 {
		return nil, store.ErrInvalid
	}
	return bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
}
func Matches(hash []byte, password string) bool {
	exists := len(hash) > 0
	if !exists {
		hash = dummyHash
	}
	return bcrypt.CompareHashAndPassword(hash, []byte(password)) == nil && exists
}
func (s Service) cookie(c *gin.Context, value string, maxAge int) {
	http.SetCookie(c.Writer, &http.Cookie{Name: cookieName, Value: value, Path: "/", MaxAge: maxAge, HttpOnly: true, Secure: s.Secure, SameSite: http.SameSiteLaxMode})
}
func (s Service) Start(c *gin.Context, user string) error {
	id := uuid.NewString()
	if err := s.Store.CreateSession(c.Request.Context(), id, user, time.Now().Add(lifetime)); err != nil {
		return err
	}
	s.cookie(c, s.Keys.Sign(id), int(lifetime.Seconds()))
	return nil
}
func (s Service) sessionID(c *gin.Context) (string, bool) {
	cookie, err := c.Request.Cookie(cookieName)
	if err != nil {
		return "", false
	}
	return s.Keys.Verify(cookie.Value)
}
func (s Service) End(c *gin.Context) error {
	if id, ok := s.sessionID(c); ok {
		if err := s.Store.DeleteSession(c.Request.Context(), id); err != nil {
			return err
		}
	}
	s.cookie(c, "", -1)
	return nil
}
func (s Service) Current(c *gin.Context) (store.User, error) {
	id, ok := s.sessionID(c)
	if !ok {
		return store.User{}, store.ErrNotFound
	}
	return s.Store.Session(c.Request.Context(), id)
}
func (s Service) ChangePassword(ctx context.Context, user store.User, newPassword string) error {
	hash, err := Hash(newPassword)
	if err != nil {
		return err
	}
	return s.Store.SetPassword(ctx, user.ID, user.Password, hash)
}
