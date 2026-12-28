package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/config"
	"unbloated-jira/internal/crypto"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
)

type workLogHTTP struct {
	router http.Handler
	cookie *http.Cookie
}

func (app *workLogHTTP) request(t *testing.T, method, path, body string, status int) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, "/api"+path, strings.NewReader(body))
	if app.cookie != nil {
		req.AddCookie(app.cookie)
	}
	res := httptest.NewRecorder()
	app.router.ServeHTTP(res, req)
	if res.Code != status {
		t.Fatalf("%s %s: got %d, want %d: %s", method, path, res.Code, status, res.Body)
	}
	return res
}

func (app *workLogHTTP) register(t *testing.T, name string) {
	t.Helper()
	res := app.request(t, "POST", "/auth/register", `{"email":"`+name+`@example.test","password":"testing-password","name":"`+name+`"}`, 201)
	app.cookie = res.Result().Cookies()[0]
}

func newWorkLogHTTP(t *testing.T) (*workLogHTTP, *store.SQLite, *crypto.Keys) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := store.Open(filepath.Join(t.TempDir(), "work.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	keys, err := crypto.New(bytes.Repeat([]byte{7}, 32))
	if err != nil {
		t.Fatal(err)
	}
	return &workLogHTTP{router: Router(db, keys, config.Config{})}, db, keys
}

func readWorkLogJSON[T any](t *testing.T, res *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(res.Body.Bytes(), &value); err != nil {
		t.Fatal(err)
	}
	return value
}

const exampleConfirm = `{"items":[{"tempoWorklogId":"41","issueKey":"APP-1","issueSummary":"Improve search","classificationId":"development","seconds":3600,"workedDate":"2026-12-01","note":"Example"}]}`

func TestLocalWorkLogEndpoints(t *testing.T) {
	app, _, _ := newWorkLogHTTP(t)
	app.request(t, "GET", "/work-logs/summary?mode=month&period=2026-12", "", 401)
	app.request(t, "POST", "/tempo/preview", `{"from":"2026-12-01","to":"2026-12-01"}`, 401)
	app.register(t, "alice")
	app.request(t, "POST", "/tempo/preview", `{"from":"2026-12-01","to":"2026-12-01"}`, 409)
	classifications := readWorkLogJSON[[]store.Classification](t, app.request(t, "GET", "/classifications", "", 200))
	if len(classifications) != 2 {
		t.Fatalf("starter classifications: %+v", classifications)
	}
	custom := readWorkLogJSON[store.Classification](t, app.request(t, "POST", "/classifications", `{"name":"Testing","color":"green"}`, 201))
	app.request(t, "POST", "/classifications", `{"name":"testing","color":"amber"}`, 409)
	app.request(t, "POST", "/classifications", `{"name":"Testing","color":"unknown"}`, 400)
	custom = readWorkLogJSON[store.Classification](t, app.request(t, "PUT", "/classifications/"+custom.ID, `{"name":"QA","color":"orange"}`, 200))
	if custom.Name != "QA" || custom.Color != "orange" {
		t.Fatalf("updated classification: %+v", custom)
	}
	if got := readWorkLogJSON[store.SaveWorkLogsResult](t, app.request(t, "POST", "/work-logs/confirm", exampleConfirm, 200)); got.SavedCount != 1 || got.SkippedCount != 0 {
		t.Fatalf("confirmed: %+v", got)
	}
	if got := readWorkLogJSON[store.SaveWorkLogsResult](t, app.request(t, "POST", "/work-logs/confirm", exampleConfirm, 200)); got.SavedCount != 0 || got.SkippedCount != 1 {
		t.Fatalf("reconfirmed: %+v", got)
	}
	app.request(t, "POST", "/work-logs/confirm", `{"items":[]}`, 400)
	app.request(t, "POST", "/work-logs/confirm", strings.Replace(exampleConfirm, `"41"`, `"041"`, 1), 400)
	app.request(t, "GET", "/work-logs/summary?mode=month&period=2026-13", "", 400)
	app.request(t, "GET", "/work-logs?mode=week&period=2026-12", "", 400)
	res := app.request(t, "DELETE", "/classifications/development", "", 409)
	if !strings.Contains(res.Body.String(), "in use") {
		t.Fatalf("missing conflict explanation: %s", res.Body)
	}
	logs := readWorkLogJSON[[]store.WorkLog](t, app.request(t, "GET", "/work-logs?mode=month&period=2026-12&classificationId=development&text=search", "", 200))
	if len(logs) != 1 || logs[0].Seconds != 3600 || logs[0].IssueKey != "APP-1" || logs[0].Note != "Example" {
		t.Fatalf("logs: %+v", logs)
	}
	id := logs[0].ID
	path := "/work-logs/" + id
	change := `{"classificationId":"` + custom.ID + `"}`
	for _, extra := range []string{`"seconds":7200`, `"workedDate":"2027-01-02"`, `"note":"Updated"`, `"issueKey":"APP-2"`} {
		app.request(t, "PUT", path, strings.TrimSuffix(change, "}")+","+extra+"}", 400)
	}
	app.request(t, "PUT", path, `{"classificationId":""}`, 400)
	app.request(t, "PUT", path, `{"classificationId":"missing"}`, 400)
	app.request(t, "PUT", path, change, 204)
	updated := readWorkLogJSON[[]store.WorkLog](t, app.request(t, "GET", "/work-logs?classificationId="+custom.ID, "", 200))
	if len(updated) != 1 || updated[0].ClassificationID != custom.ID || updated[0].Seconds != logs[0].Seconds ||
		updated[0].WorkedDate != logs[0].WorkedDate || updated[0].Note != logs[0].Note || updated[0].IssueKey != logs[0].IssueKey {
		t.Fatalf("classification-only update: %+v", updated)
	}
	summary := readWorkLogJSON[store.WorkLogSummary](t, app.request(t, "GET", "/work-logs/summary?mode=year&period=2026", "", 200))
	if summary.TotalSeconds != 3600 || summary.EntryCount != 1 || summary.DistinctTicketCount != 1 || len(summary.Buckets) != 12 || summary.Buckets[11].ByClassification[custom.ID] != 1 {
		t.Fatalf("summary: %+v", summary)
	}
	alice := app.cookie
	app.register(t, "bob")
	foreign := readWorkLogJSON[store.Classification](t, app.request(t, "POST", "/classifications", `{"name":"Private","color":" #DDeeFF "}`, 201))
	if foreign.Color != "#ddeeff" {
		t.Fatalf("normalized RGB color: %+v", foreign)
	}
	app.request(t, "PUT", path, `{"classificationId":"`+foreign.ID+`"}`, 404)
	app.request(t, "DELETE", "/work-logs/"+id, "", 404)
	app.request(t, "DELETE", "/classifications/"+custom.ID, "", 404)
	if found := readWorkLogJSON[[]store.WorkLog](t, app.request(t, "GET", "/work-logs", "", 200)); len(found) != 0 {
		t.Fatalf("other user's logs: %+v", found)
	}
	app.cookie = alice
	app.request(t, "PUT", path, `{"classificationId":"`+foreign.ID+`"}`, 400)
	app.request(t, "DELETE", "/work-logs/"+id, "", 204)
	app.request(t, "DELETE", "/classifications/development", "", 204)
	app.request(t, "DELETE", "/classifications/"+custom.ID, "", 204)
}

type workLogRoundTripper func(*http.Request) (*http.Response, error)

func (f workLogRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestTempoSettingsAndPreviewEndpoints(t *testing.T) {
	app, db, keys := newWorkLogHTTP(t)
	app.register(t, "alice")
	app.request(t, "PUT", "/settings/tempo", `{"token":"not valid"}`, 400)
	app.request(t, "PUT", "/settings/tempo", `{"token":"tempo-private-token"}`, 204)
	res := app.request(t, "GET", "/auth/me", "", 200)
	if !strings.Contains(res.Body.String(), `"jiraConfigured":false`) || !strings.Contains(res.Body.String(), `"tempoConfigured":true`) {
		t.Fatalf("viewer: %s", res.Body)
	}
	app.request(t, "POST", "/settings/tempo/test", `{"token":""}`, 400)

	requests := []string{}
	transport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = transport })
	http.DefaultTransport = workLogRoundTripper(func(req *http.Request) (*http.Response, error) {
		requests = append(requests, req.Method+" "+req.URL.Host+req.URL.Path)
		payload := ""
		status := 200
		switch req.URL.Host + req.URL.Path {
		case "work.atlassian.net/rest/api/3/myself":
			login, token, ok := req.BasicAuth()
			if !ok || login != "jira@example.test" || token != "jira-private-token" {
				t.Fatal("invalid Jira authorization")
			}
			payload = `{"accountId":"jira-account","avatarUrls":{"48x48":"https://work.atlassian.net/avatar"}}`
		case "api.tempo.io/4/worklogs/user/jira-account":
			switch req.Header.Get("Authorization") {
			case "Bearer rejected":
				status = 401
			case "Bearer tempo-private-token":
				if req.URL.Query().Get("limit") == "1" {
					payload = `{"results":[]}`
				} else {
					payload = `{"results":[
						{"tempoWorklogId":39,"issue":{"id":10019},"timeSpentSeconds":600,"startDate":"2026-11-30"},
						{"tempoWorklogId":41,"issue":{"id":10021},"timeSpentSeconds":3600,"startDate":"2026-12-01"},
						{"tempoWorklogId":42,"issue":{"id":10022},"timeSpentSeconds":1200,"startDate":"2026-12-02","description":"Example note"},
						{"tempoWorklogId":43,"issue":{"id":10023},"timeSpentSeconds":300,"startDate":"2026-12-02"},
						{"tempoWorklogId":44,"issue":{"id":10024,"key":"APP-4","summary":"Already provided"},"timeSpentSeconds":300,"startDate":"2026-12-31"},
						{"tempoWorklogId":45,"issue":{"id":10025},"timeSpentSeconds":300,"startDate":"2027-01-01"}
					]}`
				}
			default:
				t.Fatal("incorrect Tempo authorization")
			}
		case "work.atlassian.net/rest/api/3/search/jql":
			var query jira.SearchInput
			if err := json.NewDecoder(req.Body).Decode(&query); err != nil || req.Method != "POST" || query.JQL != "id in (10022,10023)" || !reflect.DeepEqual(query.Fields, []string{"summary"}) {
				t.Fatalf("unexpected Jira search: %+v, %v", query, err)
			}
			switch query.NextPageToken {
			case "":
				payload = `{"issues":[{"id":"10022","key":"APP-2","fields":{"summary":"Resolved summary"}}],"nextPageToken":"a"}`
			case "a":
				payload = `{"issues":[],"isLast":true}`
			default:
				t.Fatalf("unexpected Jira page token: %s", query.NextPageToken)
			}
		default:
			t.Fatalf("unexpected upstream call: %s %s", req.Method, req.URL)
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(payload))}, nil
	})

	settings := `{"siteUrl":"https://work.atlassian.net","email":"jira@example.test","token":"jira-private-token"}`
	app.request(t, "PUT", "/settings/jira", settings, 200)
	res = app.request(t, "GET", "/settings/jira", "", 200)
	if !strings.Contains(res.Body.String(), `"tempoConfigured":true`) || strings.Contains(res.Body.String(), "private-token") {
		t.Fatalf("settings: %s", res.Body)
	}
	u, err := db.UserByEmail(context.Background(), "alice@example.test")
	if err != nil || bytes.Contains(u.Credentials, []byte("private-token")) {
		t.Fatalf("credential storage: %v", err)
	}
	data, err := keys.Decrypt(u.Credentials, u.ID)
	if err != nil || !bytes.Contains(data, []byte(`"tempoToken":"tempo-private-token"`)) || !bytes.Contains(data, []byte(`"token":"jira-private-token"`)) {
		t.Fatalf("Jira save did not preserve encrypted Tempo token: %v", err)
	}
	app.request(t, "POST", "/settings/tempo/test", `{"token":""}`, 204)
	app.request(t, "POST", "/settings/tempo/test", `{"token":"rejected"}`, 403)
	count := len(requests)
	app.request(t, "POST", "/tempo/preview", `{"from":"2026-12-01","to":"2027-01-01"}`, 400)
	app.request(t, "POST", "/work-logs/confirm", exampleConfirm, 200)
	app.request(t, "GET", "/work-logs/summary?mode=month&period=2026-12", "", 200)
	if len(requests) != count {
		t.Fatalf("unexpected cloud calls from validation or SQLite endpoints: %+v", requests[count:])
	}

	type preview struct {
		Items        []tempoPreviewItem
		SkippedCount int
	}
	rangeBody := `{"from":"2026-12-01","to":"2026-12-31"}`
	result := readWorkLogJSON[preview](t, app.request(t, "POST", "/tempo/preview", rangeBody, 200))
	if result.SkippedCount != 1 || len(result.Items) != 3 || result.Items[0].IssueKey != "APP-2" || result.Items[0].IssueSummary != "Resolved summary" ||
		result.Items[0].Note != "Example note" || result.Items[0].TempoWorklogID != "42" || result.Items[1].IssueKey != "" ||
		result.Items[2].IssueSummary != "Already provided" || result.Items[2].WorkedDate != "2026-12-31" || len(requests)-count != 3 {
		t.Fatalf("preview: %+v, requests: %+v", result, requests[count:])
	}
	app.request(t, "DELETE", "/settings/jira", "", 204)
	res = app.request(t, "GET", "/auth/me", "", 200)
	if !strings.Contains(res.Body.String(), `"jiraConfigured":false`) || !strings.Contains(res.Body.String(), `"tempoConfigured":true`) || strings.Contains(res.Body.String(), "private-token") {
		t.Fatalf("viewer after disconnect: %s", res.Body)
	}
	app.request(t, "PUT", "/settings/jira", settings, 200)
	app.request(t, "DELETE", "/settings/tempo", "", 204)
	res = app.request(t, "GET", "/auth/me", "", 200)
	if !strings.Contains(res.Body.String(), `"jiraConfigured":true`) || !strings.Contains(res.Body.String(), `"tempoConfigured":false`) {
		t.Fatalf("viewer after removal: %s", res.Body)
	}
	app.request(t, "POST", "/tempo/preview", rangeBody, 409)
}

