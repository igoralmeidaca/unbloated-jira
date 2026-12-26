package jira

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"testing"
)

func TestJiraCloudRequests(t *testing.T) {
	ctx := context.Background()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, token, ok := r.BasicAuth()
		if !ok || user != "jira@example.test" || token != "sample-token" {
			t.Error("missing Jira Basic authentication")
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.Method + " " + r.URL.Path {
		case "POST " + REST + "/search/jql":
			var in SearchInput
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
				t.Error(err)
			}
			if !reflect.DeepEqual(in.Fields, ListFields) {
				t.Errorf("list projection: %+v", in.Fields)
			}
			switch {
			case strings.HasPrefix(in.JQL, "parent ="):
				fmt.Fprint(w, `{"issues":[{"key":"QA-2"}],"isLast":true}`)
			case in.NextPageToken == "page-2":
				fmt.Fprint(w, `{"issues":[{"key":"QA-3"}],"isLast":true}`)
			default:
				fmt.Fprint(w, `{"issues":[{"key":"QA-1"}],"nextPageToken":"page-2"}`)
			}
		case "GET " + REST + "/myself":
			fmt.Fprint(w, `{"accountId":"account-1"}`)
		case "GET " + REST + "/issue/QA-1":
			if r.URL.Query().Get("fields") != "*all,-comment,-worklog" {
				t.Error("detail projection should exclude comment and worklog payloads")
			}
			fmt.Fprint(w, `{"key":"QA-1","fields":{"summary":"Sample","attachment":[],"description":{"version":1,"type":"doc"}}}`)
		case "GET " + REST + "/issue/QA-1/editmeta":
			fmt.Fprint(w, `{"fields":{"customfield_1":{"schema":{"type":"number"},"operations":["set"]}}}`)
		case "GET " + REST + "/issue/QA-1/transitions":
			fmt.Fprint(w, `{"transitions":[{"id":"11","to":{"id":"3"}}]}`)
		case "PUT " + REST + "/issue/QA-1":
			var in struct {
				Fields map[string]any
				Update map[string]any
			}
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Fields["customfield_1"] != float64(42) || in.Update["labels"] == nil {
				t.Errorf("update: %+v %v", in, err)
			}
			w.WriteHeader(204)
		case "POST " + REST + "/issue/QA-1/transitions":
			var in struct{ Transition struct{ ID string } }
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Transition.ID != "11" {
				t.Errorf("transition: %+v %v", in, err)
			}
			w.WriteHeader(204)
		case "GET " + REST + "/issue/QA-1/comment":
			fmt.Fprint(w, `{"comments":[{"id":"17"}]}`)
		case "GET " + REST + "/issue/QA-1/changelog":
			fmt.Fprint(w, `{"values":[{"id":"17","items":[{"field":"status"}]}]}`)
		case "POST " + REST + "/issue/QA-1/comment":
			var in struct{ Body Node }
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.Body.Content) == 0 || in.Body.Content[0].Type != "blockquote" {
				t.Errorf("comment: %+v %v", in, err)
			}
			w.WriteHeader(201)
			fmt.Fprint(w, `{"id":"18"}`)
		case "GET " + Agile + "/board":
			if r.URL.Query().Get("startAt") == "0" {
				fmt.Fprint(w, `{"values":[{"id":7,"name":"Scrum","type":"scrum"}],"total":2}`)
			} else {
				fmt.Fprint(w, `{"values":[{"id":8,"name":"Kanban","type":"kanban"}],"isLast":true}`)
			}
		case "GET " + Agile + "/board/7/configuration":
			fmt.Fprint(w, `{"id":7,"columnConfig":{"columns":[{"name":"To Do","statuses":[{"id":"1"}]}]}}`)
		case "GET " + Agile + "/board/7/sprint":
			fmt.Fprint(w, `{"values":[{"id":4,"name":"Sprint 4","state":"active"}],"isLast":true}`)
		case "GET /rest/software/1.0/board/7/sprint/4/issue":
			q := r.URL.Query()
			if q.Get("jql") != "assignee = currentUser()" || q.Get("nextPageToken") != "board-page" || q.Get("fields") != strings.Join(ListFields, ",") {
				t.Errorf("board filters: %v", q)
			}
			fmt.Fprint(w, `{"issues":[{"key":"QA-1"}],"isLast":true}`)
		case "GET " + REST + "/attachment/thumbnail/17":
			if r.URL.Query().Get("redirect") != "false" || r.Header.Get("Range") != "bytes=0-9" {
				t.Errorf("attachment query: %v", r.URL)
			}
			w.WriteHeader(206)
			fmt.Fprint(w, "image data")
		default:
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	c := New(Credentials{SiteURL: srv.URL, Email: "jira@example.test", Token: "sample-token"})
	if _, err := c.Raw(ctx, REST+"/myself"); err != nil {
		t.Fatal(err)
	}
	first, err := c.Search(ctx, SearchInput{JQL: "assignee = currentUser()", MaxResults: 10})
	if err != nil || first.NextPageToken != "page-2" || len(first.Issues) != 1 {
		t.Fatalf("first page: %+v %v", first, err)
	}
	next, err := c.Search(ctx, SearchInput{JQL: "assignee = currentUser()", NextPageToken: first.NextPageToken})
	if err != nil || !next.IsLast || next.Issues[0].Key != "QA-3" {
		t.Fatalf("next page: %+v %v", next, err)
	}
	detail, err := c.Detail(ctx, "QA-1", "")
	if err != nil || detail.Issue.Key != "QA-1" || len(detail.Children) != 1 || !strings.Contains(string(detail.EditMeta), "customfield_1") || !strings.Contains(string(detail.Transitions), "11") {
		t.Fatalf("detail: %+v %v", detail, err)
	}
	if err = c.UpdateIssue(ctx, "QA-1", map[string]any{"customfield_1": 42}, map[string]any{"labels": []any{map[string]string{"add": "triaged"}}}); err != nil {
		t.Fatal(err)
	}
	if err = c.Transition(ctx, "QA-1", "11", nil); err != nil {
		t.Fatal(err)
	}
	comments, err := c.Comment(ctx, "QA-1", "", http.MethodGet, nil, "")
	if err != nil || !strings.Contains(string(comments), "comments") || strings.Contains(string(comments), "items") {
		t.Fatalf("comments: %s %v", comments, err)
	}
	activity, err := c.Raw(ctx, IssuePath("QA-1")+"/changelog")
	if err != nil || !strings.Contains(string(activity), "items") || strings.Contains(string(activity), "comments") {
		t.Fatalf("activity: %s %v", activity, err)
	}
	reply := ReplyADF("Reply", "Jira author", "Quoted text")
	if _, err = c.Comment(ctx, "QA-1", "", http.MethodPost, &reply, ""); err != nil {
		t.Fatal(err)
	}
	boards, err := Pages[Board](ctx, c, Agile+"/board", nil)
	if err != nil || len(boards) != 2 || boards[1].ID != 8 {
		t.Fatalf("boards: %+v %v", boards, err)
	}
	if _, err = c.Raw(ctx, BoardPath("7")+"/configuration"); err != nil {
		t.Fatal(err)
	}
	sprints, err := Pages[Board](ctx, c, BoardPath("7")+"/sprint", url.Values{"state": {"active"}})
	if err != nil || len(sprints) != 1 || sprints[0].ID != 4 {
		t.Fatalf("sprints: %+v %v", sprints, err)
	}
	page, err := c.BoardIssues(ctx, "7", "4", "assignee = currentUser()", "board-page")
	if err != nil || len(page.Issues) != 1 || !page.IsLast {
		t.Fatalf("board page: %+v %v", page, err)
	}
	attachment, err := c.Attachment(ctx, "17", "bytes=0-9", true)
	if err != nil {
		t.Fatal(err)
	}
	defer attachment.Body.Close()
	data, err := io.ReadAll(attachment.Body)
	if err != nil || string(data) != "image data" || attachment.StatusCode != 206 {
		t.Fatalf("attachment: %s %v", data, err)
	}
}

