package handlers

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"slices"
	"time"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/auth"
	"unbloated-jira/internal/cache"
	"unbloated-jira/internal/config"
	"unbloated-jira/internal/crypto"
	"unbloated-jira/internal/jira"
	"unbloated-jira/internal/store"
	"unbloated-jira/internal/trace"
)

type server struct {
	store   store.Store
	auth    auth.Service
	limiter *auth.LoginLimiter
	keys    *crypto.Keys
	cache   *cache.Cache
	avatars *avatarCache
}

func Router(db store.Store, keys *crypto.Keys, cfg config.Config) *gin.Engine {
	s := server{
		store:   db,
		auth:    auth.Service{Store: db, Keys: keys, Secure: cfg.SecureCookie},
		limiter: auth.NewLoginLimiter(cfg.LoginMaxAttempts, cfg.LoginLockout),
		keys:    keys,
		cache:   cache.New(7 * time.Minute),
		avatars: newAvatarCache(),
	}
	r := gin.New()
	_ = r.SetTrustedProxies(nil)
	r.Use(gin.Recovery(), originGuard(cfg.Origins))
	api := r.Group("/api")
	api.Use(func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		c.Header("X-Content-Type-Options", "nosniff")
		c.Next()
	}, traceMiddleware())
	api.GET("/health", func(c *gin.Context) { c.JSON(200, gin.H{"status": "ok"}) })
	api.POST("/auth/register", s.register)
	api.POST("/auth/login", s.login)
	local := api.Group("", s.requireAuth)
	local.POST("/auth/logout", s.logout)
	local.GET("/auth/me", s.me)
	local.GET("/preferences", s.preferences)
	local.PUT("/preferences", s.savePreferences)
	local.PUT("/auth/password", s.password)
	local.GET("/settings/jira", s.connection)
	local.PUT("/settings/jira", s.saveConnection)
	local.POST("/settings/jira/test", s.testConnection)
	local.DELETE("/settings/jira", s.disconnect)
	local.POST("/settings/cache/refresh", s.refresh)
	local.GET("/templates", s.templates)
	local.GET("/templates/export", s.exportTemplates)
	local.PUT("/templates", s.saveTemplate)
	local.DELETE("/templates/:issueType", s.deleteTemplate)
	local.POST("/templates/import", s.importTemplates)
	local.GET("/filters", s.filters)
	local.GET("/filters/export", s.exportFilters)
	local.POST("/filters", s.saveFilter)
	local.PUT("/filters/:id", s.saveFilter)
	local.DELETE("/filters/:id", s.deleteFilter)
	local.POST("/filters/import", s.importFilters)
	local.POST("/settings/tempo/test", s.testTempo)
	local.PUT("/settings/tempo", s.saveTempo)
	local.DELETE("/settings/tempo", s.removeTempo)
	local.GET("/settings/gitlab", s.gitlabSettings)
	local.PUT("/settings/gitlab", s.saveGitLabSettings)
	local.POST("/settings/gitlab/test", s.testGitLabSettings)
	local.DELETE("/settings/gitlab", s.removeGitLabSettings)
	local.GET("/gitlab/issues/:key/merge-requests", s.gitlabIssueMergeRequests)
	local.GET("/classifications", s.classifications)
	local.POST("/classifications", s.saveClassification)
	local.PUT("/classifications/:id", s.saveClassification)
	local.DELETE("/classifications/:id", s.deleteClassification)
	local.GET("/work-logs/summary", s.workLogSummary)
	local.GET("/work-logs", s.workLogs)
	local.POST("/work-logs/confirm", s.confirmWorkLogs)
	local.PUT("/work-logs/:id", s.updateWorkLogClassification)
	local.DELETE("/work-logs/:id", s.deleteWorkLog)
	local.Group("/tempo", s.requireJira).POST("/preview", s.previewTempo)
	cloud := local.Group("/jira", s.requireJira)
	cloud.GET("/fields", s.fields)
	cloud.GET("/meta", s.metadata)
	cloud.GET("/users", s.users)
	cloud.GET("/avatar", s.avatar)
	cloud.GET("/dashboard", s.dashboard)
	cloud.POST("/search", s.search)
	cloud.GET("/quick-search", s.quickSearch)
	cloud.GET("/issue-link-types", s.issueLinkTypes)
	cloud.GET("/issues/:key", s.detail)
	cloud.PUT("/issues/:key", s.updateIssue)
	cloud.POST("/issues/:key/links", s.createIssueLink)
	cloud.DELETE("/issues/:key/links/:id", s.deleteIssueLink)
	cloud.GET("/issues/:key/children", s.children)
	cloud.GET("/issues/:key/transitions", s.transitions)
	cloud.POST("/issues/:key/transitions", s.transition)
	cloud.GET("/issues/:key/comments", s.comments)
	cloud.POST("/issues/:key/comments", s.writeComment)
	cloud.POST("/issues/:key/attachments", s.uploadAttachments)
	cloud.PUT("/issues/:key/comments/:id", s.writeComment)
	cloud.DELETE("/issues/:key/comments/:id", s.deleteComment)
	cloud.GET("/issues/:key/activity", s.activity)
	cloud.GET("/attachments/:id/content", s.attachment)
	cloud.GET("/boards", s.boards)
	cloud.GET("/boards/:boardId", s.board)
	r.NoRoute(func(c *gin.Context) { problem(c, 404, "Endpoint not found") })
	return r
}

