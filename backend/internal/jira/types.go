package jira

import "encoding/json"

type GitLabCredentials struct {
	BaseURL            string   `json:"baseUrl"`
	Token              string   `json:"token"`
	Groups             []string `json:"groups,omitempty"`
	AutoFind           bool     `json:"autoFind,omitempty"`
	InsecureSkipVerify bool     `json:"insecureSkipVerify,omitempty"`
}

type Credentials struct {
	TempoToken string             `json:"tempoToken,omitempty"`
	GitLab     *GitLabCredentials `json:"gitlab,omitempty"`
	SiteURL    string             `json:"siteUrl"`
	Email      string             `json:"email"`
	Token      string             `json:"token"`
	Profile    Profile            `json:"profile,omitempty"`
}
type Profile struct {
	AccountID   string            `json:"accountId"`
	DisplayName string            `json:"displayName"`
	AvatarURLs  map[string]string `json:"avatarUrls,omitempty"`
}

type Issue struct {
	ID     string                     `json:"id"`
	Key    string                     `json:"key"`
	Fields map[string]json.RawMessage `json:"fields"`
	Names  map[string]string          `json:"names,omitempty"`
}
type IssuePage struct {
	Issues        []Issue `json:"issues"`
	NextPageToken string  `json:"nextPageToken,omitempty"`
	IsLast        bool    `json:"isLast"`
}
type SearchInput struct {
	JQL           string   `json:"jql"`
	NextPageToken string   `json:"nextPageToken,omitempty"`
	MaxResults    int      `json:"maxResults"`
	Fields        []string `json:"fields"`
}
type Detail struct {
	MediaIDs              map[string]string `json:"mediaIds,omitempty"`
	Issue                 Issue             `json:"issue"`
	EditMeta              json.RawMessage   `json:"editmeta"`
	Transitions           json.RawMessage   `json:"transitions"`
	Children              []Issue           `json:"children"`
	ChildrenNextPageToken string            `json:"childrenNextPageToken,omitempty"`
}
type Board struct {
	ID       int            `json:"id"`
	Name     string         `json:"name"`
	Type     string         `json:"type"`
	Location *BoardLocation `json:"location,omitempty"`
}
type BoardLocation struct {
	ProjectKey  string `json:"projectKey,omitempty"`
	ProjectName string `json:"projectName,omitempty"`
	DisplayName string `json:"displayName,omitempty"`
}
type Page[T any] struct {
	StartAt int  `json:"startAt"`
	Total   *int `json:"total"`
	IsLast  bool `json:"isLast"`
	Values  []T  `json:"values"`
}