func TestJiraErrorAndSiteValidation(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Retry-After", "12")
		w.WriteHeader(429)
		fmt.Fprint(w, `{"errorMessages":["Rate limited"]}`)
	}))
	defer srv.Close()
	c := New(Credentials{SiteURL: srv.URL})
	_, err := c.Raw(context.Background(), REST+"/myself")
	var apiError *APIError
	if !errors.As(err, &apiError) || apiError.Status != 429 || apiError.RetryAfter != "12" {
		t.Fatalf("error: %#v", err)
	}
	if site, err := ValidateSite(" https://WORK.atlassian.net/ "); err != nil || site != "https://work.atlassian.net" {
		t.Fatalf("valid site: %q, %v", site, err)
	}
	for _, input := range []string{"http://work.atlassian.net", "https://work.atlassian.net:443", "https://work.atlassian.net/api", "https://work.atlassian.net.evil.test", "https://work.atlassian.net@evil.test", "https://localhost"} {
		if _, err := ValidateSite(input); err == nil {
			t.Errorf("accepted %q", input)
		}
	}
}

func TestResolveADFMediaIDsWithoutDownloading(t *testing.T) {
	const fileID = "28bde628-3e8b-43f3-b3f9-3a18678d47d3"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == IssuePath("QA-1") && r.URL.Query().Get("fields") == "attachment" {
			fmt.Fprint(w, `{"fields":{"attachment":[{"id":"17","filename":"screenshot.png"}]}}`)
			return
		}
		if r.URL.Path != REST+"/attachment/content/17" || r.URL.Query().Get("redirect") != "true" {
			t.Errorf("unexpected media lookup %s", r.URL)
		}
		w.Header().Set("Location", "https://api.media.atlassian.com/file/"+fileID+"/binary?token=example")
		w.WriteHeader(http.StatusSeeOther)
	}))
	defer srv.Close()
	client := New(Credentials{SiteURL: srv.URL})
	issue := Issue{Fields: map[string]json.RawMessage{
		"attachment":  json.RawMessage(`[{"id":"17","filename":"screenshot.png"}]`),
		"description": json.RawMessage(`{"version":1,"type":"doc","content":[{"type":"mediaSingle","content":[{"type":"media","attrs":{"id":"` + fileID + `"}}]}]}`),
	}}
	if got := client.ResolveMediaIDs(context.Background(), issue); got[fileID] != "17" {
		t.Fatalf("media mapping: %+v", got)
	}
	comments := json.RawMessage(`[{"body":` + string(issue.Fields["description"]) + `}]`)
	if got := client.ResolveCommentMediaIDs(context.Background(), "QA-1", comments); got[fileID] != "17" {
		t.Fatalf("comment media mapping: %+v", got)
	}

}

