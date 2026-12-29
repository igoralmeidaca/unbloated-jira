package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
)

type TableColumns struct {
	Order  []string       `json:"order"`
	Hidden []string       `json:"hidden"`
	Widths map[string]int `json:"widths"`
}
type TimeTrackingPreference struct {
	EstimateField string `json:"estimateField"`
	SpentField    string `json:"spentField"`
}
type PinnedDetailCards struct {
	Properties    bool `json:"properties"`
	MergeRequests bool `json:"mergeRequests"`
	TimeTracking  bool `json:"timeTracking"`
}
type PinnedDetailCardsUpdate struct {
	Properties    *bool `json:"properties"`
	MergeRequests *bool `json:"mergeRequests"`
	TimeTracking  *bool `json:"timeTracking"`
}
type CollapsedDetailCards struct {
	Properties    bool `json:"properties"`
	MergeRequests bool `json:"mergeRequests"`
	TimeTracking  bool `json:"timeTracking"`
}
type CollapsedDetailCardsUpdate struct {
	Properties    *bool `json:"properties"`
	MergeRequests *bool `json:"mergeRequests"`
	TimeTracking  *bool `json:"timeTracking"`
}
type Preferences struct {
	Columns              TableColumns           `json:"columns"`
	PinnedBoards         []string               `json:"pinnedBoards"`
	BoardViews           map[string]string      `json:"boardViews"`
	IssueTemplates       map[string]string      `json:"issueTemplates"`
	TimeTracking         TimeTrackingPreference `json:"timeTracking"`
	GroupWorkLogsByDay   bool                   `json:"groupWorkLogsByDay"`
	GroupByStatus        bool                   `json:"groupByStatus"`
	BeamAnimations       bool                   `json:"beamAnimations"`
	CommentEditorRainbow bool                   `json:"commentEditorRainbow"`
	CollapsedDetailCards CollapsedDetailCards   `json:"collapsedDetailCards"`
	PinnedDetailCards    PinnedDetailCards      `json:"pinnedDetailCards"`
}
type PreferenceUpdate struct {
	Columns              *TableColumns               `json:"columns"`
	PinnedBoards         *[]string                   `json:"pinnedBoards"`
	BoardViews           map[string]string           `json:"boardViews"`
	IssueTemplates       map[string]string           `json:"issueTemplates"`
	TimeTracking         *TimeTrackingPreference     `json:"timeTracking"`
	GroupWorkLogsByDay   *bool                       `json:"groupWorkLogsByDay"`
	GroupByStatus        *bool                       `json:"groupByStatus"`
	BeamAnimations       *bool                       `json:"beamAnimations"`
	CommentEditorRainbow *bool                       `json:"commentEditorRainbow"`
	CollapsedDetailCards *CollapsedDetailCardsUpdate `json:"collapsedDetailCards"`
	PinnedDetailCards    *PinnedDetailCardsUpdate    `json:"pinnedDetailCards"`
}

const readPreferences = "SELECT preferences FROM user_preferences WHERE user_id=?"

func scanPreferences(row *sql.Row) (Preferences, error) {
	prefs := Preferences{
		Columns:              TableColumns{Order: []string{}, Hidden: []string{}, Widths: map[string]int{}},
		PinnedBoards:         []string{},
		BoardViews:           map[string]string{},
		IssueTemplates:       map[string]string{},
		TimeTracking:         TimeTrackingPreference{EstimateField: "timeoriginalestimate", SpentField: "timespent"},
		GroupByStatus:        true,
		GroupWorkLogsByDay:   true,
		BeamAnimations:       true,
		CommentEditorRainbow: true,
		PinnedDetailCards:    PinnedDetailCards{Properties: true, MergeRequests: true, TimeTracking: true},
	}
	var raw []byte
	err := row.Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return prefs, nil
	}
	if err != nil {
		return prefs, err
	}
	err = json.Unmarshal(raw, &prefs)
	if prefs.Columns.Widths == nil {
		prefs.Columns.Widths = map[string]int{}
	}
	if prefs.BoardViews == nil {
		prefs.BoardViews = map[string]string{}
	}
	if prefs.IssueTemplates == nil {
		prefs.IssueTemplates = map[string]string{}
	}
	if prefs.TimeTracking.EstimateField == "" {
		prefs.TimeTracking.EstimateField = "timeoriginalestimate"
	}
	if prefs.TimeTracking.SpentField == "" {
		prefs.TimeTracking.SpentField = "timespent"
	}
	return prefs, err
}

func (s *SQLite) Preferences(ctx context.Context, user string) (Preferences, error) {
	return scanPreferences(s.db.QueryRowContext(ctx, readPreferences, user))
}

