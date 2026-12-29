package store

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func testStore(t *testing.T) (*SQLite, context.Context) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "jira.db")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	ctx := context.Background()
	for _, id := range []string{"alice", "bob"} {
		if err = db.CreateUser(ctx, User{ID: id, Name: id, Email: id + "@example.test", Password: []byte("password-hash-marker")}); err != nil {
			t.Fatal(err)
		}
	}
	return db, ctx
}

func TestMigrationSessionsAndCredentials(t *testing.T) {
	s, ctx := testStore(t)
	var wal string
	var version int
	if err := s.db.QueryRow("PRAGMA journal_mode").Scan(&wal); err != nil || wal != "wal" {
		t.Fatalf("WAL=%q err=%v", wal, err)
	}
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil || version != 4 {
		t.Fatalf("migration=%d err=%v", version, err)
	}
	if err := s.CreateUser(ctx, User{ID: "duplicate", Email: "ALICE@example.test", Name: "Duplicate", Password: []byte("hash")}); !errors.Is(err, ErrConflict) {
		t.Fatalf("duplicate email: %v", err)
	}
	if err := s.SetCredentials(ctx, "alice", []byte("encrypted-credential-marker")); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateSession(ctx, "active", "alice", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateSession(ctx, "expired", "alice", time.Now().Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	user, err := s.Session(ctx, "active")
	if err != nil || user.ID != "alice" || string(user.Credentials) != "encrypted-credential-marker" {
		t.Fatalf("session: %+v %v", user, err)
	}
	if _, err = s.Session(ctx, "expired"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expired session: %v", err)
	}
	if err = s.SetPassword(ctx, user.ID, user.Password, []byte("new-hash")); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Session(ctx, "active"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("old session survived password change: %v", err)
	}
}

func TestExportsImportsAndIsolation(t *testing.T) {
	s, ctx := testStore(t)
	if err := s.SetCredentials(ctx, "alice", []byte("encrypted-credential-marker")); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveTemplate(ctx, "alice", "", Layout{Fields: []string{"status", "priority"}}); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveTemplate(ctx, "alice", "Bug", Layout{Fields: []string{"customfield_1", "status"}}); err != nil {
		t.Fatal(err)
	}
	f, err := s.SaveFilter(ctx, "alice", Filter{Name: "My bugs", Mode: "basic", JQL: "assignee = currentUser()", BasicCriteria: Criteria{Assignee: "currentUser()"}}, true)
	if err != nil {
		t.Fatal(err)
	}
	f.Pinned = true
	if f, err = s.SaveFilter(ctx, "alice", f, false); err != nil || !f.Pinned {
		t.Fatalf("pin: %+v %v", f, err)
	}
	if err = s.DeleteFilter(ctx, "bob", f.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("other user delete: %v", err)
	}
	templates, err := s.Templates(ctx, "alice")
	if err != nil {
		t.Fatal(err)
	}
	filters, err := s.Filters(ctx, "alice")
	if err != nil {
		t.Fatal(err)
	}
	if len(filters.Filters) != 1 || templates.Default == nil || len(templates.ByIssueType) != 1 {
		t.Fatalf("unexpected exports: %+v %+v", templates, filters)
	}
	for _, value := range []any{templates, filters} {
		blob, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		for _, secret := range []string{"alice@example.test", "password-hash-marker", "encrypted-credential-marker", "sessions", "credentials", "token"} {
			if bytes.Contains(blob, []byte(secret)) {
				t.Errorf("workspace export includes %s", secret)
			}
		}
	}
	if err = s.ImportTemplates(ctx, "bob", templates, false); err != nil {
		t.Fatal(err)
	}
	if err = s.ImportFilters(ctx, "bob", filters, false); err != nil {
		t.Fatal(err)
	}
	if err = s.ImportFilters(ctx, "bob", filters, false); err != nil {
		t.Fatal(err)
	}
	bob, err := s.Filters(ctx, "bob")
	if err != nil || len(bob.Filters) != 1 || bob.Filters[0].ID != f.ID {
		t.Fatalf("non-idempotent merge: %+v, %v", bob, err)
	}
	invalid := templates
	invalid.Default = &Layout{Fields: []string{"summary", "summary"}}
	if err = s.ImportTemplates(ctx, "bob", invalid, true); !errors.Is(err, ErrInvalid) {
		t.Fatalf("invalid template import: %v", err)
	}
	after, err := s.Templates(ctx, "bob")
	if err != nil || after.Default == nil || len(after.Default.Fields) != 2 || after.ByIssueType["Bug"].Fields[0] != "customfield_1" {
		t.Fatalf("failed replace was not atomic: %+v %v", after, err)
	}
	if err = s.ImportFilters(ctx, "bob", Filters{Version: 1, Type: FiltersType, Filters: []Filter{}}, true); err != nil {
		t.Fatal(err)
	}
	bob, err = s.Filters(ctx, "bob")
	if err != nil || len(bob.Filters) != 0 {
		t.Fatalf("replace: %+v %v", bob, err)
	}
	if err = s.DeleteTemplate(ctx, "alice", "Bug"); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteFilter(ctx, "alice", f.ID); err != nil {
		t.Fatal(err)
	}
}

func TestConcurrentWrites(t *testing.T) {
	s, ctx := testStore(t)
	var group sync.WaitGroup
	for i := range 24 {
		group.Go(func() {
			issueType := fmt.Sprintf("type-%d", i)
			if err := s.SaveTemplate(ctx, "alice", issueType, Layout{Fields: []string{"status"}}); err != nil {
				t.Error(err)
			}
		})
	}
	group.Wait()
	data, err := s.Templates(ctx, "alice")
	if err != nil || len(data.ByIssueType) != 24 {
		t.Fatalf("got %d entries, %v", len(data.ByIssueType), err)
	}
}

func TestPreferencesMigrateAndRemainUserScoped(t *testing.T) {
	path := filepath.Join(t.TempDir(), "existing.db")
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(migration + "INSERT INTO users (id,email,name,password) VALUES ('alice','alice@example.test','Alice','hash'),('bob','bob@example.test','Bob','hash');"); err != nil {
		old.Close()
		t.Fatal(err)
	}
	if err := old.Close(); err != nil {
		t.Fatal(err)
	}
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	_, err = db.db.Exec("INSERT INTO user_preferences (user_id,preferences) VALUES (?,?)", "alice", `{"columns":{"order":[],"hidden":[]},"pinnedProjects":["ENG"],"boardViews":{}}`)
	if err != nil {
		t.Fatal(err)
	}
	legacy, err := db.Preferences(ctx, "alice")
	if err != nil || len(legacy.PinnedBoards) != 0 || legacy.Columns.Widths == nil || !legacy.GroupWorkLogsByDay {
		t.Fatalf("legacy preferences: %+v %v", legacy, err)
	}
	if !legacy.BeamAnimations || !legacy.CommentEditorRainbow {
		t.Fatalf("legacy appearance effects should default to enabled: %+v", legacy)
	}
	if legacy.CollapsedDetailCards.Properties || legacy.CollapsedDetailCards.MergeRequests || legacy.CollapsedDetailCards.TimeTracking {
		t.Fatalf("legacy detail cards should default to expanded: %+v", legacy.CollapsedDetailCards)
	}
	if !legacy.PinnedDetailCards.Properties || !legacy.PinnedDetailCards.MergeRequests || !legacy.PinnedDetailCards.TimeTracking {
		t.Fatalf("legacy detail cards should default to pinned: %+v", legacy.PinnedDetailCards)
	}
	pins := []string{"7"}
	disabled := false
	first, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{
		PinnedBoards: &pins, BoardViews: map[string]string{"7": "kanban"}, GroupWorkLogsByDay: &disabled, BeamAnimations: &disabled,
	})
	if err != nil || len(first.PinnedBoards) != 1 || first.GroupWorkLogsByDay || !first.GroupByStatus ||
		first.BeamAnimations || !first.CommentEditorRainbow {
		t.Fatalf("saving migrated preferences: %+v %v", first, err)
	}
	second, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{
		Columns:              &TableColumns{Order: []string{"reporter", "issue"}, Hidden: []string{"status"}, Widths: map[string]int{"reporter": 180}},
		BoardViews:           map[string]string{"9": "list"},
		CommentEditorRainbow: &disabled,
	})
	if err != nil || second.BoardViews["7"] != "kanban" || second.BoardViews["9"] != "list" ||
		len(second.PinnedBoards) != 1 || second.Columns.Order[0] != "reporter" || second.Columns.Widths["reporter"] != 180 ||
		second.GroupWorkLogsByDay || second.BeamAnimations || second.CommentEditorRainbow {
		t.Fatalf("partial update lost preferences: %+v %v", second, err)
	}
	bob, err := db.Preferences(ctx, "bob")
	if err != nil || len(bob.BoardViews) != 0 || len(bob.PinnedBoards) != 0 || len(bob.Columns.Order) != 0 ||
		!bob.GroupWorkLogsByDay || !bob.BeamAnimations || !bob.CommentEditorRainbow {
		t.Fatalf("preferences leaked across users: %+v %v", bob, err)
	}
	if _, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{BoardViews: map[string]string{"7": "calendar"}}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("accepted invalid board view: %v", err)
	}
}

