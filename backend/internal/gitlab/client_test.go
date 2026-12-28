package gitlab

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestValidateBaseURL(t *testing.T) {
	valid := map[string]string{
		"https://gitlab.com":                 "https://gitlab.com",
		"  https://gitlab.com/  ":            "https://gitlab.com",
		"http://localhost:8080/":             "http://localhost:8080",
		"https://git.corp.local:8443/gitlab/": "https://git.corp.local:8443/gitlab",
		"HTTPS://GitLab.Example.com/sub":      "https://gitlab.example.com/sub",
	}
	for input, want := range valid {
		got, err := ValidateBaseURL(input)
		if err != nil || got != want {
			t.Errorf("ValidateBaseURL(%q) = (%q, %v), want (%q, nil)", input, got, err, want)
		}
	}

	invalid := []string{
		"",
		"   ",
		"gitlab.com",
		"ftp://gitlab.com",
		"https://",
		"https://user:pass@gitlab.com",
		"https://gitlab.com?foo=bar",
		"https://gitlab.com?",
		"https://gitlab.com#section",
	}
	for _, input := range invalid {
		if got, err := ValidateBaseURL(input); err == nil {
			t.Errorf("ValidateBaseURL(%q) = %q, want error", input, got)
		}
	}
}

func TestNormalizeGroups(t *testing.T) {
	got, err := NormalizeGroups([]string{" /org/team/ ", "org/sub/nested", "org/team", "single"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"org/team", "org/sub/nested", "single"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}

	empty, err := NormalizeGroups([]string{})
	if err != nil || len(empty) != 0 {
		t.Fatalf("empty groups: got %v, %v", empty, err)
	}

	for _, bad := range [][]string{
		{""},
		{"   "},
		{"/"},
		{"org//team"},
		{"org/../secret"},
		{".."},
		{"org/team?x=1"},
		{"org/team#frag"},
	} {
		if _, err := NormalizeGroups(bad); err == nil {
			t.Errorf("NormalizeGroups(%v) succeeded, want error", bad)
		}
	}

	tooMany := make([]string, 21)
	for i := range tooMany {
		tooMany[i] = fmt.Sprintf("group-%d", i)
	}
	if _, err := NormalizeGroups(tooMany); err == nil {
		t.Errorf("NormalizeGroups(21 groups) succeeded, want error")
	}
}

func TestExtractTicketNumber(t *testing.T) {
	if got, err := ExtractTicketNumber("PROJ-22674"); err != nil || got != "22674" {
		t.Fatalf("got (%q, %v), want (22674, nil)", got, err)
	}
	if got, err := ExtractTicketNumber("AB_2-9"); err != nil || got != "9" {
		t.Fatalf("got (%q, %v), want (9, nil)", got, err)
	}
	for _, bad := range []string{"", "proj-123", "PROJ-0", "PROJ", "123"} {
		if _, err := ExtractTicketNumber(bad); err == nil {
			t.Errorf("ExtractTicketNumber(%q) succeeded, want error", bad)
		}
	}
}

func TestClientTestChecksUserAndNestedGroups(t *testing.T) {
	var seenPaths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("PRIVATE-TOKEN") != "glpat-secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Header.Get("Accept") != "application/json" {
			t.Errorf("missing Accept header")
		}
		seenPaths = append(seenPaths, r.RequestURI)
		switch r.RequestURI {
		case "/api/v4/user":
			_ = json.NewEncoder(w).Encode(User{Username: "jdoe", Name: "Jane Doe"})
		case "/api/v4/groups/org%2Fplatform?with_projects=false":
			_, _ = w.Write([]byte(`{"id":1}`))
		case "/api/v4/groups/missing%2Fgroup?with_projects=false":
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"404 Group Not Found"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	c := New(srv.URL, "glpat-secret", false)
	u, err := c.Test(context.Background(), []string{"org/platform"})
	if err != nil || u.Username != "jdoe" || u.Name != "Jane Doe" {
		t.Fatalf("Test success: got (%+v, %v)", u, err)
	}
	if !slices.Contains(seenPaths, "/api/v4/groups/org%2Fplatform?with_projects=false") {
		t.Fatalf("expected percent-encoded nested group path, saw %v", seenPaths)
	}

	if _, err := c.Test(context.Background(), []string{"org/platform", "missing/group"}); err == nil {
		t.Fatal("expected error when a group is missing")
	}

	bad := New(srv.URL, "wrong", false)
	if _, err := bad.Test(context.Background(), nil); err == nil {
		t.Fatal("expected auth error")
	}
}

func TestSearchMergeRequestsNormalizeDedupeSortAndPartialErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("PRIVATE-TOKEN") != "glpat-secret" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"message":"401 Unauthorized"}`))
			return
		}
		switch {
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/org%2Fcore/merge_requests?"):
			if !strings.Contains(r.RequestURI, "search=22674") || !strings.Contains(r.RequestURI, "include_subgroups=true") {
				t.Errorf("unexpected query: %s", r.RequestURI)
			}
			_, _ = w.Write([]byte(`[
				{
					"id": 1001,
					"iid": 42,
					"project_id": 10,
					"title": "Fix auth flow",
					"state": "opened",
					"draft": true,
					"web_url": "https://gitlab.example/org/core/api/-/merge_requests/42",
					"updated_at": "2026-03-02T10:00:00Z",
					"references": {"full": "org/core/api!42"}
				},
				{
					"id": 1002,
					"iid": 7,
					"project_id": 11,
					"title": "Fallback from web_url",
					"state": "locked",
					"work_in_progress": false,
					"web_url": "https://gitlab.example/org/core/web-app/-/merge_requests/7",
					"updated_at": "2026-03-02T10:00:00Z",
					"references": {"full": ""}
				}
			]`))
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/org%2Fother/merge_requests?"):
			_, _ = w.Write([]byte(`[
				{
					"id": 1001,
					"iid": 42,
					"project_id": 10,
					"title": "Duplicate across groups",
					"state": "opened",
					"draft": true,
					"web_url": "https://gitlab.example/org/core/api/-/merge_requests/42",
					"updated_at": "2026-03-02T10:00:00Z",
					"references": {"full": "org/core/api!42"}
				},
				{
					"id": 1003,
					"iid": 15,
					"project_id": 99,
					"title": "Fallback to project id",
					"state": "merged",
					"web_url": "",
					"updated_at": "2026-03-05T12:00:00Z"
				},
				{
					"id": 1004,
					"iid": 3,
					"project_id": 12,
					"title": "Old closed MR",
					"state": "closed",
					"web_url": "https://gitlab.example/org/other/worker/-/merge_requests/3",
					"updated_at": "2026-01-01T00:00:00Z",
					"references": {"full": "org/other/worker!3"}
				}
			]`))
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/missing/merge_requests?"):
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"404 Group Not Found"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	c := New(srv.URL, "glpat-secret", false)
	mrs, groupErrs, err := c.SearchMergeRequests(context.Background(), []string{"org/core", "org/other", "missing"}, "22674")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groupErrs) != 1 || groupErrs[0].Group != "missing" {
		t.Fatalf("expected 1 partial error for missing, got %+v", groupErrs)
	}
	if len(mrs) != 4 {
		t.Fatalf("expected 4 deduplicated MRs, got %d: %+v", len(mrs), mrs)
	}
	// Sorted by updatedAt desc, then projectName asc, then iid asc.
	if mrs[0].ID != 1003 || mrs[0].ProjectName != "Project #99" || mrs[0].State != "merged" {
		t.Fatalf("mr[0] = %+v", mrs[0])
	}
	if mrs[1].ID != 1001 || mrs[1].ProjectName != "api" || mrs[1].State != "open" || !mrs[1].Draft {
		t.Fatalf("mr[1] = %+v", mrs[1])
	}
	if mrs[2].ID != 1002 || mrs[2].ProjectName != "web-app" || mrs[2].State != "open" {
		t.Fatalf("mr[2] = %+v", mrs[2])
	}
	if mrs[3].ID != 1004 || mrs[3].ProjectName != "worker" || mrs[3].State != "closed" {
		t.Fatalf("mr[3] = %+v", mrs[3])
	}

	// All groups fail -> returns error
	if _, _, err := c.SearchMergeRequests(context.Background(), []string{"missing"}, "22674"); err == nil {
		t.Fatal("expected error when all groups fail")
	}

	// Auth failure -> returns 401 APIError
	bad := New(srv.URL, "wrong", false)
	_, _, err = bad.SearchMergeRequests(context.Background(), []string{"org/core"}, "22674")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusUnauthorized {
		t.Fatalf("expected 401 APIError, got %v", err)
	}
}

func TestClientTestPrefersRealErrorOverCancellation(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.RequestURI {
		case "/api/v4/user":
			_ = json.NewEncoder(w).Encode(User{Username: "jdoe", Name: "Jane Doe"})
		case "/api/v4/groups/slow?with_projects=false":
			<-r.Context().Done()
		case "/api/v4/groups/missing?with_projects=false":
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"404 Group Not Found"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	c := New(srv.URL, "glpat-secret", false)
	_, err := c.Test(context.Background(), []string{"slow", "missing"})
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusNotFound {
		t.Fatalf("expected 404 APIError instead of cancellation, got %v", err)
	}
}

func TestSearchMergeRequestsSanitizesWebURLPartial403AndRedirects(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/ok/merge_requests?"):
			_, _ = w.Write([]byte(`[
				{
					"id": 2001,
					"iid": 1,
					"project_id": 5,
					"title": "Unsafe URL MR",
					"state": "opened",
					"web_url": "javascript:alert(1)",
					"updated_at": "2026-03-02T10:00:00Z",
					"references": {"full": "ok/repo!1"}
				},
				{
					"id": 2002,
					"iid": 2,
					"project_id": 5,
					"title": "Safe URL MR",
					"state": "merged",
					"web_url": "https://gitlab.example/ok/repo/-/merge_requests/2",
					"updated_at": "2026-03-01T10:00:00Z",
					"references": {"full": "ok/repo!2"}
				}
			]`))
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/forbidden/merge_requests?"):
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"message":"403 Forbidden"}`))
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/redirect/merge_requests?"):
			w.Header().Set("Location", "https://gitlab.example/redirected")
			w.WriteHeader(http.StatusMovedPermanently)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	c := New(srv.URL, "glpat-secret", false)
	mrs, groupErrs, err := c.SearchMergeRequests(context.Background(), []string{"ok", "forbidden"}, "123")
	if err != nil {
		t.Fatalf("partial 403 should not fail entire search: %v", err)
	}
	if len(groupErrs) != 1 || groupErrs[0].Group != "forbidden" {
		t.Fatalf("expected 1 partial error for forbidden, got %+v", groupErrs)
	}
	if len(mrs) != 2 {
		t.Fatalf("expected 2 MRs, got %d", len(mrs))
	}
	if mrs[0].ID != 2001 || mrs[0].WebURL != "" {
		t.Fatalf("expected javascript: web_url to be stripped, got %+v", mrs[0])
	}
	if mrs[1].ID != 2002 || mrs[1].WebURL != "https://gitlab.example/ok/repo/-/merge_requests/2" {
		t.Fatalf("expected https web_url to be preserved, got %+v", mrs[1])
	}

	// All groups 403 -> returns 403 APIError
	_, _, err = c.SearchMergeRequests(context.Background(), []string{"forbidden"}, "123")
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusForbidden {
		t.Fatalf("expected 403 APIError when all groups return 403, got %v", err)
	}

	// 3xx redirect -> clear base URL guidance message
	_, _, err = c.SearchMergeRequests(context.Background(), []string{"redirect"}, "123")
	if !errors.As(err, &apiErr) || apiErr.Status != http.StatusMovedPermanently || !strings.Contains(apiErr.Message, "redirected") {
		t.Fatalf("expected clear 301 redirect error, got %v", err)
	}
}