func (s *SQLite) SavePreferences(ctx context.Context, user string, update PreferenceUpdate) (Preferences, error) {
	var prefs Preferences
	if err := update.validate(); err != nil {
		return prefs, err
	}
	err := s.transaction(ctx, func(tx *sql.Tx) error {
		var err error
		prefs, err = scanPreferences(tx.QueryRowContext(ctx, readPreferences, user))
		if err != nil {
			return err
		}
		if update.Columns != nil {
			prefs.Columns.Order = update.Columns.Order
			prefs.Columns.Hidden = update.Columns.Hidden
			if update.Columns.Widths != nil {
				prefs.Columns.Widths = update.Columns.Widths
			}
		}
		if update.PinnedBoards != nil {
			prefs.PinnedBoards = *update.PinnedBoards
		}
		for id, view := range update.BoardViews {
			prefs.BoardViews[id] = view
		}
		for issueType, target := range update.IssueTemplates {
			if target == "" {
				delete(prefs.IssueTemplates, issueType)
			} else {
				prefs.IssueTemplates[issueType] = target
			}
		}
		if update.TimeTracking != nil {
			prefs.TimeTracking = *update.TimeTracking
		}
		if update.GroupByStatus != nil {
			prefs.GroupByStatus = *update.GroupByStatus
		}
		if update.GroupWorkLogsByDay != nil {
			prefs.GroupWorkLogsByDay = *update.GroupWorkLogsByDay
		}
		if update.BeamAnimations != nil {
			prefs.BeamAnimations = *update.BeamAnimations
		}
		if update.CommentEditorRainbow != nil {
			prefs.CommentEditorRainbow = *update.CommentEditorRainbow
		}
		if update.PinnedDetailCards != nil {
			if update.PinnedDetailCards.Properties != nil {
				prefs.PinnedDetailCards.Properties = *update.PinnedDetailCards.Properties
			}
			if update.PinnedDetailCards.MergeRequests != nil {
				prefs.PinnedDetailCards.MergeRequests = *update.PinnedDetailCards.MergeRequests
			}
			if update.PinnedDetailCards.TimeTracking != nil {
				prefs.PinnedDetailCards.TimeTracking = *update.PinnedDetailCards.TimeTracking
			}
		}
		if update.CollapsedDetailCards != nil {
			if update.CollapsedDetailCards.Properties != nil {
				prefs.CollapsedDetailCards.Properties = *update.CollapsedDetailCards.Properties
			}
			if update.CollapsedDetailCards.MergeRequests != nil {
				prefs.CollapsedDetailCards.MergeRequests = *update.CollapsedDetailCards.MergeRequests
			}
			if update.CollapsedDetailCards.TimeTracking != nil {
				prefs.CollapsedDetailCards.TimeTracking = *update.CollapsedDetailCards.TimeTracking
			}
		}
		raw, err := json.Marshal(prefs)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO user_preferences(user_id,preferences) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET preferences=excluded.preferences", user, string(raw))
		return err
	})
	return prefs, err
}

func (u PreferenceUpdate) validate() error {
	columns := map[string]bool{"issue": true, "type": true, "summary": true, "status": true, "priority": true, "assignee": true, "reporter": true, "project": true, "updated": true}
	if u.Columns != nil && (u.Columns.Order == nil || u.Columns.Hidden == nil ||
		!uniqueValues(u.Columns.Order, len(columns), func(v string) bool { return columns[v] }) ||
		!uniqueValues(u.Columns.Hidden, len(columns)-1, func(v string) bool { return columns[v] })) {
		return ErrInvalid
	}
	if u.Columns != nil {
		for column, width := range u.Columns.Widths {
			if !columns[column] || width < 60 || width > 1200 {
				return ErrInvalid
			}
		}
	}
	if u.PinnedBoards != nil && (*u.PinnedBoards == nil || !uniqueValues(*u.PinnedBoards, 500, validBoardID)) {
		return ErrInvalid
	}
	for id, view := range u.BoardViews {
		if !validBoardID(id) || (view != "list" && view != "kanban") {
			return ErrInvalid
		}
	}
	if len(u.IssueTemplates) > 200 {
		return ErrInvalid
	}
	for issueType, target := range u.IssueTemplates {
		if strings.TrimSpace(issueType) == "" || len(issueType) > 255 || len(target) > 255 {
			return ErrInvalid
		}
	}
	if u.TimeTracking != nil {
		e, s := strings.TrimSpace(u.TimeTracking.EstimateField), strings.TrimSpace(u.TimeTracking.SpentField)
		if e == "" || s == "" || len(e) > 255 || len(s) > 255 {
			return ErrInvalid
		}
	}
	return nil
}

func validBoardID(id string) bool {
	board, err := strconv.Atoi(id)
	return err == nil && board > 0 && strconv.Itoa(board) == id
}

func uniqueValues(values []string, limit int, valid func(string) bool) bool {
	if len(values) > limit {
		return false
	}
	seen := map[string]bool{}
	for _, value := range values {
		if seen[value] || !valid(value) {
			return false
		}
		seen[value] = true
	}
	return true
}
