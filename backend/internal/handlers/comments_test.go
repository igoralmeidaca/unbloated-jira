package handlers

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/jira"
)

func commentTestRouter(site string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	app := gin.New()
	app.Use(func(c *gin.Context) {
		c.Set("jira", jira.New(jira.Credentials{
			SiteURL: site,
			Profile: jira.Profile{AccountID: "author"},
		}))
	})
	s := server{}
	app.POST("/issues/:key/comments", s.writeComment)
	app.PUT("/issues/:key/comments/:id", s.writeComment)
	app.POST("/issues/:key/attachments", s.uploadAttachments)
	return app
}

func TestWriteThreadedADFComment(t *testing.T) {
	for _, test := range []struct {
		name, parent, target, root  string
		nativeStatus, status, posts int
	}{
		{"root parent", "", "11", "11", 201, 201, 1},
		{"numeric zero parent", "0", "11", "11", 201, 201, 1},
		{"string zero parent", `"0"`, "11", "11", 201, 201, 1},
		{"numeric parent", "11", "22", "11", 201, 201, 1},
		{"quoted fallback", `"11"`, "22", "11", 400, 201, 2},
		{"no fallback on forbidden", `"11"`, "22", "11", 403, 403, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			var posted []struct {
				ParentID string
				Body     jira.Node
			}
			var requested []string
			var requests sync.Mutex
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests.Lock()
				defer requests.Unlock()
				switch r.Method {
				case http.MethodGet:
					id := strings.TrimPrefix(r.URL.Path, jira.IssuePath("QA-1")+"/comment/")
					requested = append(requested, id)
					parent := "null"
					if id == test.target && test.parent != "" {
						parent = test.parent
					}
					fmt.Fprintf(w, `{"parentId":%s,"author":{"displayName":"Author %s"},"body":{"type":"doc","version":1,"content":[{"type":"paragraph","content":[{"type":"text","text":"Original"}]}]}}`, parent, id)
				case http.MethodPost:
					if r.URL.Path != jira.IssuePath("QA-1")+"/comment" {
						t.Errorf("unexpected path %s", r.URL)
					}
					var in struct {
						ParentID string
						Body     jira.Node
					}
					if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
						t.Error(err)
					}
					posted = append(posted, in)
					if len(posted) == 1 && test.nativeStatus != http.StatusCreated {
						w.WriteHeader(test.nativeStatus)
						fmt.Fprint(w, `{"errorMessages":["Native reply rejected"]}`)
					} else {
						w.WriteHeader(http.StatusCreated)
						fmt.Fprint(w, `{"id":"33"}`)
					}
				default:
					t.Errorf("unexpected %s %s", r.Method, r.URL)
				}
			}))
			defer upstream.Close()
			app := commentTestRouter(upstream.URL)
			media := `{"type":"doc","version":1,"content":[{"type":"paragraph","content":[{"type":"mediaInline","attrs":{"id":"28bde628-3e8b-43f3-b3f9-3a18678d47d3","type":"file","collection":"","alt":"image.png"}}]}]}`
			req := httptest.NewRequest(http.MethodPost, "/issues/QA-1/comments",
				strings.NewReader(fmt.Sprintf(`{"replyTo":%q,"body":%s}`, test.target, media)))
			res := httptest.NewRecorder()
			app.ServeHTTP(res, req)
			requests.Lock()
			defer requests.Unlock()
			if res.Code != test.status || len(posted) != test.posts {
				t.Fatalf("status %d, posts %d, response %s", res.Code, len(posted), res.Body)
			}
			wantGets := test.target
			if test.root != test.target {
				wantGets += "," + test.root
			}
			if strings.Join(requested, ",") != wantGets || posted[0].ParentID != test.root {
				t.Fatalf("parent requests %v, native parent %q", requested, posted[0].ParentID)
			}
			var expected jira.Node
			if err := json.Unmarshal([]byte(media), &expected); err != nil {
				t.Fatal(err)
			}
			native, _ := json.Marshal(posted[0].Body)
			normalized, _ := json.Marshal(expected)
			if !bytes.Equal(native, normalized) {
				t.Fatalf("native post changed ADF: %s", native)
			}
			if test.posts == 2 {
				fallback := posted[1]
				if fallback.ParentID != "" || len(fallback.Body.Content) != 2 || fallback.Body.Content[0].Type != "blockquote" ||
					!strings.Contains(fallback.Body.PlainText(), "Author "+test.target+" wrote") ||
					fallback.Body.Content[1].Content[0].Type != "mediaInline" {
					t.Fatalf("quote fallback changed the reply: %+v", fallback)
				}
			}
		})
	}
}

