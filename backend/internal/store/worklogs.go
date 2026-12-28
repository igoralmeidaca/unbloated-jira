package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"modernc.org/sqlite"
)

type Classification struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Color     string    `json:"color"`
	CreatedAt time.Time `json:"createdAt"`
}

type WorkLogFields struct {
	ClassificationID string `json:"classificationId"`
	Seconds          int64  `json:"seconds"`
	WorkedDate       string `json:"workedDate"`
	Note             string `json:"note"`
}

type WorkLog struct {
	WorkLogFields
	ID             string    `json:"id"`
	TempoWorklogID string    `json:"tempoWorklogId,omitempty"`
	IssueKey       string    `json:"issueKey"`
	IssueSummary   string    `json:"issueSummary"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type WorkLogFilter struct {
	Mode, Period, ClassificationID, Text string
}

type SaveWorkLogsResult struct {
	SavedCount   int `json:"savedCount"`
	SkippedCount int `json:"skippedCount"`
}

type ClassificationSummary struct {
	Classification
	Seconds             int64   `json:"seconds"`
	Percentage          float64 `json:"percentage"`
	EntryCount          int     `json:"entryCount"`
	DistinctTicketCount int     `json:"distinctTicketCount"`
}

type WorkLogBucket struct {
	Bucket           string         `json:"bucket"`
	ByClassification map[string]int `json:"byClassification"`
}

type WorkLogSummary struct {
	TotalSeconds        int64                   `json:"totalSeconds"`
	EntryCount          int                     `json:"entryCount"`
	DistinctTicketCount int                     `json:"distinctTicketCount"`
	ByClassification    []ClassificationSummary `json:"byClassification"`
	Buckets             []WorkLogBucket         `json:"buckets"`
}

func (s *SQLite) Classifications(ctx context.Context, userID string) ([]Classification, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id,name,color,created_at FROM work_classifications WHERE user_id=? ORDER BY name COLLATE NOCASE,id", userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Classification{}
	for rows.Next() {
		var item Classification
		if err := rows.Scan(&item.ID, &item.Name, &item.Color, &item.CreatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func sqliteConstraint(err error, codes ...int) bool {
	var constraint *sqlite.Error
	if errors.As(err, &constraint) {
		for _, code := range codes {
			if constraint.Code() == code {
				return true
			}
		}
	}
	return false
}

var rgbWorkColor = regexp.MustCompile(`^#[0-9a-f]{6}$`)

func (s *SQLite) SaveClassification(ctx context.Context, userID string, item Classification) (Classification, error) {
	item.Name = strings.TrimSpace(item.Name)
	item.Color = strings.ToLower(strings.TrimSpace(item.Color))
	if item.Name == "" || len(item.Name) > 150 {
		return item, ErrInvalid
	}
	switch item.Color {
	case "violet", "blue", "orange", "green", "amber", "red", "gray":
	default:
		if !rgbWorkColor.MatchString(item.Color) {
			return item, ErrInvalid
		}
	}
	var err error
	if item.ID == "" {
		item.ID, item.CreatedAt = uuid.NewString(), time.Now().UTC()
		_, err = s.db.ExecContext(ctx, "INSERT INTO work_classifications(id,user_id,name,color,created_at) VALUES(?,?,?,?,?)", item.ID, userID, item.Name, item.Color, item.CreatedAt)
	} else {
		err = s.db.QueryRowContext(ctx, "UPDATE work_classifications SET name=?,color=? WHERE user_id=? AND id=? RETURNING created_at", item.Name, item.Color, userID, item.ID).Scan(&item.CreatedAt)
	}
	if sqliteConstraint(err, 2067) {
		err = ErrConflict
	}
	return item, err
}

func (s *SQLite) DeleteClassification(ctx context.Context, userID, id string) error {
	err := affected(s.db.ExecContext(ctx, "DELETE FROM work_classifications WHERE user_id=? AND id=?", userID, id))
	if sqliteConstraint(err, 1811, 787) {
		return ErrConflict
	}
	return err
}

func workLogBounds(mode, period string) (time.Time, time.Time, error) {
	var layout string
	var months int
	switch mode {
	case "month":
		layout, months = "2006-01", 1
	case "year":
		layout, months = "2006", 12
	default:
		return time.Time{}, time.Time{}, ErrInvalid
	}
	start, err := time.Parse(layout, period)
	if err != nil || start.Year() < 1 || start.Format(layout) != period {
		return time.Time{}, time.Time{}, ErrInvalid
	}
	return start, start.AddDate(0, months, -1), nil
}

func (s *SQLite) WorkLogs(ctx context.Context, userID string, filter WorkLogFilter) ([]WorkLog, error) {
	query := `SELECT id,coalesce(tempo_worklog_id,''),issue_key,issue_summary,classification_id,seconds,worked_date,note,created_at,updated_at
FROM work_logs WHERE user_id=?`
	args := []any{userID}
	if filter.Mode != "" || filter.Period != "" {
		start, end, err := workLogBounds(filter.Mode, filter.Period)
		if err != nil {
			return nil, err
		}
		query += " AND worked_date BETWEEN ? AND ?"
		args = append(args, start.Format(time.DateOnly), end.Format(time.DateOnly))
	}
	if filter.ClassificationID != "" {
		query += " AND classification_id=?"
		args = append(args, filter.ClassificationID)
	}
	if term := strings.TrimSpace(filter.Text); term != "" {
		query += " AND (instr(lower(issue_key),lower(?))>0 OR instr(lower(issue_summary),lower(?))>0)"
		args = append(args, term, term)
	}
	rows, err := s.db.QueryContext(ctx, query+" ORDER BY worked_date DESC,created_at DESC,id", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []WorkLog{}
	for rows.Next() {
		var item WorkLog
		if err := rows.Scan(&item.ID, &item.TempoWorklogID, &item.IssueKey, &item.IssueSummary, &item.ClassificationID, &item.Seconds, &item.WorkedDate, &item.Note, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func validateWorkLog(fields WorkLogFields) error {
	date, err := time.Parse(time.DateOnly, fields.WorkedDate)
	if err != nil || date.Year() < 1 || date.Format(time.DateOnly) != fields.WorkedDate ||
		fields.Seconds <= 0 || fields.Seconds > 2_147_483_647 || fields.ClassificationID == "" || len(fields.Note) > 65536 {
		return ErrInvalid
	}
	return nil
}

func (s *SQLite) SaveWorkLogs(ctx context.Context, userID string, logs []WorkLog) (SaveWorkLogsResult, error) {
	var counts SaveWorkLogsResult
	err := s.transaction(ctx, func(tx *sql.Tx) error {
		now := time.Now().UTC()
		for _, item := range logs {
			item.IssueKey = strings.ToUpper(strings.TrimSpace(item.IssueKey))
			if err := validateWorkLog(item.WorkLogFields); err != nil || item.IssueKey == "" || len(item.IssueKey) > 255 || len(item.IssueSummary) > 65536 || len(item.TempoWorklogID) > 255 {
				return ErrInvalid
			}
			res, err := tx.ExecContext(ctx, `INSERT INTO work_logs(id,user_id,tempo_worklog_id,issue_key,issue_summary,classification_id,seconds,worked_date,note,created_at,updated_at)
VALUES(?,?,nullif(?,''),?,?,?,?,?,?,?,?)
ON CONFLICT(user_id,tempo_worklog_id) WHERE tempo_worklog_id IS NOT NULL AND tempo_worklog_id != '' DO NOTHING`,
				uuid.NewString(), userID, item.TempoWorklogID, item.IssueKey, item.IssueSummary, item.ClassificationID, item.Seconds, item.WorkedDate, item.Note, now, now)
			if sqliteConstraint(err, 787) {
				return ErrInvalid
			}
			if err != nil {
				return err
			}
			n, err := res.RowsAffected()
			if err != nil {
				return err
			}
			counts.SavedCount += int(n)
			counts.SkippedCount += 1 - int(n)
		}
		return nil
	})
	if err != nil {
		return SaveWorkLogsResult{}, err
	}
	return counts, nil
}

func (s *SQLite) UpdateWorkLogClassification(ctx context.Context, userID, id, classificationID string) error {
	if strings.TrimSpace(classificationID) == "" {
		return ErrInvalid
	}
	err := affected(s.db.ExecContext(ctx, "UPDATE work_logs SET classification_id=?, updated_at=? WHERE user_id=? AND id=?",
		classificationID, time.Now().UTC(), userID, id))
	if sqliteConstraint(err, 787) {
		return ErrInvalid
	}
	return err
}

func (s *SQLite) DeleteWorkLog(ctx context.Context, userID, id string) error {
	return affected(s.db.ExecContext(ctx, "DELETE FROM work_logs WHERE user_id=? AND id=?", userID, id))
}

func (s *SQLite) ExistingTempoWorklogIDs(ctx context.Context, userID string, ids []string) (map[string]bool, error) {
	found := make(map[string]bool)
	if len(ids) == 0 {
		return found, nil
	}
	input, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT tempo_worklog_id FROM work_logs
WHERE user_id=? AND tempo_worklog_id IS NOT NULL AND tempo_worklog_id != ''
AND tempo_worklog_id IN (SELECT value FROM json_each(?))`, userID, string(input))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		found[id] = true
	}
	return found, rows.Err()
}

func (s *SQLite) WorkLogSummary(ctx context.Context, userID, mode, period string) (WorkLogSummary, error) {
	var summary WorkLogSummary
	start, end, err := workLogBounds(mode, period)
	if err != nil {
		return summary, err
	}
	const scope = " FROM work_logs w WHERE w.user_id=? AND w.worked_date BETWEEN ? AND ?"
	args := []any{userID, start.Format(time.DateOnly), end.Format(time.DateOnly)}
	summary.ByClassification = []ClassificationSummary{}
	bucketIndex := map[string]int{}
	layout, dateOffset := "02", 9
	if mode == "year" {
		layout, dateOffset = "01", 6
	}
	for date := start; !date.After(end); {
		label := date.Format(layout)
		bucketIndex[label] = len(summary.Buckets)
		summary.Buckets = append(summary.Buckets, WorkLogBucket{label, map[string]int{}})
		if mode == "year" {
			date = date.AddDate(0, 1, 0)
		} else {
			date = date.AddDate(0, 0, 1)
		}
	}
	err = s.transaction(ctx, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx, "SELECT coalesce(sum(w.seconds),0),count(*),count(DISTINCT w.issue_key)"+scope, args...).Scan(
			&summary.TotalSeconds, &summary.EntryCount, &summary.DistinctTicketCount,
		); err != nil {
			return err
		}
		rows, err := tx.QueryContext(ctx, `SELECT c.id,c.name,c.color,c.created_at,totals.seconds,totals.entries,totals.tickets
FROM (`+"SELECT w.classification_id,sum(w.seconds) seconds,count(*) entries,count(DISTINCT w.issue_key) tickets"+scope+` GROUP BY w.classification_id) totals
JOIN work_classifications c ON c.user_id=? AND c.id=totals.classification_id
ORDER BY totals.seconds DESC,c.id`, append(args, userID)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item ClassificationSummary
			if err := rows.Scan(&item.ID, &item.Name, &item.Color, &item.CreatedAt, &item.Seconds, &item.EntryCount, &item.DistinctTicketCount); err != nil {
				return err
			}
			item.Percentage = 100 * float64(item.Seconds) / float64(summary.TotalSeconds)
			summary.ByClassification = append(summary.ByClassification, item)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		buckets, err := tx.QueryContext(ctx, "SELECT substr(w.worked_date,?,2) bucket,w.classification_id,count(DISTINCT w.issue_key)"+scope+" GROUP BY bucket,w.classification_id", append([]any{dateOffset}, args...)...)
		if err != nil {
			return err
		}
		defer buckets.Close()
		for buckets.Next() {
			var bucket, id string
			var count int
			if err := buckets.Scan(&bucket, &id, &count); err != nil {
				return err
			}
			if idx, ok := bucketIndex[bucket]; ok {
				summary.Buckets[idx].ByClassification[id] = count
			}
		}
		return buckets.Err()
	})
	return summary, err
}