func TestTempoPreviewFallsBackWhenJiraRejectsIssueBatch(t *testing.T) {
	app, _, _ := newWorkLogHTTP(t)
	app.register(t, "alice")
	transport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = transport })

	var individualLookups []string
	batchCalls := 0
	http.DefaultTransport = workLogRoundTripper(func(req *http.Request) (*http.Response, error) {
		payload := ""
		status := http.StatusOK
		switch req.URL.Host + req.URL.Path {
		case "work.atlassian.net/rest/api/3/myself":
			payload = `{"accountId":"jira-account"}`
		case "api.tempo.io/4/worklogs/user/jira-account":
			payload = `{"results":[
				{"tempoWorklogId":51,"issue":{"id":10051},"timeSpentSeconds":900,"startDate":"2026-12-10"},
				{"tempoWorklogId":52,"issue":{"id":10052},"timeSpentSeconds":600,"startDate":"2026-12-10"},
				{"tempoWorklogId":53,"issue":{"id":10053,"key":"APP-53"},"timeSpentSeconds":300,"startDate":"2026-12-10"}
			]}`
		case "work.atlassian.net/rest/api/3/search/jql":
			batchCalls++
			var query jira.SearchInput
			if err := json.NewDecoder(req.Body).Decode(&query); err != nil || req.Method != http.MethodPost ||
				query.JQL != "id in (10051,10052,10053)" || !reflect.DeepEqual(query.Fields, []string{"summary"}) {
				t.Fatalf("unexpected Jira search: %+v, %v", query, err)
			}
			status = http.StatusBadRequest
			payload = `{"errorMessages":["An issue in the query does not exist"]}`
		case "work.atlassian.net/rest/api/3/issue/10051",
			"work.atlassian.net/rest/api/3/issue/10052",
			"work.atlassian.net/rest/api/3/issue/10053":
			if req.Method != http.MethodGet || req.URL.RawQuery != "fields=summary" {
				t.Fatalf("unexpected Jira lookup: %s %s", req.Method, req.URL)
			}
			individualLookups = append(individualLookups, req.URL.Path)
			switch req.URL.Path {
			case "/rest/api/3/issue/10051":
				status = http.StatusNotFound
			case "/rest/api/3/issue/10052":
				payload = `{"id":"10052","key":"APP-52","fields":{"summary":"Available ticket"}}`
			case "/rest/api/3/issue/10053":
				status = http.StatusForbidden
			}
		default:
			t.Fatalf("unexpected upstream call: %s %s", req.Method, req.URL)
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(payload))}, nil
	})
	app.request(t, "PUT", "/settings/jira", `{"siteUrl":"https://work.atlassian.net","email":"jira@example.test","token":"jira-test-token"}`, 200)
	app.request(t, "PUT", "/settings/tempo", `{"token":"tempo-test-token"}`, 204)
	response := app.request(t, "POST", "/tempo/preview", `{"from":"2026-12-10","to":"2026-12-10"}`, 200)
	result := readWorkLogJSON[struct {
		Items        []tempoPreviewItem
		SkippedCount int
	}](t, response)
	if result.SkippedCount != 0 || len(result.Items) != 3 {
		t.Fatalf("preview: %+v", result)
	}
	deleted, available, restricted := result.Items[0], result.Items[1], result.Items[2]
	if deleted.TempoWorklogID != "51" || deleted.IssueKey != "" ||
		available.TempoWorklogID != "52" || available.IssueKey != "APP-52" || available.IssueSummary != "Available ticket" ||
		restricted.TempoWorklogID != "53" || restricted.IssueKey != "" {
		t.Fatalf("preview issue resolution: %+v", result.Items)
	}
	wantLookups := []string{"/rest/api/3/issue/10051", "/rest/api/3/issue/10052", "/rest/api/3/issue/10053"}
	if batchCalls != 1 || !reflect.DeepEqual(individualLookups, wantLookups) {
		t.Fatalf("batch calls=%d, individual lookups=%v", batchCalls, individualLookups)
	}
}
