package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/cache"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
)

func TestBoardsIncludeLocationAndAllowUnsupportedSprints(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case jira.Agile + "/board":
			fmt.Fprint(w, `{"isLast":true,"values":[{"id":7,"name":"Scrum board","type":"scrum","location":{"projectKey":"ENG","projectName":"Engineering","displayName":"Engineering Workspace"}}]}`)
		case jira.Agile + "/board/7/configuration":
			fmt.Fprint(w, `{"id":7,"name":"Scrum board","type":"scrum","columnConfig":{"columns":[]}}`)
		case jira.Agile + "/board/7/sprint":
			http.Error(w, "This board does not support sprints", http.StatusBadRequest)
		case "/rest/software/1.0/board/7/issue":
			fmt.Fprint(w, `{"isLast":true,"issues":[{"key":"ENG-1"}]}`)
		default:
			t.Errorf("unexpected Jira request %s", r.URL)
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()

	app := gin.New()
	app.Use(func(c *gin.Context) {
		c.Set("user", store.User{ID: "test-user"})
		c.Set("jira", jira.New(jira.Credentials{SiteURL: upstream.URL}))
	})
	s := server{cache: cache.New(time.Minute)}
	app.GET("/boards", s.boards)
	app.GET("/boards/:boardId", s.board)
	for _, name := range []string{"eng", "engineering", "workspace", "scrum"} {
		res := httptest.NewRecorder()
		app.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/boards?name="+name, nil))
		var boards []jira.Board
		if res.Code != http.StatusOK || json.Unmarshal(res.Body.Bytes(), &boards) != nil || len(boards) != 1 ||
			boards[0].Location == nil || boards[0].Location.ProjectKey != "ENG" || boards[0].Location.ProjectName != "Engineering" || boards[0].Location.DisplayName != "Engineering Workspace" {
			t.Fatalf("directory search %q: %d %s", name, res.Code, res.Body)
		}
	}
	res := httptest.NewRecorder()
	app.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/boards/7", nil))
	var board struct {
		Sprints []json.RawMessage
		Issues  []jira.Issue
	}
	if res.Code != http.StatusOK || json.Unmarshal(res.Body.Bytes(), &board) != nil || board.Sprints == nil || len(board.Sprints) != 0 || len(board.Issues) != 1 {
		t.Fatalf("board with unsupported sprints: %d %s", res.Code, res.Body)
	}
}