func TestBoardIssuesFallsBackToAgilePagination(t *testing.T) {
	for _, tc := range []struct {
		name, sprint, path string
	}{
		{name: "board", path: "/board/7/issue"},
		{name: "sprint", sprint: "4", path: "/board/7/sprint/4/issue"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			requests := make(chan string, 5)
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				q := r.URL.Query()
				requests <- r.URL.Path + ":" + q.Get("startAt")
				if r.Method != http.MethodGet || q.Get("fields") != strings.Join(ListFields, ",") || q.Get("jql") != "assignee = currentUser()" || q.Has("nextPageToken") {
					t.Errorf("unexpected board request: %s %s", r.Method, r.URL)
				}
				switch r.URL.Path {
				case "/rest/software/1.0" + tc.path:
					http.NotFound(w, r)
				case Agile + tc.path:
					switch q.Get("startAt") {
					case "0":
						fmt.Fprint(w, `{"startAt":0,"maxResults":1,"total":2,"issues":[{"key":"QA-1"}]}`)
					case "1":
						fmt.Fprint(w, `{"startAt":1,"maxResults":1,"total":2,"issues":[{"key":"QA-2"}]}`)
					default:
						t.Errorf("unexpected startAt: %q", q.Get("startAt"))
						w.WriteHeader(400)
					}
				default:
					t.Errorf("unexpected path: %s", r.URL)
					http.NotFound(w, r)
				}
			}))
			defer srv.Close()
			client := New(Credentials{SiteURL: srv.URL})
			ctx := context.Background()
			first, err := client.BoardIssues(ctx, "7", tc.sprint, "assignee = currentUser()", "")
			if err != nil || len(first.Issues) != 1 || first.Issues[0].Key != "QA-1" || first.IsLast || first.NextPageToken != "offset:1" {
				t.Fatalf("first fallback page: %+v, %v", first, err)
			}
			last, err := client.BoardIssues(ctx, "7", tc.sprint, "assignee = currentUser()", first.NextPageToken)
			if err != nil || len(last.Issues) != 1 || last.Issues[0].Key != "QA-2" || !last.IsLast || last.NextPageToken != "" {
				t.Fatalf("last fallback page: %+v, %v", last, err)
			}
			if len(requests) != 3 {
				t.Fatalf("expected one enhanced and two Agile requests, got %d", len(requests))
			}
			for _, want := range []string{"/rest/software/1.0" + tc.path + ":", Agile + tc.path + ":0", Agile + tc.path + ":1"} {
				if got := <-requests; got != want {
					t.Errorf("request = %s, want %s", got, want)
				}
			}
		})
	}
}

