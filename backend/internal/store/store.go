package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

var ErrNotFound = sql.ErrNoRows
var ErrInvalid = errors.New("invalid data")
var ErrConflict = errors.New("account already exists")

type User struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	Name        string `json:"name"`
	Password    []byte `json:"-"`
	Credentials []byte `json:"-"`
}
type Layout struct {
	Fields []string `json:"fields"`
}
type Templates struct {
	Version     int               `json:"version"`
	Type        string            `json:"type"`
	Default     *Layout           `json:"default,omitempty"`
	ByIssueType map[string]Layout `json:"byIssueType"`
}
type Criteria struct {
	Projects   []string `json:"projects,omitempty"`
	Statuses   []string `json:"statuses,omitempty"`
	IssueTypes []string `json:"issueTypes,omitempty"`
	Priorities []string `json:"priorities,omitempty"`
	Assignee   string   `json:"assignee,omitempty"`
	Text       string   `json:"text,omitempty"`
}
type Filter struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Mode          string    `json:"mode"`
	JQL           string    `json:"jql"`
	BasicCriteria Criteria  `json:"basicCriteria"`
	Pinned        bool      `json:"pinned"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
}
type Filters struct {
	Version int      `json:"version"`
	Type    string   `json:"type"`
	Filters []Filter `json:"filters"`
}

const (
	TemplatesType = "unbloated-jira-templates"
	FiltersType   = "unbloated-jira-filters"
)

type Store interface {
	Preferences(context.Context, string) (Preferences, error)
	SavePreferences(context.Context, string, PreferenceUpdate) (Preferences, error)
	CreateUser(context.Context, User) error
	User(context.Context, string) (User, error)
	UserByEmail(context.Context, string) (User, error)
	SetPassword(context.Context, string, []byte, []byte) error
	SetCredentials(context.Context, string, []byte) error
	CreateSession(context.Context, string, string, time.Time) error
	Session(context.Context, string) (User, error)
	DeleteSession(context.Context, string) error
	Templates(context.Context, string) (Templates, error)
	SaveTemplate(context.Context, string, string, Layout) error
	DeleteTemplate(context.Context, string, string) error
	ImportTemplates(context.Context, string, Templates, bool) error
	Filters(context.Context, string) (Filters, error)
	SaveFilter(context.Context, string, Filter, bool) (Filter, error)
	DeleteFilter(context.Context, string, string) error
	ImportFilters(context.Context, string, Filters, bool) error
}