func TestWriteCommentValidatesADFAndPreservesEditMedia(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			fmt.Fprint(w, `{"author":{"accountId":"author"}}`)
		case http.MethodPut:
			var in struct{ Body jira.Node }
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.Body.Content) != 1 ||
				in.Body.Content[0].Type != "mediaGroup" || len(in.Body.Content[0].Content) != 1 ||
				in.Body.Content[0].Content[0].Attrs["id"] != "file-id" {
				t.Errorf("wrong edit payload: %+v, %v", in, err)
			}
			fmt.Fprint(w, `{"id":"11"}`)
		default:
			t.Errorf("unexpected Jira request %s %s", r.Method, r.URL)
		}
	}))
	defer upstream.Close()
	app := commentTestRouter(upstream.URL)
	for _, input := range []string{
		`{"type":"doc","version":1}`,
		`{"type":"doc","version":1,"content":[{"type":"paragraph","content":[{"type":"text","text":"  "},{"type":"hardBreak"}]}]}`,
		`{"type":"doc","version":1,"content":[{"type":"mediaGroup","content":[{"type":"media","attrs":{"id":""}}]}]}`,
		`{"type":"doc","version":2,"content":[{"type":"paragraph","content":[{"type":"text","text":"Hi"}]}]}`,
	} {
		res := httptest.NewRecorder()
		app.ServeHTTP(res, httptest.NewRequest(http.MethodPost, "/issues/QA-1/comments", strings.NewReader(`{"body":`+input+`}`)))
		if res.Code != http.StatusBadRequest {
			t.Errorf("expected 400 for %s, got %d", input, res.Code)
		}
	}
	res := httptest.NewRecorder()
	app.ServeHTTP(res, httptest.NewRequest(http.MethodPut, "/issues/QA-1/comments/11", strings.NewReader(
		`{"body":{"type":"doc","version":1,"content":[{"type":"mediaGroup","content":[{"type":"media","attrs":{"id":"file-id","type":"file","collection":"","alt":"notes.txt"}}]}]}}`)))
	if res.Code != http.StatusOK {
		t.Fatalf("attachment-only edit: %d %s", res.Code, res.Body)
	}
}