func TestBoardIssuesCanResumeFromAnEnhancedPage(t *testing.T) {
	const path = "/board/7/issue"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		switch {
		case r.URL.Path == "/rest/software/1.0"+path && !q.Has("nextPageToken"):
			fmt.Fprint(w, `{"nextPageToken":"jira:cursor","issues":[{"key":"QA-1"},{"key":"QA-2"}]}`)
		case r.URL.Path == "/rest/software/1.0"+path && q.Get("nextPageToken") == "jira:cursor":
			http.NotFound(w, r)
		case r.URL.Path == Agile+path && q.Get("startAt") == "2" && !q.Has("nextPageToken"):
			fmt.Fprint(w, `{"startAt":2,"total":3,"issues":[{"key":"QA-3"}]}`)
		default:
			t.Errorf("unexpected board request: %s", r.URL)
			w.WriteHeader(400)
		}
	}))
	defer srv.Close()
	client := New(Credentials{SiteURL: srv.URL})
	ctx := context.Background()
	first, err := client.BoardIssues(ctx, "7", "", "", "")
	if err != nil || first.NextPageToken == "" || len(first.Issues) != 2 {
		t.Fatalf("enhanced page: %+v, %v", first, err)
	}
	last, err := client.BoardIssues(ctx, "7", "", "", first.NextPageToken)
	if err != nil || !last.IsLast || len(last.Issues) != 1 || last.Issues[0].Key != "QA-3" {
		t.Fatalf("resumed fallback page: %+v, %v", last, err)
	}
}

