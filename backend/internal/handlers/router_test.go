package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/config"
	"unbloated-jira/internal/crypto"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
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
	ctx := context.Background()
	u, err := db.UserByEmail(ctx, "local@example.test")
	if err != nil {
		t.Fatal(err)
	}
	credentials, err := json.Marshal(jira.Credentials{
		SiteURL: "https://work.atlassian.net",
		Email:   "jira@example.test",
		Token:   "jira-private-token",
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
		bytes.Contains(data, []byte("jira-private-token")) || bytes.Contains(data, []byte("jira@example.test")) {
		t.Fatalf("configured profile: %s", data)
	}
	request("PUT", "/api/templates", `{"issueType":"Bug","fields":["status","customfield_123"]}`, 204)
	request("POST", "/api/filters", `{"name":"My issues","mode":"jql","jql":"assignee = currentUser()","basicCriteria":{},"pinned":true}`, 201)
	request("PUT", "/api/preferences", `{"columns":{"order":["reporter","issue"],"hidden":["project"]},"pinnedProjects":["ENG"],"boardViews":{"7":"kanban"}}`, 200)
	_, savedPreferences := request("GET", "/api/preferences", "", 200)
	if !bytes.Contains(savedPreferences, []byte(`"7":"kanban"`)) {
		t.Fatalf("preferences were not saved: %s", savedPreferences)
	}
	for _, kind := range []string{"templates", "filters"} {
		response, export := request("GET", "/api/"+kind+"/export", "", 200)
		if !strings.Contains(response.Header.Get("Content-Disposition"), "attachment") || !json.Valid(export) {
			t.Fatalf("export: %s", export)
		}
		for _, secret := range []string{"local@example.test", "test-password", "credentials", "sessions", "token", "pinnedProjects", "boardViews"} {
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
