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

func TestGitLabSettingsAndMergeRequestsHandlers(t *testing.T) {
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

	gitlabSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("PRIVATE-TOKEN") != "glpat-valid" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"message":"401 Unauthorized"}`))
			return
		}
		switch {
		case r.RequestURI == "/api/v4/user":
			_, _ = w.Write([]byte(`{"username":"alice","name":"Alice Dev"}`))
		case r.RequestURI == "/api/v4/groups/acme%2Fbackend?with_projects=false":
			_, _ = w.Write([]byte(`{"id":10}`))
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/acme%2Fbackend/merge_requests?"):
			_, _ = w.Write([]byte(`[{
				"id": 501,
				"iid": 12,
				"project_id": 77,
				"title": "PROJ-22674 add gitlab card",
				"state": "opened",
				"draft": false,
				"web_url": "https://gitlab.example/acme/backend/service/-/merge_requests/12",
				"updated_at": "2026-04-01T10:00:00Z",
				"references": {"full": "acme/backend/service!12"}
			}]`))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"404 Not Found"}`))
		}
	}))
	defer gitlabSrv.Close()

	srv := httptest.NewServer(Router(db, keys, config.Config{}))
	defer srv.Close()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Jar: jar}
	request := func(method, path, payload string, want int) []byte {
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
		return data
	}

	request("POST", "/api/auth/register", `{"name":"Alice","email":"alice@example.test","password":"test-password-123"}`, 201)

	// Seed Jira and Tempo credentials so we verify they are preserved alongside GitLab.
	ctx := context.Background()
	u, err := db.UserByEmail(ctx, "alice@example.test")
	if err != nil {
		t.Fatal(err)
	}
	seedCreds, err := json.Marshal(jira.Credentials{
		SiteURL:    "https://work.atlassian.net",
		Email:      "jira@example.test",
		Token:      "jira-secret",
		TempoToken: "tempo-secret",
	})
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := keys.Encrypt(seedCreds, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.SetCredentials(ctx, u.ID, sealed); err != nil {
		t.Fatal(err)
	}

	// Unconfigured GET
	data := request("GET", "/api/settings/gitlab", "", 200)
	if !strings.Contains(string(data), `"configured":false`) {
		t.Fatalf("unexpected initial settings: %s", data)
	}
	request("GET", "/api/gitlab/issues/PROJ-22674/merge-requests", "", 409)
	request("GET", "/api/gitlab/issues/not-a-key/merge-requests", "", 400)

	// Test connection
	testBody, _ := json.Marshal(map[string]any{
		"baseUrl": gitlabSrv.URL + "/",
		"token":   "glpat-valid",
		"groups":  []string{"/acme/backend/"},
	})
	data = request("POST", "/api/settings/gitlab/test", string(testBody), 200)
	if !strings.Contains(string(data), `"username":"alice"`) {
		t.Fatalf("unexpected test response: %s", data)
	}

	// Save settings
	saveBody, _ := json.Marshal(map[string]any{
		"baseUrl":  gitlabSrv.URL + "/",
		"token":    "glpat-valid",
		"groups":   []string{"acme/backend"},
		"autoFind": false,
	})
	data = request("PUT", "/api/settings/gitlab", string(saveBody), 200)
	if strings.Contains(string(data), "glpat-valid") || !strings.Contains(string(data), `"configured":true`) {
		t.Fatalf("save response leaked token or wrong state: %s", data)
	}

	// /api/auth/me reflects gitlabConfigured=true, gitlabAutoFind=false
	me := request("GET", "/api/auth/me", "", 200)
	if !strings.Contains(string(me), `"gitlabConfigured":true`) || !strings.Contains(string(me), `"gitlabAutoFind":false`) {
		t.Fatalf("/api/auth/me missing gitlab flags: %s", me)
	}

	// Update groups & autoFind without re-entering token (same baseUrl)
	updateBody, _ := json.Marshal(map[string]any{
		"baseUrl":  gitlabSrv.URL,
		"token":    "",
		"groups":   []string{"acme/backend", "acme/missing"},
		"autoFind": true,
	})
	data = request("PUT", "/api/settings/gitlab", string(updateBody), 200)
	if !strings.Contains(string(data), `"autoFind":true`) {
		t.Fatalf("update did not persist autoFind: %s", data)
	}
	me = request("GET", "/api/auth/me", "", 200)
	if !strings.Contains(string(me), `"gitlabAutoFind":true`) {
		t.Fatalf("/api/auth/me did not update gitlabAutoFind: %s", me)
	}

	// Changing baseUrl with blank token must fail
	request("PUT", "/api/settings/gitlab", `{"baseUrl":"https://other.gitlab.example","token":"","groups":["acme/backend"],"autoFind":true}`, 400)

	// Search merge requests (partial failure on acme/missing, success on acme/backend)
	mrData := request("GET", "/api/gitlab/issues/proj-22674/merge-requests", "", 200)
	var mrResp struct {
		IssueKey      string `json:"issueKey"`
		SearchTerm    string `json:"searchTerm"`
		MergeRequests []struct {
			ID          int64  `json:"id"`
			ProjectName string `json:"projectName"`
			State       string `json:"state"`
		} `json:"mergeRequests"`
		Errors []struct {
			Group string `json:"group"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(mrData, &mrResp); err != nil {
		t.Fatal(err)
	}
	if mrResp.IssueKey != "PROJ-22674" || mrResp.SearchTerm != "22674" || len(mrResp.MergeRequests) != 1 || mrResp.MergeRequests[0].ProjectName != "service" || len(mrResp.Errors) != 1 {
		t.Fatalf("unexpected MR response: %+v", mrResp)
	}

	// Disconnect Jira -> GitLab and Tempo are preserved
	request("DELETE", "/api/settings/jira", "", 204)
	me = request("GET", "/api/auth/me", "", 200)
	if !strings.Contains(string(me), `"jiraConfigured":false`) || !strings.Contains(string(me), `"tempoConfigured":true`) || !strings.Contains(string(me), `"gitlabConfigured":true`) {
		t.Fatalf("disconnect Jira did not preserve GitLab/Tempo: %s", me)
	}

	// Disconnect GitLab -> Tempo is still preserved
	request("DELETE", "/api/settings/gitlab", "", 204)
	me = request("GET", "/api/auth/me", "", 200)
	if !strings.Contains(string(me), `"gitlabConfigured":false`) || !strings.Contains(string(me), `"tempoConfigured":true`) {
		t.Fatalf("disconnect GitLab did not clear GitLab or preserve Tempo: %s", me)
	}

	// Self-signed TLS GitLab server: rejected when insecureSkipVerify is false, succeeds when true
	tlsGitlabSrv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("PRIVATE-TOKEN") != "glpat-tls" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch {
		case r.RequestURI == "/api/v4/user":
			_, _ = w.Write([]byte(`{"username":"tlsalice","name":"TLS Alice"}`))
		case r.RequestURI == "/api/v4/groups/corp?with_projects=false":
			_, _ = w.Write([]byte(`{"id":1}`))
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/corp/merge_requests?"):
			_, _ = w.Write([]byte(`[{
				"id": 701,
				"iid": 9,
				"project_id": 2,
				"title": "PRODUCT-22041 tls fix",
				"state": "opened",
				"web_url": "https://gitlab.internal/corp/svc/-/merge_requests/9",
				"updated_at": "2026-04-01T10:00:00Z",
				"references": {"full": "corp/svc!9"}
			}]`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer tlsGitlabSrv.Close()

	strictTest, _ := json.Marshal(map[string]any{
		"baseUrl":            tlsGitlabSrv.URL,
		"token":              "glpat-tls",
		"groups":             []string{"corp"},
		"insecureSkipVerify": false,
	})
	tlsErr := request("POST", "/api/settings/gitlab/test", string(strictTest), 502)
	if !strings.Contains(string(tlsErr), "Allow untrusted certificates") {
		t.Fatalf("expected actionable TLS error, got: %s", tlsErr)
	}

	insecureSave, _ := json.Marshal(map[string]any{
		"baseUrl":            tlsGitlabSrv.URL,
		"token":              "glpat-tls",
		"groups":             []string{"corp"},
		"autoFind":           false,
		"insecureSkipVerify": true,
	})
	savedTLS := request("PUT", "/api/settings/gitlab", string(insecureSave), 200)
	if !strings.Contains(string(savedTLS), `"insecureSkipVerify":true`) {
		t.Fatalf("expected insecureSkipVerify=true in response: %s", savedTLS)
	}
	// Updating without insecureSkipVerify field preserves saved value
	partialUpdate, _ := json.Marshal(map[string]any{
		"baseUrl":  tlsGitlabSrv.URL,
		"token":    "",
		"groups":   []string{"corp"},
		"autoFind": true,
	})
	updatedTLS := request("PUT", "/api/settings/gitlab", string(partialUpdate), 200)
	if !strings.Contains(string(updatedTLS), `"insecureSkipVerify":true`) {
		t.Fatalf("partial update reset insecureSkipVerify: %s", updatedTLS)
	}
	tlsMRs := request("GET", "/api/gitlab/issues/PRODUCT-22041/merge-requests", "", 200)
	if !strings.Contains(string(tlsMRs), `"projectName":"svc"`) {
		t.Fatalf("expected MR from self-signed GitLab server, got: %s", tlsMRs)
	}
}