func TestQuickSearchRanksPickerAndFallsBack(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "GET " + IssuePath("ATL-7"):
			fmt.Fprint(w, `{"id":"7","key":"ATL-7","fields":{"summary":"Exact issue"}}`)
		case "GET " + REST + "/issue/picker":
			if r.URL.Query().Get("showSubTasks") != "true" {
				t.Errorf("picker excludes subtasks: %v", r.URL)
			}
			switch r.URL.Query().Get("query") {
			case "7", "ATL-7":
				fmt.Fprint(w, `{"sections":[{"issues":[{"key":"QA-42","summaryText":"Contains text"},{"key":"ATL-71","summaryText":"Key prefix"},{"key":"ATL-7","summaryText":"Picker version"}]},{"issues":[{"key":"ATL-7","summaryText":"Duplicate"}]}]}`)
			case "text query":
				fmt.Fprint(w, `{"sections":[{"issues":[]}]}`)
			default:
				t.Errorf("unexpected picker query: %v", r.URL)
			}
		case "POST " + REST + "/search/jql":
			var in SearchInput
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || !strings.Contains(in.JQL, `text ~ "text query"`) {
				t.Errorf("unexpected fallback: %+v %v", in, err)
			}
			fmt.Fprint(w, `{"issues":[{"key":"QA-1"}],"isLast":true}`)
		default:
			t.Errorf("unexpected search request: %s %s", r.Method, r.URL)
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	client := New(Credentials{SiteURL: srv.URL})
	for _, query := range []string{"7", "ATL-7"} {
		page, err := client.QuickSearch(t.Context(), query)
		if err != nil || len(page.Issues) != 3 || page.Issues[0].Key != "ATL-7" || page.Issues[1].Key != "ATL-71" {
			t.Fatalf("ranking for %q: %+v %v", query, page, err)
		}
		if query == "ATL-7" && string(page.Issues[0].Fields["summary"]) != `"Exact issue"` {
			t.Fatalf("exact result was replaced by the picker: %+v", page.Issues[0])
		}
	}
	page, err := client.QuickSearch(t.Context(), "text query")
	if err != nil || len(page.Issues) != 1 || page.Issues[0].Key != "QA-1" {
		t.Fatalf("JQL fallback: %+v %v", page, err)
	}
}

func TestAvatarURLAndPublicAddresses(t *testing.T) {
	const site = "https://work.atlassian.net"
	for _, raw := range []string{
		site + "/secure/useravatar", "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net/123",
		"https://avatar-management.services.atlassian.com/123", "https://secure.gravatar.com/avatar/123",
		"https://i0.wp.com/example/avatar", "https://media.atlassian.net:443/image",
	} {
		if _, err := validateAvatarURL(raw, site); err != nil {
			t.Errorf("valid avatar URL %q: %v", raw, err)
		}
	}
	for _, raw := range []string{
		"http://work.atlassian.net/avatar", "https://work.atlassian.net:8443/avatar",
		"https://user@work.atlassian.net/avatar", "https://work.atlassian.net.evil.example/avatar",
		"https://work.atlassian.net./avatar", "https://127.0.0.1/avatar", "https://[::1]/avatar",
		"https://169.254.169.254/avatar", "https://notgravatar.com/avatar",
		"//secure.gravatar.com/avatar", "https://secure.gravatar.com/avatar#fragment",
	} {
		if _, err := validateAvatarURL(raw, site); err == nil {
			t.Errorf("accepted unsupported avatar URL %q", raw)
		}
	}
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.4", "::1", "fc00::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "192.0.2.4"} {
		if publicAvatarIP(netip.MustParseAddr(ip)) {
			t.Errorf("accepted non-public avatar address %s", ip)
		}
	}
	if !publicAvatarIP(netip.MustParseAddr("8.8.8.8")) || !publicAvatarIP(netip.MustParseAddr("2606:4700:4700::1111")) {
		t.Fatal("public IPv4 and IPv6 addresses should be eligible")
	}
}

type avatarRoundTripper func(*http.Request) (*http.Response, error)

