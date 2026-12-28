package handlers

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"unbloated-jira/internal/gitlab"
	"unbloated-jira/internal/jira"
)

type gitlabSettingsRequest struct {
	BaseURL            string   `json:"baseUrl"`
	Token              string   `json:"token"`
	Groups             []string `json:"groups"`
	AutoFind           bool     `json:"autoFind"`
	InsecureSkipVerify *bool    `json:"insecureSkipVerify"`
}

func gitlabSettingsResponse(cfg *jira.GitLabCredentials) gin.H {
	if cfg == nil || cfg.Token == "" || cfg.BaseURL == "" {
		return gin.H{
			"configured":         false,
			"baseUrl":            "",
			"groups":             []string{},
			"autoFind":           false,
			"insecureSkipVerify": false,
		}
	}
	groups := cfg.Groups
	if groups == nil {
		groups = []string{}
	}
	return gin.H{
		"configured":         true,
		"baseUrl":            cfg.BaseURL,
		"groups":             groups,
		"autoFind":           cfg.AutoFind,
		"insecureSkipVerify": cfg.InsecureSkipVerify,
	}
}

func (s server) gitlabSettings(c *gin.Context) {
	saved, err := s.credentials(user(c))
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(http.StatusOK, gitlabSettingsResponse(saved.GitLab))
}

func (s server) gitlabInput(c *gin.Context) (*jira.GitLabCredentials, bool) {
	var req gitlabSettingsRequest
	if !body(c, &req) {
		return nil, false
	}
	saved, err := s.credentials(user(c))
	if err != nil {
		failure(c, err)
		return nil, false
	}
	rawBaseURL := req.BaseURL
	if strings.TrimSpace(rawBaseURL) == "" && saved.GitLab != nil {
		rawBaseURL = saved.GitLab.BaseURL
	}
	baseURL, err := gitlab.ValidateBaseURL(rawBaseURL)
	if err != nil {
		problem(c, http.StatusBadRequest, err.Error())
		return nil, false
	}
	groups, err := gitlab.NormalizeGroups(req.Groups)
	if err != nil {
		problem(c, http.StatusBadRequest, err.Error())
		return nil, false
	}
	token := strings.TrimSpace(req.Token)
	if token == "" && saved.GitLab != nil && saved.GitLab.BaseURL == baseURL {
		token = saved.GitLab.Token
	}
	if token == "" || len(token) > 8192 || strings.ContainsAny(token, " \t\r\n") {
		problem(c, http.StatusBadRequest, "Enter a valid GitLab API token")
		return nil, false
	}
	insecureSkipVerify := false
	if req.InsecureSkipVerify != nil {
		insecureSkipVerify = *req.InsecureSkipVerify
	} else if saved.GitLab != nil && saved.GitLab.BaseURL == baseURL {
		insecureSkipVerify = saved.GitLab.InsecureSkipVerify
	}
	return &jira.GitLabCredentials{
		BaseURL:            baseURL,
		Token:              token,
		Groups:             groups,
		AutoFind:           req.AutoFind,
		InsecureSkipVerify: insecureSkipVerify,
	}, true
}

func gitlabFailure(c *gin.Context, err error) {
	if gitlab.IsTLSError(err) {
		problem(c, http.StatusBadGateway, `GitLab TLS certificate is untrusted. Enable "Allow untrusted certificates" in GitLab settings if this is an internal server.`)
		return
	}
	var apiErr *gitlab.APIError
	if errors.As(err, &apiErr) {
		switch apiErr.Status {
		case http.StatusUnauthorized, http.StatusForbidden:
			problem(c, http.StatusForbidden, "GitLab rejected the token or denied access")
			return
		case http.StatusTooManyRequests:
			if apiErr.RetryAfter != "" {
				c.Header("Retry-After", apiErr.RetryAfter)
			}
			problem(c, http.StatusTooManyRequests, "GitLab rate limit reached. Try again shortly.")
			return
		default:
			if apiErr.Status >= 300 && apiErr.Status < 400 {
				problem(c, http.StatusBadGateway, apiErr.Message)
				return
			}
			if apiErr.Status >= 400 && apiErr.Status < 500 {
				problem(c, apiErr.Status, apiErr.Message)
				return
			}
		}
	}
	problem(c, http.StatusBadGateway, "Could not reach GitLab")
}

func (s server) saveGitLabSettings(c *gin.Context) {
	input, ok := s.gitlabInput(c)
	if !ok {
		return
	}
	if err := s.updateCredentials(c.Request.Context(), user(c).ID, func(saved jira.Credentials) jira.Credentials {
		saved.GitLab = input
		return saved
	}); err != nil {
		failure(c, err)
		return
	}
	c.JSON(http.StatusOK, gitlabSettingsResponse(input))
}

func (s server) testGitLabSettings(c *gin.Context) {
	input, ok := s.gitlabInput(c)
	if !ok {
		return
	}
	u, err := gitlab.New(input.BaseURL, input.Token, input.InsecureSkipVerify).Test(c.Request.Context(), input.Groups)
	if err != nil {
		gitlabFailure(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": u})
}

func (s server) removeGitLabSettings(c *gin.Context) {
	result(c, http.StatusNoContent, nil, s.updateCredentials(c.Request.Context(), user(c).ID, func(saved jira.Credentials) jira.Credentials {
		saved.GitLab = nil
		return saved
	}))
}

func (s server) gitlabIssueMergeRequests(c *gin.Context) {
	issueKey := strings.ToUpper(strings.TrimSpace(c.Param("key")))
	searchTerm, err := gitlab.ExtractTicketNumber(issueKey)
	if err != nil {
		problem(c, http.StatusBadRequest, err.Error())
		return
	}
	saved, err := s.credentials(user(c))
	if err != nil {
		failure(c, err)
		return
	}
	if saved.GitLab == nil || saved.GitLab.Token == "" || saved.GitLab.BaseURL == "" {
		problem(c, http.StatusConflict, "Connect GitLab in Settings to search merge requests")
		return
	}
	if len(saved.GitLab.Groups) == 0 {
		problem(c, http.StatusConflict, "Configure at least one GitLab group in Settings to search merge requests")
		return
	}
	mrs, groupErrors, err := gitlab.New(saved.GitLab.BaseURL, saved.GitLab.Token, saved.GitLab.InsecureSkipVerify).SearchMergeRequests(
		c.Request.Context(),
		saved.GitLab.Groups,
		searchTerm,
	)
	if err != nil {
		gitlabFailure(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"issueKey":      issueKey,
		"searchTerm":    searchTerm,
		"mergeRequests": mrs,
		"errors":        groupErrors,
	})
}