func originGuard(origins []string) gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		parsed, err := url.Parse(origin)
		allowed := origin != "" && (slices.Contains(origins, origin) || (err == nil && parsed.Host == c.Request.Host && (parsed.Scheme == "http" || parsed.Scheme == "https")))
		if origin != "" {
			c.Header("Vary", "Origin")
			if allowed {
				c.Header("Access-Control-Allow-Origin", origin)
				c.Header("Access-Control-Allow-Credentials", "true")
				c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
				c.Header("Access-Control-Allow-Headers", "Content-Type, Range, "+trace.RequestHeader)
				c.Header("Access-Control-Expose-Headers", trace.ResponseHeader+", Retry-After")
			} else if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
				problem(c, 403, "Request origin is not allowed")
				return
			}
		}
		if c.Request.Method == http.MethodOptions && allowed {
			c.AbortWithStatus(204)
			return
		}
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead && !allowed && c.GetHeader("Sec-Fetch-Site") == "cross-site" {
			problem(c, 403, "Request origin is not allowed")
			return
		}
		c.Next()
	}
}

func problem(c *gin.Context, status int, message string) {
	c.AbortWithStatusJSON(status, gin.H{"error": message})
}

func failure(c *gin.Context, err error) {
	var apiErr *jira.APIError
	switch {
	case errors.As(err, &apiErr):
		status := apiErr.Status
		if status == 401 {
			status = 403
		}
		if status < 400 || status >= 500 {
			status = 502
		}
		if apiErr.RetryAfter != "" {
			c.Header("Retry-After", apiErr.RetryAfter)
		}
		problem(c, status, apiErr.Message)
	case errors.Is(err, store.ErrInvalid):
		problem(c, 400, "Invalid request data")
	case errors.Is(err, store.ErrNotFound):
		problem(c, 404, "Resource not found")
	case errors.Is(err, store.ErrConflict):
		problem(c, 409, err.Error())
	default:
		log.Printf("%s: %T", c.FullPath(), err)
		problem(c, 500, "Request could not be completed")
	}
}
func body(c *gin.Context, out any) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(out); err != nil || decoder.Decode(new(any)) != io.EOF {
		problem(c, 400, "Invalid JSON request")
		return false
	}
	return true
}
func (s server) requireAuth(c *gin.Context) {
	u, err := s.auth.Current(c)
	if errors.Is(err, store.ErrNotFound) {
		problem(c, 401, "Sign in to continue")
		return
	}
	if err != nil {
		failure(c, err)
		return
	}
	c.Set("user", u)
	c.Next()
}
func user(c *gin.Context) store.User    { return c.MustGet("user").(store.User) }
func cloud(c *gin.Context) *jira.Client { return c.MustGet("jira").(*jira.Client) }
func (s server) requireJira(c *gin.Context) {
	credentials, err := s.credentials(user(c))
	if err != nil {
		failure(c, err)
		return
	}
	if credentials.Token == "" {
		problem(c, 409, "Connect Jira in Settings to continue")
		return
	}
	c.Set("jira", jira.New(credentials))
	c.Next()
}
func result(c *gin.Context, status int, value any, err error) {
	if err != nil {
		failure(c, err)
		return
	}
	if status == 204 {
		c.Status(status)
		return
	}
	c.JSON(status, value)
}

func traceMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetHeader(trace.RequestHeader) != "1" {
			c.Next()
			return
		}
		ctx, rec := trace.WithRecorder(c.Request.Context())
		c.Request = c.Request.WithContext(ctx)
		tw := &traceResponseWriter{ResponseWriter: c.Writer, rec: rec}
		c.Writer = tw
		c.Next()
		tw.flushTrace()
	}
}

type traceResponseWriter struct {
	gin.ResponseWriter
	rec     *trace.Recorder
	flushed bool
}

func (w *traceResponseWriter) flushTrace() {
	if w.flushed {
		return
	}
	w.flushed = true
	if encoded := w.rec.Encode(); encoded != "" {
		w.ResponseWriter.Header().Set(trace.ResponseHeader, encoded)
	}
}

func (w *traceResponseWriter) WriteHeaderNow() {
	w.flushTrace()
	w.ResponseWriter.WriteHeaderNow()
}

func (w *traceResponseWriter) Write(data []byte) (int, error) {
	w.flushTrace()
	return w.ResponseWriter.Write(data)
}

func (w *traceResponseWriter) WriteString(s string) (int, error) {
	w.flushTrace()
	return w.ResponseWriter.WriteString(s)
}
