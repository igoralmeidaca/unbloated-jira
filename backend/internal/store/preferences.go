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
	Order  []string `json:"order"`
	Hidden []string `json:"hidden"`
}
type Preferences struct {
	Columns        TableColumns      `json:"columns"`
	PinnedProjects []string          `json:"pinnedProjects"`
	BoardViews     map[string]string `json:"boardViews"`
}
type PreferenceUpdate struct {
	Columns        *TableColumns     `json:"columns"`
	PinnedProjects *[]string         `json:"pinnedProjects"`
	BoardViews     map[string]string `json:"boardViews"`
}

const readPreferences = "SELECT preferences FROM user_preferences WHERE user_id=?"

func scanPreferences(row *sql.Row) (Preferences, error) {
	prefs := Preferences{Columns: TableColumns{Order: []string{}, Hidden: []string{}}, PinnedProjects: []string{}, BoardViews: map[string]string{}}
	var raw []byte
	err := row.Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return prefs, nil
	}
	if err != nil {
		return prefs, err
	}
	err = json.Unmarshal(raw, &prefs)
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
			prefs.Columns = *update.Columns
		}
		if update.PinnedProjects != nil {
			prefs.PinnedProjects = *update.PinnedProjects
		}
		for id, view := range update.BoardViews {
			prefs.BoardViews[id] = view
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
	if u.PinnedProjects != nil && (*u.PinnedProjects == nil || !uniqueValues(*u.PinnedProjects, 500, func(v string) bool {
		return v != "" && len(v) <= 255 && strings.TrimSpace(v) == v
	})) {
		return ErrInvalid
	}
	for id, view := range u.BoardViews {
		board, err := strconv.Atoi(id)
		if err != nil || board < 1 || strconv.Itoa(board) != id || (view != "list" && view != "kanban") {
			return ErrInvalid
		}
	}
	return nil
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
