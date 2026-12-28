package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/config"
	"unbloated-jira/internal/crypto"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
	"unbloated-jira/internal/trace"
)

func TestLocalAccountWorkspaceAndExport(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := store.Open(filepath.Join(t.TempDir(), "jira.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	keys, err := crypto.New(bytes.Repeat([]byte{1}, 32))
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(Router(db, keys, config.Config{}))
	defer srv.Close()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Jar: jar}
	request := func(method, path, payload string, want int) (*http.Response, []byte) {
		t.Helper()
		req, err := http.NewRequest(method, srv.URL+path, strings.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		if payload != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, want, data)
		}
		return res, data
	}
	request("GET", "/api/preferences", "", 401)
	request("GET", "/api/jira/avatar", "", 401)
	request("GET", "/api/jira/issue-link-types", "", 401)
	request("GET", "/api/auth/me", "", 401)
	res, profile := request("POST", "/api/auth/register", `{"name":"Local User","email":"local@example.test","password":"test-password-123"}`, 201)
	cookies := res.Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteLaxMode {
		t.Fatalf("session cookie: %#v", cookies)
	}
	if strings.Contains(string(profile), "test-password") {
		t.Fatalf("register exposed password: %s", profile)
	}
	_, data := request("GET", "/api/auth/me", "", 200)
	if !strings.Contains(string(data), `"jiraConfigured":false`) || bytes.Contains(data, []byte("jiraSiteUrl")) {
		t.Fatalf("profile: %s", data)
	}
	request("GET", "/api/jira/dashboard", "", 409)
	request("GET", "/api/jira/issue-link-types", "", 409)
	request("POST", "/api/jira/issues/QA-1/links", `{"typeName":"Blocks","direction":"outward","targetKey":"QA-2"}`, 409)
	request("DELETE", "/api/jira/issues/QA-1/links/508", "", 409)
	ctx := context.Background()
	u, err := db.UserByEmail(ctx, "local@example.test")
	if err != nil {
		t.Fatal(err)
	}
	credentials, err := json.Marshal(jira.Credentials{
		SiteURL: "https://work.atlassian.net",
		Email:   "jira@example.test",
		Token:   "jira-private-token",
		Profile: jira.Profile{AccountID: "abc", DisplayName: "Local Jira User", AvatarURLs: map[string]string{"48x48": "https://work.atlassian.net/avatar"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := keys.Encrypt(credentials, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err = db.SetCredentials(ctx, u.ID, sealed); err != nil {
		t.Fatal(err)
	}
	_, data = request("GET", "/api/auth/me", "", 200)
	if !bytes.Contains(data, []byte(`"jiraSiteUrl":"https://work.atlassian.net"`)) ||
		!bytes.Contains(data, []byte(`"avatarUrls":{"48x48":"https://work.atlassian.net/avatar"}`)) ||
		bytes.Contains(data, []byte("jira-private-token")) || bytes.Contains(data, []byte("jira@example.test")) {
		t.Fatalf("configured profile: %s", data)
	}
	request("PUT", "/api/templates", `{"issueType":"Bug","fields":["status","customfield_123"]}`, 204)
	request("POST", "/api/filters", `{"name":"My issues","mode":"jql","jql":"assignee = currentUser()","basicCriteria":{},"pinned":true}`, 201)
	request("PUT", "/api/preferences", `{"columns":{"order":["reporter","issue"],"hidden":["project"]},"pinnedBoards":["7"],"boardViews":{"7":"kanban"}}`, 200)
	_, savedPreferences := request("GET", "/api/preferences", "", 200)
	if !bytes.Contains(savedPreferences, []byte(`"7":"kanban"`)) {
		t.Fatalf("preferences were not saved: %s", savedPreferences)
	}
	for _, kind := range []string{"templates", "filters"} {
		response, export := request("GET", "/api/"+kind+"/export", "", 200)
		if !strings.Contains(response.Header.Get("Content-Disposition"), "attachment") || !json.Valid(export) {
			t.Fatalf("export: %s", export)
		}
		for _, secret := range []string{"local@example.test", "test-password", "credentials", "sessions", "token", "pinnedBoards", "boardViews"} {
			if strings.Contains(string(export), secret) {
				t.Errorf("%s export contains %s", kind, secret)
			}
		}
		request("POST", "/api/"+kind+"/import?replace=true", string(export), 204)
	}
	request("PUT", "/api/auth/password", `{"currentPassword":"test-password-123","newPassword":"test-password-456"}`, 204)
	request("POST", "/api/auth/logout", "", 204)
	request("GET", "/api/auth/me", "", 401)
	request("POST", "/api/auth/login", `{"email":"local@example.test","password":"test-password-123"}`, 401)
	request("POST", "/api/auth/login", `{"email":"local@example.test","password":"test-password-456"}`, 200)
}

func TestAvatarHandlerCachesByUser(t *testing.T) {
	gin.SetMode(gin.TestMode)
	app := gin.New()
	s := server{avatars: newAvatarCache()}
	hits := 0
	app.GET("/avatar", func(c *gin.Context) {
		c.Set("user", store.User{ID: c.GetHeader("Test-User")})
		c.Set("jira", jira.New(jira.Credentials{SiteURL: "https://work.atlassian.net"}))
		s.serveAvatar(c, func(_ context.Context, target *url.URL) (jira.Avatar, error) {
			hits++
			return jira.Avatar{Data: []byte(target.Path), ContentType: "image/png"}, nil
		})
	})
	request := func(user, raw string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/avatar?url="+url.QueryEscape(raw), nil)
		req.Header.Set("Test-User", user)
		res := httptest.NewRecorder()
		app.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("status = %d, want %d: %s", res.Code, want, res.Body)
		}
		return res
	}
	const image = "https://work.atlassian.net/avatar.png"
	res := request("alice", image, 200)
	request("alice", image, 200)
	if hits != 1 || res.Header().Get("Cache-Control") != "private, max-age=86400" ||
		res.Header().Get("Content-Security-Policy") != "default-src 'none'; sandbox" ||
		res.Header().Get("Content-Type") != "image/png" || res.Body.String() != "/avatar.png" {
		t.Fatalf("avatar response: hits=%d, headers=%v, data=%s", hits, res.Header(), res.Body)
	}
	request("bob", image, 200)
	request("alice", "http://127.0.0.1/image", 400)
	if hits != 2 {
		t.Fatalf("expected one fetch per user and none for a rejected URL, got %d", hits)
	}
}

func TestAvatarCacheEvictsOldAndExpiredEntries(t *testing.T) {
	cache := newAvatarCache()
	fetches := 0
	load := func() (jira.Avatar, error) {
		fetches++
		return jira.Avatar{Data: []byte("image"), ContentType: "image/png"}, nil
	}
	for i := range avatarEntries + 1 {
		if _, err := cache.get(strconv.Itoa(i), load); err != nil {
			t.Fatal(err)
		}
	}
	if len(cache.items) != avatarEntries || cache.items["0"] != nil {
		t.Fatal("cache should evict oldest avatar at capacity")
	}
	element := cache.items["1"]
	entry := element.Value.(avatarEntry)
	entry.expires = time.Now().Add(-time.Second)
	element.Value = entry
	if _, err := cache.get("1", load); err != nil || fetches != avatarEntries+2 {
		t.Fatalf("expired avatar was not fetched again: %d %v", fetches, err)
	}
}

func TestTraceMiddlewareOptInAndHeaderOutput(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, err := store.Open(filepath.Join(t.TempDir(), "jira.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	keys, err := crypto.New(bytes.Repeat([]byte{2}, 32))
	if err != nil {
		t.Fatal(err)
	}
	router := Router(db, keys, config.Config{})

	// Without X-Trace: 1, no X-Trace-Spans header is emitted.
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	res := httptest.NewRecorder()
	router.ServeHTTP(res, req)
	if res.Code != 200 || res.Header().Get(trace.ResponseHeader) != "" {
		t.Fatalf("unexpected trace header when disabled: code=%d header=%q", res.Code, res.Header().Get(trace.ResponseHeader))
	}

	// With X-Trace: 1, X-Trace-Spans header contains valid JSON timing payload.
	req = httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.Header.Set(trace.RequestHeader, "1")
	res = httptest.NewRecorder()
	router.ServeHTTP(res, req)
	raw := res.Header().Get(trace.ResponseHeader)
	if res.Code != 200 || raw == "" {
		t.Fatalf("missing trace header when enabled: code=%d header=%q", res.Code, raw)
	}
	var payload trace.Payload
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		t.Fatalf("invalid trace payload %q: %v", raw, err)
	}
	if payload.DurationMs < 0 {
		t.Fatalf("negative duration: %+v", payload)
	}
}

func TestLoginRateLimiting(t *testing.T) {
	gin.SetMode(gin.TestMode)
	newRouter := func(cfg config.Config) *gin.Engine {
		t.Helper()
		db, err := store.Open(filepath.Join(t.TempDir(), "jira.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		keys, err := crypto.New(bytes.Repeat([]byte{3}, 32))
		if err != nil {
			t.Fatal(err)
		}
		return Router(db, keys, cfg)
	}
	post := func(r *gin.Engine, path, payload string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		r.ServeHTTP(res, req)
		return res
	}

	// Default config: 5 attempts, 5 minute lockout.
	router := newRouter(config.Config{})
	if res := post(router, "/api/auth/register", `{"name":"Alice","email":"alice@example.test","password":"valid-password-1"}`); res.Code != 201 {
		t.Fatalf("register: %d %s", res.Code, res.Body.String())
	}

	// 4 failures -> 401, then a valid login resets the counter.
	for i := range 4 {
		if res := post(router, "/api/auth/login", `{"email":"alice@example.test","password":"wrong"}`); res.Code != 401 {
			t.Fatalf("pre-reset failure %d: got %d want 401", i+1, res.Code)
		}
	}
	if res := post(router, "/api/auth/login", `{"email":"alice@example.test","password":"valid-password-1"}`); res.Code != 200 {
		t.Fatalf("valid login before 5th failure: got %d want 200", res.Code)
	}

	// Now 4 more failures should still return 401, and the 5th returns 429 + Retry-After.
	for i := range 4 {
		if res := post(router, "/api/auth/login", `{"email":"ALICE@example.test","password":"wrong"}`); res.Code != 401 {
			t.Fatalf("post-reset failure %d: got %d want 401", i+1, res.Code)
		}
	}
	res := post(router, "/api/auth/login", `{"email":"alice@example.test","password":"wrong"}`)
	if res.Code != 429 {
		t.Fatalf("5th failure: got %d want 429: %s", res.Code, res.Body.String())
	}
	retryAfter, err := strconv.Atoi(res.Header().Get("Retry-After"))
	if err != nil || retryAfter < 290 || retryAfter > 300 {
		t.Fatalf("5th failure Retry-After=%q err=%v", res.Header().Get("Retry-After"), err)
	}

	// 6th try with valid password is still locked out.
	res = post(router, "/api/auth/login", `{"email":"alice@example.test","password":"valid-password-1"}`)
	if res.Code != 429 || res.Header().Get("Retry-After") == "" {
		t.Fatalf("6th try during lockout: code=%d retryAfter=%q", res.Code, res.Header().Get("Retry-After"))
	}

	// Custom config: 2 attempts, 2 minute lockout.
	custom := newRouter(config.Config{LoginMaxAttempts: 2, LoginLockout: 2 * time.Minute})
	if res := post(custom, "/api/auth/login", `{"email":"nobody@example.test","password":"wrong"}`); res.Code != 401 {
		t.Fatalf("custom 1st failure: got %d want 401", res.Code)
	}
	res = post(custom, "/api/auth/login", `{"email":"nobody@example.test","password":"wrong"}`)
	if res.Code != 429 {
		t.Fatalf("custom 2nd failure: got %d want 429", res.Code)
	}
	retryAfter, err = strconv.Atoi(res.Header().Get("Retry-After"))
	if err != nil || retryAfter < 115 || retryAfter > 120 {
		t.Fatalf("custom Retry-After=%q err=%v", res.Header().Get("Retry-After"), err)
	}
}