func TestUploadCommentAttachments(t *testing.T) {
	const media1 = "28bde628-3e8b-43f3-b3f9-3a18678d47d3"
	const media2 = "54960e72-d198-4bbf-b3b2-e5753ae658ac"
	for _, count := range []int{1, 2} {
		t.Run(fmt.Sprint(count), func(t *testing.T) {
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case jira.IssuePath("QA-1") + "/attachments":
					if r.Method != http.MethodPost || r.Header.Get("X-Atlassian-Token") != "no-check" {
						t.Errorf("wrong upload request %s %v", r.Method, r.Header)
					}
					err := r.ParseMultipartForm(1 << 20)
					if err != nil {
						t.Error(err)
						w.WriteHeader(http.StatusBadRequest)
						return
					}
					defer r.MultipartForm.RemoveAll()
					parts := r.MultipartForm.File["file"]
					if len(parts) != count {
						t.Errorf("got %d parts, want %d", len(parts), count)
					}
					var files []jira.UploadedAttachment
					for i, part := range parts {
						f, err := part.Open()
						if err != nil {
							t.Error(err)
							return
						}
						content, err := io.ReadAll(f)
						f.Close()
						if err != nil || string(content) != "data" || part.Filename != fmt.Sprintf("file%d.txt", i+1) {
							t.Errorf("wrong upload part: %s, %q, %v", part.Filename, content, err)
						}
						files = append(files, jira.UploadedAttachment{ID: fmt.Sprint(i + 1), Filename: part.Filename, MIMEType: "text/plain", Size: part.Size})
					}
					_ = json.NewEncoder(w).Encode(files)
				case jira.REST + "/attachment/content/1", jira.REST + "/attachment/content/2":
					if r.Method != http.MethodGet || r.URL.Query().Get("redirect") != "true" {
						t.Errorf("wrong redirect lookup: %s %s", r.Method, r.URL)
					}
					media := media1
					if strings.HasSuffix(r.URL.Path, "/2") {
						media = media2
					}
					http.Redirect(w, r, "https://api.media.atlassian.com/file/"+media+"/binary", http.StatusSeeOther)
				default:
					t.Errorf("unexpected Jira request %s", r.URL)
					http.NotFound(w, r)
				}
			}))
			defer upstream.Close()
			app := commentTestRouter(upstream.URL)
			var body bytes.Buffer
			writer := multipart.NewWriter(&body)
			for i := range count {
				part, err := writer.CreateFormFile("file", fmt.Sprintf("file%d.txt", i+1))
				if err != nil {
					t.Fatal(err)
				}
				fmt.Fprint(part, "data")
			}
			if err := writer.Close(); err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest(http.MethodPost, "/issues/QA-1/attachments", &body)
			req.Header.Set("Content-Type", writer.FormDataContentType())
			res := httptest.NewRecorder()
			app.ServeHTTP(res, req)
			if res.Code != http.StatusCreated {
				t.Fatalf("upload failed: %d %s", res.Code, res.Body)
			}
			var uploads []jira.UploadedAttachment
			if count == 1 {
				var upload jira.UploadedAttachment
				if err := json.Unmarshal(res.Body.Bytes(), &upload); err != nil {
					t.Fatal(err)
				}
				uploads = []jira.UploadedAttachment{upload}
			} else if err := json.Unmarshal(res.Body.Bytes(), &uploads); err != nil {
				t.Fatal(err)
			}
			if len(uploads) != count {
				t.Fatalf("uploads: %+v", uploads)
			}
			for i, upload := range uploads {
				if upload.MediaID != []string{media1, media2}[i] || upload.ID != fmt.Sprint(i+1) ||
					upload.Filename != fmt.Sprintf("file%d.txt", i+1) || upload.MIMEType != "text/plain" || upload.Size != 4 {
					t.Errorf("upload metadata: %+v", upload)
				}
			}
		})
	}
}

func TestUploadCommentAttachmentsCleansMultipartOnParseError(t *testing.T) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", "large.txt")
	if err != nil {
		t.Fatal(err)
	}
	// Force the file onto disk by exceeding the handler's multipart memory limit.
	if _, err := part.Write(bytes.Repeat([]byte("a"), 5<<20)); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	// ParseMultipartForm can populate MultipartForm and still return a query parse error.
	req := httptest.NewRequest(http.MethodPost, "/issues/QA-1/attachments?invalid=%ZZ", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	res := httptest.NewRecorder()
	commentTestRouter("https://example.invalid").ServeHTTP(res, req)
	if res.Code != http.StatusBadRequest || req.MultipartForm == nil {
		t.Fatalf("expected a parse error with a populated multipart form, got %d: %s", res.Code, res.Body)
	}
	defer req.MultipartForm.RemoveAll()
	file, err := req.MultipartForm.File["file"][0].Open()
	if err == nil {
		file.Close()
		t.Fatal("multipart temp file still exists after the handler returned")
	}
	if !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("opening the removed temp file: %v", err)
	}
}