func (f avatarRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestAvatarAuthenticationRedirectsAndImageValidation(t *testing.T) {
	client := New(Credentials{SiteURL: "https://work.atlassian.net", Email: "jira@example.test", Token: "sample-token"})
	png := "\x89PNG\r\n\x1a\n"
	calls := 0
	transport := avatarRoundTripper(func(req *http.Request) (*http.Response, error) {
		calls++
		res := &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(png))}
		switch req.URL.Hostname() {
		case "work.atlassian.net":
			email, token, ok := req.BasicAuth()
			if !ok || email != "jira@example.test" || token != "sample-token" {
				t.Error("Jira host did not receive its Basic Auth header")
			}
			res.StatusCode = http.StatusFound
			res.Header.Set("Location", "https://secure.gravatar.com/avatar/123")
			if req.URL.Path == "/blocked" {
				res.Header.Set("Location", "https://127.0.0.1/avatar")
			}
		case "secure.gravatar.com":
			if req.Header.Get("Authorization") != "" {
				t.Error("sent Jira authorization to avatar CDN")
			}
			res.Header.Set("Content-Type", "image/png")
			if req.URL.Path == "/invalid" {
				res.Body = io.NopCloser(strings.NewReader("<html>invalid</html>"))
			}
		default:
			t.Errorf("request reached disallowed host %s", req.URL)
		}
		return res, nil
	})
	test := func(raw string) (Avatar, error) {
		u, err := client.AvatarURL(raw)
		if err != nil {
			t.Fatal(err)
		}
		return client.fetchAvatar(t.Context(), u, transport)
	}
	image, err := test("https://work.atlassian.net/avatar")
	if err != nil || image.ContentType != "image/png" || string(image.Data) != png || calls != 2 {
		t.Fatalf("redirected avatar: %+v, %v, %d calls", image, err, calls)
	}
	if _, err = test("https://work.atlassian.net/blocked"); err == nil || calls != 3 {
		t.Fatalf("unsafe redirect: %v, %d calls", err, calls)
	}
	if _, err = test("https://secure.gravatar.com/invalid"); err == nil {
		t.Fatal("accepted incorrect image MIME")
	}
}

func TestChangelogNewestFirst(t *testing.T) {
	for _, test := range []struct {
		name      string
		ids       []int
		size      int
		wantPages [][]string
	}{
		{name: "single page ascending", ids: []int{1, 2, 10}, size: 10, wantPages: [][]string{{"10", "2", "1"}}},
		{name: "multi-page ascending", ids: []int{1, 2, 10, 11, 12, 13, 14}, size: 3, wantPages: [][]string{{"14", "13", "12"}, {"11", "10", "2"}, {"1"}}},
		{name: "multi-page descending", ids: []int{14, 13, 12, 11, 10, 2, 1}, size: 3, wantPages: [][]string{{"14", "13", "12"}, {"11", "10", "2"}, {"1"}}},
		{name: "numeric ties across page boundaries", ids: []int{1, 20, 10, 2, 14}, size: 2, wantPages: [][]string{{"14", "20"}, {"10", "2"}, {"1"}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != IssuePath("QA-1")+"/changelog" {
					t.Errorf("wrong changelog request: %s", r.URL)
					http.NotFound(w, r)
					return
				}
				offset, _ := strconv.Atoi(r.URL.Query().Get("startAt"))
				size, _ := strconv.Atoi(r.URL.Query().Get("maxResults"))
				values := []map[string]any{}
				for _, id := range test.ids[offset:min(len(test.ids), offset+size)] {
					day := id
					if id == 10 || id == 20 {
						day = 2
					} // Exercise numeric ordering at the same timestamp.
					values = append(values, map[string]any{"id": strconv.Itoa(id), "created": fmt.Sprintf("2026-12-%02dT10:00:00.000+0000", day), "author": map[string]any{"avatarUrls": map[string]string{"48x48": "https://work.atlassian.net/avatar"}}})
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"startAt": offset, "maxResults": size, "total": len(test.ids), "isLast": offset+len(values) >= len(test.ids), "values": values})
			}))
			defer upstream.Close()
			client := New(Credentials{SiteURL: upstream.URL})
			for index, want := range test.wantPages {
				offset := index * test.size
				page, err := client.Changelog(t.Context(), "QA-1", offset, test.size)
				if err != nil || page.StartAt != offset || page.MaxResults != test.size || page.Total != len(test.ids) || page.IsLast != (index == len(test.wantPages)-1) {
					t.Fatalf("page %d: %+v %v", index, page, err)
				}
				var got []string
				for _, raw := range page.Values {
					var entry struct {
						ID     string
						Author Profile
					}
					if err := json.Unmarshal(raw, &entry); err != nil || entry.Author.AvatarURLs["48x48"] == "" {
						t.Fatalf("changelog entry: %s %v", raw, err)
					}
					got = append(got, entry.ID)
				}
				if !reflect.DeepEqual(got, want) {
					t.Fatalf("page %d = %v, want %v", index, got, want)
				}
			}
		})
	}
}