func TestCollapsedDetailCardPreferences(t *testing.T) {
	db, ctx := testStore(t)
	collapsed, expanded := true, false
	prefs, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{
		CollapsedDetailCards: &CollapsedDetailCardsUpdate{Properties: &collapsed},
	})
	if err != nil || !prefs.CollapsedDetailCards.Properties || prefs.CollapsedDetailCards.TimeTracking {
		t.Fatalf("collapse Properties independently: %+v %v", prefs, err)
	}
	prefs, err = db.SavePreferences(ctx, "alice", PreferenceUpdate{
		CollapsedDetailCards: &CollapsedDetailCardsUpdate{TimeTracking: &collapsed},
	})
	if err != nil || !prefs.CollapsedDetailCards.Properties || prefs.CollapsedDetailCards.MergeRequests || !prefs.CollapsedDetailCards.TimeTracking {
		t.Fatalf("collapse Time tracking independently: %+v %v", prefs, err)
	}
	prefs, err = db.SavePreferences(ctx, "alice", PreferenceUpdate{
		CollapsedDetailCards: &CollapsedDetailCardsUpdate{MergeRequests: &collapsed},
		PinnedDetailCards:    &PinnedDetailCardsUpdate{MergeRequests: &expanded},
	})
	if err != nil || !prefs.CollapsedDetailCards.MergeRequests || prefs.PinnedDetailCards.MergeRequests || !prefs.PinnedDetailCards.Properties || !prefs.PinnedDetailCards.TimeTracking {
		t.Fatalf("toggle MergeRequests independently: %+v %v", prefs, err)
	}
	_, err = db.SavePreferences(ctx, "alice", PreferenceUpdate{
		CollapsedDetailCards: &CollapsedDetailCardsUpdate{Properties: &expanded, MergeRequests: &expanded},
		PinnedDetailCards:    &PinnedDetailCardsUpdate{MergeRequests: &collapsed},
	})
	if err != nil {
		t.Fatal(err)
	}
	prefs, err = db.Preferences(ctx, "alice")
	if err != nil || prefs.CollapsedDetailCards.Properties || prefs.CollapsedDetailCards.MergeRequests || !prefs.CollapsedDetailCards.TimeTracking ||
		!prefs.PinnedDetailCards.Properties || !prefs.PinnedDetailCards.MergeRequests || !prefs.PinnedDetailCards.TimeTracking {
		t.Fatalf("persist expanded Properties and leave pinning independent: %+v %v", prefs, err)
	}
	other, err := db.Preferences(ctx, "bob")
	if err != nil || other.CollapsedDetailCards.Properties || other.CollapsedDetailCards.TimeTracking {
		t.Fatalf("collapsed state leaked across users: %+v %v", other, err)
	}
}

