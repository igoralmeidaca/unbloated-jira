package store

import (
	"context"
	"database/sql"
	"errors"
	"math"
	"path/filepath"
	"reflect"
	"sync"
	"testing"
)

func TestWorkLogsMigrationFromV2(t *testing.T) {
	path := filepath.Join(t.TempDir(), "migration.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		migration, preferencesMigration,
		"INSERT INTO users VALUES ('existing','existing@example.test','Existing',X'12',X'3456')",
		"INSERT INTO user_preferences VALUES ('existing','{}')",
	} {
		if _, err := legacy.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for range 2 {
		s, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		defer s.Close()
		var version int
		if err = s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil || version != 3 {
			t.Fatalf("version=%d, error=%v", version, err)
		}
		user, err := s.User(ctx, "existing")
		if err != nil || !reflect.DeepEqual(user.Credentials, []byte{0x34, 0x56}) {
			t.Fatalf("existing user data: %+v, %v", user, err)
		}
		got, err := s.Classifications(ctx, "existing")
		if err != nil || len(got) != 2 || got[0].Name != "Code Review" || got[0].Color != "blue" || got[1].Name != "Development" || got[1].Color != "violet" || got[1].CreatedAt.IsZero() {
			t.Fatalf("starter classifications: %+v, %v", got, err)
		}
		if _, err := s.Preferences(ctx, "existing"); err != nil {
			t.Fatal(err)
		}
	}
}

func workLog(tempoID, issue, date, classification string, seconds int64) WorkLog {
	return WorkLog{
		TempoWorklogID: tempoID, IssueKey: issue, IssueSummary: "Update search % results",
		WorkLogFields: WorkLogFields{ClassificationID: classification, WorkedDate: date, Seconds: seconds},
	}
}

func TestClassificationsAndWorkLogLifecycle(t *testing.T) {
	s, ctx := testStore(t)
	defaults, err := s.Classifications(ctx, "alice")
	if len(defaults) != 2 || err != nil {
		t.Fatalf("new user defaults: %+v, %v", defaults, err)
	}
	created, err := s.SaveClassification(ctx, "alice", Classification{Name: " Planning ", Color: "amber"})
	if err != nil || created.ID == "" || created.Name != "Planning" || created.CreatedAt.IsZero() {
		t.Fatalf("created: %+v, %v", created, err)
	}
	if _, err := s.SaveClassification(ctx, "alice", Classification{Name: "planning", Color: "blue"}); !errors.Is(err, ErrConflict) {
		t.Fatalf("case-insensitive conflict: %v", err)
	}
	if _, err := s.SaveClassification(ctx, "alice", Classification{Name: "Other", Color: "#abcdef"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("unsupported color: %v", err)
	}
	next := created
	next.Name, next.Color = "Design", "green"
	updated, err := s.SaveClassification(ctx, "alice", next)
	if err != nil || updated.Name != next.Name || updated.Color != next.Color || !updated.CreatedAt.Equal(created.CreatedAt) {
		t.Fatalf("update: %+v %v", updated, err)
	}
	if _, err := s.SaveClassification(ctx, "bob", next); !errors.Is(err, ErrNotFound) {
		t.Fatalf("cross-user classification update: %v", err)
	}

	log := workLog("123", "jira-12", "2024-02-29", created.ID, 3600)
	bad := workLog("124", "JIRA-13", "2024-02-29", "missing", 300)
	if counts, err := s.SaveWorkLogs(ctx, "alice", []WorkLog{log, bad}); !errors.Is(err, ErrInvalid) || counts != (SaveWorkLogsResult{}) {
		t.Fatalf("failed transaction: %+v, %v", counts, err)
	}
	if rows, err := s.WorkLogs(ctx, "alice", WorkLogFilter{}); err != nil || len(rows) != 0 {
		t.Fatalf("partial insert: %+v, %v", rows, err)
	}
	if _, err := s.SaveWorkLogs(ctx, "bob", []WorkLog{log}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("foreign classification accepted: %v", err)
	}
	if counts, err := s.SaveWorkLogs(ctx, "alice", []WorkLog{log, log}); err != nil || counts.SavedCount != 1 || counts.SkippedCount != 1 {
		t.Fatalf("duplicate within batch: %+v, %v", counts, err)
	}
	if counts, err := s.SaveWorkLogs(ctx, "bob", []WorkLog{workLog("123", "JIRA-12", "2024-02-29", "development", 3600)}); err != nil || counts.SavedCount != 1 {
		t.Fatalf("Tempo ID should be unique per owner: %+v, %v", counts, err)
	}
	if existing, err := s.ExistingTempoWorklogIDs(ctx, "alice", []string{"123", "124"}); err != nil || !reflect.DeepEqual(existing, map[string]bool{"123": true}) {
		t.Fatalf("existing IDs = %+v, %v", existing, err)
	}
	if err := s.DeleteClassification(ctx, "alice", created.ID); !errors.Is(err, ErrConflict) {
		t.Fatalf("delete referenced classification: %v", err)
	}
	filter := WorkLogFilter{Mode: "month", Period: "2024-02", ClassificationID: created.ID, Text: "SEARCH %"}
	rows, err := s.WorkLogs(ctx, "alice", filter)
	if err != nil || len(rows) != 1 || rows[0].IssueKey != "JIRA-12" || rows[0].CreatedAt.IsZero() {
		t.Fatalf("filtered work logs: %+v, %v", rows, err)
	}
	filter.Text = "_"
	if rows, err := s.WorkLogs(ctx, "alice", filter); err != nil || len(rows) != 0 {
		t.Fatalf("search should treat punctuation literally: %+v, %v", rows, err)
	}
	id := rows[0].ID
	change := WorkLogFields{ClassificationID: "development", WorkedDate: "2024-03-01", Seconds: 90, Note: "Edited"}
	if err := s.UpdateWorkLog(ctx, "bob", id, change); !errors.Is(err, ErrNotFound) {
		t.Fatalf("cross-user worklog update: %v", err)
	}
	if err := s.UpdateWorkLog(ctx, "alice", id, change); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteClassification(ctx, "alice", created.ID); err != nil {
		t.Fatal(err)
	}
	rows, err = s.WorkLogs(ctx, "alice", WorkLogFilter{Mode: "year", Period: "2024", Text: "jira-12"})
	if err != nil || len(rows) != 1 || rows[0].WorkLogFields != change || rows[0].TempoWorklogID != "123" ||
		rows[0].UpdatedAt.Before(rows[0].CreatedAt) {
		t.Fatalf("edited work log: %+v, %v", rows, err)
	}
	if err := s.DeleteWorkLog(ctx, "bob", id); !errors.Is(err, ErrNotFound) {
		t.Fatalf("cross-user worklog delete: %v", err)
	}
	if err := s.DeleteWorkLog(ctx, "alice", id); err != nil {
		t.Fatal(err)
	}
	if existing, err := s.ExistingTempoWorklogIDs(ctx, "alice", []string{"123"}); err != nil || len(existing) != 0 {
		t.Fatalf("deleted log still deduped: %+v, %v", existing, err)
	}
}

func TestConcurrentWorkLogConfirm(t *testing.T) {
	s, ctx := testStore(t)
	log := workLog("10", "APP-1", "2026-12-01", "development", 600)
	var wg sync.WaitGroup
	results := make(chan SaveWorkLogsResult, 8)
	for range cap(results) {
		wg.Go(func() {
			counts, err := s.SaveWorkLogs(ctx, "alice", []WorkLog{log})
			if err != nil {
				t.Error(err)
			}
			results <- counts
		})
	}
	wg.Wait()
	close(results)
	var total SaveWorkLogsResult
	for result := range results {
		total.SavedCount += result.SavedCount
		total.SkippedCount += result.SkippedCount
	}
	if total.SavedCount != 1 || total.SkippedCount != 7 {
		t.Fatalf("concurrent saves: %+v", total)
	}
}

func TestWorkLogSummaryDistinctTicketsAndBuckets(t *testing.T) {
	s, ctx := testStore(t)
	logs := []WorkLog{
		workLog("1", "APP-1", "2024-02-01", "development", 3600),
		workLog("2", "APP-1", "2024-02-01", "development", 1800),
		workLog("3", "APP-1", "2024-02-02", "development", 1800),
		workLog("4", "APP-1", "2024-02-02", "code-review", 600),
		workLog("", "APP-2", "2024-02-29", "code-review", 1200),
		workLog("", "APP-2", "2024-02-29", "code-review", 600),
		workLog("5", "APP-2", "2024-03-01", "development", 300),
		workLog("6", "APP-3", "2024-12-31", "code-review", 300),
		workLog("7", "APP-4", "2025-01-01", "code-review", 900),
	}
	if counts, err := s.SaveWorkLogs(ctx, "alice", logs); err != nil || counts.SavedCount != len(logs) {
		t.Fatalf("%+v, %v", counts, err)
	}
	if _, err := s.SaveWorkLogs(ctx, "bob", []WorkLog{workLog("1", "BOB-1", "2024-02-01", "development", 42)}); err != nil {
		t.Fatal(err)
	}
	month, err := s.WorkLogSummary(ctx, "alice", "month", "2024-02")
	if err != nil || month.DistinctTicketCount != 2 || month.EntryCount != 6 || month.TotalSeconds != 9600 || len(month.ByClassification) != 2 || len(month.Buckets) != 29 {
		t.Fatalf("month: %+v, %v", month, err)
	}
	dev, review := month.ByClassification[0], month.ByClassification[1]
	if dev.ID != "development" || dev.Seconds != 7200 || dev.EntryCount != 3 || dev.DistinctTicketCount != 1 || math.Abs(dev.Percentage-75) > 0.0001 ||
		review.ID != "code-review" || review.DistinctTicketCount != 2 || math.Abs(review.Percentage-25) > 0.0001 {
		t.Fatalf("per classification: %+v %+v", dev, review)
	}
	if month.Buckets[0].Bucket != "01" || month.Buckets[0].ByClassification["development"] != 1 ||
		month.Buckets[1].ByClassification["development"] != 1 || month.Buckets[1].ByClassification["code-review"] != 1 ||
		month.Buckets[2].ByClassification["development"] != 0 || month.Buckets[28].Bucket != "29" || month.Buckets[28].ByClassification["code-review"] != 1 {
		t.Fatalf("day buckets: %+v", month.Buckets)
	}
	year, err := s.WorkLogSummary(ctx, "alice", "year", "2024")
	if err != nil || year.DistinctTicketCount != 3 || year.EntryCount != 8 || year.TotalSeconds != 10_200 || len(year.Buckets) != 12 {
		t.Fatalf("year: %+v, %v", year, err)
	}
	if year.Buckets[1].Bucket != "02" || year.Buckets[1].ByClassification["development"] != 1 ||
		year.Buckets[2].ByClassification["development"] != 1 || year.Buckets[11].ByClassification["code-review"] != 1 {
		t.Fatalf("month buckets: %+v", year.Buckets)
	}
	empty, err := s.WorkLogSummary(ctx, "alice", "month", "2026-02")
	if err != nil || empty.EntryCount != 0 || empty.ByClassification == nil || len(empty.Buckets) != 28 {
		t.Fatalf("empty summary: %+v, %v", empty, err)
	}
	for _, period := range []string{"2024-2", "2024-13", "2024", "0000-01"} {
		if _, err := s.WorkLogSummary(ctx, "alice", "month", period); !errors.Is(err, ErrInvalid) {
			t.Errorf("period %q accepted: %v", period, err)
		}
	}
}
