package jira

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestIssueLinkRequests(t *testing.T) {
	const types = `{"issueLinkTypes":[{"id":"101","name":"Blocks","inward":"is blocked by","outward":"blocks"}]}`
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "GET /rest/api/3/issueLinkType":
			fmt.Fprint(w, types)
		case "POST /rest/api/3/issueLink":
			var payload map[string]map[string]string
			want := map[string]map[string]string{
				"type":         {"name": "Blocks"},
				"inwardIssue":  {"key": "QA-1"},
				"outwardIssue": {"key": "QA-2"},
			}
			if err := json.NewDecoder(r.Body).Decode(&payload); err != nil || !reflect.DeepEqual(payload, want) {
				t.Errorf("create payload: %v, error: %v", payload, err)
			}
			w.WriteHeader(http.StatusCreated)
		case "DELETE /rest/api/3/issueLink/508":
			w.WriteHeader(http.StatusNoContent)
		default:
			t.Errorf("unexpected Jira request %s %s", r.Method, r.URL)
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()

	client := New(Credentials{SiteURL: upstream.URL})
	ctx := context.Background()
	if data, err := client.Raw(ctx, IssueLinkTypesPath); err != nil || string(data) != types {
		t.Fatalf("link types: %s, error: %v", data, err)
	}
	if err := client.CreateIssueLink(ctx, "Blocks", "QA-1", "QA-2"); err != nil {
		t.Fatal(err)
	}
	if err := client.DeleteIssueLink(ctx, "508"); err != nil {
		t.Fatal(err)
	}
}