func TestPreferenceWidthValidation(t *testing.T) {
	db, ctx := testStore(t)
	for _, widths := range []map[string]int{{"unknown": 100}, {"issue": 59}, {"issue": 1201}} {
		if _, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{Columns: &TableColumns{Order: []string{}, Hidden: []string{}, Widths: widths}}); !errors.Is(err, ErrInvalid) {
			t.Fatalf("invalid widths accepted: %+v %v", widths, err)
		}
	}
	prefs, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{Columns: &TableColumns{Order: []string{}, Hidden: []string{}, Widths: map[string]int{"issue": 60, "summary": 1200}}})
	if err != nil || prefs.Columns.Widths["issue"] != 60 || prefs.Columns.Widths["summary"] != 1200 {
		t.Fatalf("valid bounds: %+v %v", prefs, err)
	}
	reset, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{Columns: &TableColumns{Order: []string{}, Hidden: []string{}, Widths: map[string]int{}}})
	if err != nil || len(reset.Columns.Widths) != 0 {
		t.Fatalf("cleared widths: %+v %v", reset, err)
	}
	updated, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{
		IssueTemplates: map[string]string{"Story": "Bug"},
		TimeTracking:   &TimeTrackingPreference{EstimateField: "customfield_10016", SpentField: "timespent"},
	})
	if err != nil || updated.IssueTemplates["Story"] != "Bug" || updated.TimeTracking.EstimateField != "customfield_10016" || updated.TimeTracking.SpentField != "timespent" {
		t.Fatalf("templates/timeTracking: %+v %v", updated, err)
	}
	if _, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{TimeTracking: &TimeTrackingPreference{EstimateField: "", SpentField: "timespent"}}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("accepted empty time tracking field: %v", err)
	}
	if !updated.GroupByStatus || !updated.PinnedDetailCards.Properties || !updated.PinnedDetailCards.TimeTracking {
		t.Fatalf("expected default groupByStatus and pinnedDetailCards true: %+v", updated)
	}
	disabled := false
	toggled, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{
		GroupByStatus:     &disabled,
		PinnedDetailCards: &PinnedDetailCardsUpdate{Properties: &disabled},
	})
	if err != nil || toggled.GroupByStatus || toggled.PinnedDetailCards.Properties || !toggled.PinnedDetailCards.TimeTracking {
		t.Fatalf("partial toggle of groupByStatus/pinnedDetailCards failed: %+v %v", toggled, err)
	}
}
