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
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil || version != 2 {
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
	pins := []string{"ENG"}
	first, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{PinnedProjects: &pins, BoardViews: map[string]string{"7": "kanban"}})
	if err != nil || len(first.PinnedProjects) != 1 {
		t.Fatalf("saving migrated preferences: %+v %v", first, err)
	}
	second, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{
		Columns:    &TableColumns{Order: []string{"reporter", "issue"}, Hidden: []string{"status"}},
		BoardViews: map[string]string{"9": "list"},
	})
	if err != nil || second.BoardViews["7"] != "kanban" || second.BoardViews["9"] != "list" ||
		len(second.PinnedProjects) != 1 || second.Columns.Order[0] != "reporter" {
		t.Fatalf("partial update lost preferences: %+v %v", second, err)
	}
	bob, err := db.Preferences(ctx, "bob")
	if err != nil || len(bob.BoardViews) != 0 || len(bob.PinnedProjects) != 0 || len(bob.Columns.Order) != 0 {
		t.Fatalf("preferences leaked across users: %+v %v", bob, err)
	}
	if _, err := db.SavePreferences(ctx, "alice", PreferenceUpdate{BoardViews: map[string]string{"7": "calendar"}}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("accepted invalid board view: %v", err)
	}
}