func TestClientInsecureSkipVerifyWithSelfSignedTLS(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.RequestURI == "/api/v4/user":
			_ = json.NewEncoder(w).Encode(User{Username: "tlsuser", Name: "TLS User"})
		case strings.HasPrefix(r.RequestURI, "/api/v4/groups/internal/merge_requests?"):
			_, _ = w.Write([]byte(`[{
				"id": 9001,
				"iid": 5,
				"project_id": 1,
				"title": "Internal MR",
				"state": "opened",
				"web_url": "https://gitlab.internal/internal/app/-/merge_requests/5",
				"updated_at": "2026-03-02T10:00:00Z",
				"references": {"full": "internal/app!5"}
			}]`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	strict := New(srv.URL, "glpat-secret", false)
	if _, err := strict.Test(context.Background(), nil); err == nil || !IsTLSError(err) {
		t.Fatalf("expected TLS verification error with strict client, got %v", err)
	}

	insecure := New(srv.URL, "glpat-secret", true)
	u, err := insecure.Test(context.Background(), nil)
	if err != nil || u.Username != "tlsuser" {
		t.Fatalf("expected insecure client Test to succeed, got (%+v, %v)", u, err)
	}
	mrs, _, err := insecure.SearchMergeRequests(context.Background(), []string{"internal"}, "22041")
	if err != nil || len(mrs) != 1 || mrs[0].ProjectName != "app" {
		t.Fatalf("expected insecure client SearchMergeRequests to succeed, got (%+v, %v)", mrs, err)
	}
}
