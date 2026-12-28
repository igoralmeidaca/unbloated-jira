package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/cache"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
)

func issueLinkTestRouter(site string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	app := gin.New()
	app.Use(func(c *gin.Context) {
		c.Set("user", store.User{ID: c.GetHeader("Test-User")})
		c.Set("jira", jira.New(jira.Credentials{SiteURL: site}))
	})
	s := server{cache: cache.New(time.Minute)}
	app.GET("/api/jira/issue-link-types", s.issueLinkTypes)
	app.POST("/api/jira/issues/:key/links", s.createIssueLink)
	app.DELETE("/api/jira/issues/:key/links/:id", s.deleteIssueLink)
	return app
}

func TestIssueLinkTypesCachedPerUser(t *testing.T) {
	const types = `{"issueLinkTypes":[{"id":"1","name":"Relates","inward":"relates to","outward":"relates to"}]}`
	var requests atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/rest/api/3/issueLinkType" {
			t.Errorf("unexpected Jira request %s %s", r.Method, r.URL)
		}
		requests.Add(1)
		fmt.Fprint(w, types)
	}))
	defer upstream.Close()
	app := issueLinkTestRouter(upstream.URL)
	for _, user := range []string{"first", "first", "second", "second"} {
		req := httptest.NewRequest(http.MethodGet, "/api/jira/issue-link-types", nil)
		req.Header.Set("Test-User", user)
		res := httptest.NewRecorder()
		app.ServeHTTP(res, req)
		if res.Code != http.StatusOK || res.Body.String() != types {
			t.Fatalf("link types for %s: %d %s", user, res.Code, res.Body)
		}
	}
	if hits := requests.Load(); hits != 2 {
		t.Fatalf("Jira received %d requests, want 2", hits)
	}
}

func TestCreateIssueLinkDirectionAndValidation(t *testing.T) {
	for _, test := range []struct {
		name, key, target, typeName, direction string
		from, to, message                      string
	}{
		{name: "outward", key: "qa-1", target: "qa-2", typeName: " Blocks ", direction: "outward", from: "QA-1", to: "QA-2"},
		{name: "inward", key: "qa-1", target: "qa-2", typeName: "Blocks", direction: "inward", from: "QA-2", to: "QA-1"},
		{name: "self link", key: "QA-1", target: "qa-1", typeName: "Blocks", direction: "outward", message: "linked to itself"},
		{name: "invalid current key", key: "bad", target: "QA-2", typeName: "Blocks", direction: "outward", message: "Invalid issue key"},
		{name: "invalid target key", key: "QA-1", target: "QA-02", typeName: "Blocks", direction: "outward", message: "Invalid target issue key"},
		{name: "invalid direction", key: "QA-1", target: "QA-2", typeName: "Blocks", direction: "out", message: "direction must be"},
		{name: "empty type", key: "QA-1", target: "QA-2", typeName: "  ", direction: "outward", message: "between 1 and 200"},
		{name: "long type", key: "QA-1", target: "QA-2", typeName: strings.Repeat("x", 201), direction: "outward", message: "between 1 and 200"},
	} {
		t.Run(test.name, func(t *testing.T) {
			var requests atomic.Int32
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests.Add(1)
				if r.Method != http.MethodPost || r.URL.Path != "/rest/api/3/issueLink" {
					t.Errorf("unexpected Jira request %s %s", r.Method, r.URL)
				}
				var payload map[string]map[string]string
				err := json.NewDecoder(r.Body).Decode(&payload)
				if err != nil || payload["type"]["name"] != "Blocks" ||
					payload["inwardIssue"]["key"] != test.from || payload["outwardIssue"]["key"] != test.to {
					t.Errorf("create payload: %v, error: %v", payload, err)
				}
				w.WriteHeader(http.StatusCreated)
			}))
			defer upstream.Close()

			input, err := json.Marshal(map[string]string{
				"targetKey": test.target, "typeName": test.typeName, "direction": test.direction,
			})
			if err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/jira/issues/"+test.key+"/links", strings.NewReader(string(input)))
			res := httptest.NewRecorder()
			issueLinkTestRouter(upstream.URL).ServeHTTP(res, req)
			if test.message != "" {
				if res.Code != http.StatusBadRequest || !strings.Contains(res.Body.String(), test.message) || requests.Load() != 0 {
					t.Fatalf("invalid create: %d %s, Jira requests %d", res.Code, res.Body, requests.Load())
				}
				return
			}
			if res.Code != http.StatusNoContent || requests.Load() != 1 {
				t.Fatalf("create: %d %s, Jira requests %d", res.Code, res.Body, requests.Load())
			}
		})
	}
}

func TestDeleteIssueLinkValidation(t *testing.T) {
	var requests atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Method != http.MethodDelete || r.URL.Path != "/rest/api/3/issueLink/508" {
			t.Errorf("unexpected Jira request %s %s", r.Method, r.URL)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	app := issueLinkTestRouter(upstream.URL)
	for _, test := range []struct {
		path    string
		status  int
		message string
	}{
		{"QA-1/links/0", http.StatusBadRequest, "Invalid issue link ID"},
		{"QA-1/links/01", http.StatusBadRequest, "Invalid issue link ID"},
		{"QA-1/links/nope", http.StatusBadRequest, "Invalid issue link ID"},
		{"bad/links/508", http.StatusBadRequest, "Invalid issue key"},
		{"qa-1/links/508", http.StatusNoContent, ""},
	} {
		res := httptest.NewRecorder()
		app.ServeHTTP(res, httptest.NewRequest(http.MethodDelete, "/api/jira/issues/"+test.path, nil))
		if res.Code != test.status || !strings.Contains(res.Body.String(), test.message) {
			t.Fatalf("%s: %d %s", test.path, res.Code, res.Body)
		}
	}
	if hits := requests.Load(); hits != 1 {
		t.Fatalf("Jira received %d delete requests, want 1", hits)
	}
}
