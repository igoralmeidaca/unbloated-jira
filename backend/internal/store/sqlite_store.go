package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"modernc.org/sqlite"
)

type SQLite struct{ db *sql.DB }

const migration = `
CREATE TABLE users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
 password BLOB NOT NULL, credentials BLOB
);
CREATE TABLE sessions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX session_owner ON sessions(user_id);
CREATE INDEX session_expiry ON sessions(expires_at);
CREATE TABLE field_templates (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, issue_type TEXT NOT NULL,
 fields TEXT NOT NULL, PRIMARY KEY(user_id, issue_type)
);
CREATE TABLE saved_filters (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL,
 filter TEXT NOT NULL, PRIMARY KEY(user_id,id)
);
PRAGMA user_version=1;
`

const preferencesMigration = `
CREATE TABLE user_preferences (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 preferences TEXT NOT NULL
);
PRAGMA user_version=2;
`

const starterClassifications = `
INSERT INTO work_classifications(id,user_id,name,color,created_at)
SELECT 'development',id,'Development','violet',CURRENT_TIMESTAMP FROM users WHERE id=?
UNION ALL
SELECT 'code-review',id,'Code Review','blue',CURRENT_TIMESTAMP FROM users WHERE id=?;
`

const workLogsMigration = `
CREATE TABLE work_classifications (
 id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, color TEXT NOT NULL CHECK(color IN ('violet','blue','orange','green','amber','red','gray')),
 created_at DATETIME NOT NULL, PRIMARY KEY(user_id,id), UNIQUE(user_id,name COLLATE NOCASE)
);
CREATE TABLE work_logs (
 id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 tempo_worklog_id TEXT, issue_key TEXT NOT NULL, issue_summary TEXT NOT NULL,
 classification_id TEXT NOT NULL, seconds INTEGER NOT NULL CHECK(seconds > 0),
 worked_date TEXT NOT NULL, note TEXT NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
 PRIMARY KEY(user_id,id),
 FOREIGN KEY(user_id,classification_id) REFERENCES work_classifications(user_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX work_logs_tempo ON work_logs(user_id,tempo_worklog_id)
 WHERE tempo_worklog_id IS NOT NULL AND tempo_worklog_id != '';
CREATE INDEX work_logs_date ON work_logs(user_id,worked_date);
CREATE INDEX work_logs_classification ON work_logs(user_id,classification_id);
INSERT INTO work_classifications(id,user_id,name,color,created_at)
SELECT 'development',id,'Development','violet',CURRENT_TIMESTAMP FROM users
UNION ALL
SELECT 'code-review',id,'Code Review','blue',CURRENT_TIMESTAMP FROM users;
PRAGMA user_version=3;
`

const classificationColorsMigration = `
CREATE TABLE work_classifications_v4 (
 id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, color TEXT NOT NULL CHECK(
   color IN ('violet','blue','orange','green','amber','red','gray') OR
   (length(color)=7 AND substr(color,1,1)='#' AND substr(color,2) NOT GLOB '*[^0-9a-f]*')
 ),
 created_at DATETIME NOT NULL, PRIMARY KEY(user_id,id), UNIQUE(user_id,name COLLATE NOCASE)
);
INSERT INTO work_classifications_v4(id,user_id,name,color,created_at)
SELECT id,user_id,name,color,created_at FROM work_classifications;
DROP TABLE work_classifications;
ALTER TABLE work_classifications_v4 RENAME TO work_classifications;
PRAGMA user_version=4;
`

func Open(path string) (*SQLite, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	uri := url.URL{Scheme: "file", Path: absolute, RawQuery: "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	s := &SQLite{db: db}
	ctx := context.Background()
	if err = s.transaction(ctx, func(tx *sql.Tx) error {
		var version int
		if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
			return err
		}
		switch version {
		case 0:
			if _, err := tx.Exec(migration); err != nil {
				return err
			}
			fallthrough
		case 1:
			if _, err := tx.Exec(preferencesMigration); err != nil {
				return err
			}
			fallthrough
		case 2:
			_, err := tx.Exec(workLogsMigration)
			return err
		case 3, 4:
			return nil
		default:
			return errors.New("unsupported database schema version")
		}
	}); err != nil {
		db.Close()
		return nil, err
	}
	if err := s.migrateClassificationColors(ctx); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *SQLite) migrateClassificationColors(ctx context.Context) (err error) {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	var version int
	if err := conn.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version == 4 {
		return nil
	}

	// SQLite changes foreign key enforcement only outside a transaction,
	// and the setting applies to this connection alone.
	if _, err := conn.ExecContext(ctx, "PRAGMA foreign_keys=OFF"); err != nil {
		return err
	}
	defer func() {
		_, restoreErr := conn.ExecContext(ctx, "PRAGMA foreign_keys=ON")
		err = errors.Join(err, restoreErr)
		if err != nil {
			return
		}
		var table, parent string
		var rowID sql.NullInt64
		var key int
		checkErr := conn.QueryRowContext(ctx, "PRAGMA foreign_key_check").Scan(&table, &rowID, &parent, &key)
		switch {
		case errors.Is(checkErr, sql.ErrNoRows):
		case checkErr != nil:
			err = checkErr
		default:
			err = errors.New("foreign key violation after work classification migration in " + table)
		}
	}()

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version == 4 {
		return nil
	}
	if _, err := tx.ExecContext(ctx, classificationColorsMigration); err != nil {
		return err
	}
	// Check before committing too, so a failed integrity check leaves v3 intact.
	var invalid bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)").Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("foreign key violation in work classification migration")
	}
	return tx.Commit()
}

func (s *SQLite) Close() error { return s.db.Close() }

func (s *SQLite) transaction(ctx context.Context, run func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = run(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLite) CreateUser(ctx context.Context, u User) error {
	err := s.transaction(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "INSERT INTO users(id,email,name,password) VALUES(?,?,?,?)", u.ID, u.Email, u.Name, u.Password); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, starterClassifications, u.ID, u.ID)
		return err
	})
	var se *sqlite.Error
	if errors.As(err, &se) && se.Code() == 2067 {
		return ErrConflict
	}
	return err
}

const userColumns = "users.id,users.email,users.name,users.password,users.credentials"

func scanUser(row *sql.Row) (User, error) {
	var u User
	err := row.Scan(&u.ID, &u.Email, &u.Name, &u.Password, &u.Credentials)
	return u, err
}
func (s *SQLite) User(ctx context.Context, id string) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx, "SELECT "+userColumns+" FROM users WHERE id=?", id))
}
func (s *SQLite) UserByEmail(ctx context.Context, email string) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx, "SELECT "+userColumns+" FROM users WHERE email=?", email))
}
func (s *SQLite) SetPassword(ctx context.Context, id string, old, next []byte) error {
	return s.transaction(ctx, func(tx *sql.Tx) error {
		if err := affected(tx.ExecContext(ctx, "UPDATE users SET password=? WHERE id=? AND password=?", next, id, old)); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=?", id)
		return err
	})
}
func (s *SQLite) SetCredentials(ctx context.Context, id string, credentials []byte) error {
	return affected(s.db.ExecContext(ctx, "UPDATE users SET credentials=? WHERE id=?", credentials, id))
}
func (s *SQLite) ReplaceCredentials(ctx context.Context, id string, previous, next []byte) error {
	return affected(s.db.ExecContext(ctx, "UPDATE users SET credentials=? WHERE id=? AND credentials IS ?", next, id, previous))
}
func (s *SQLite) CreateSession(ctx context.Context, id, user string, expires time.Time) error {
	return s.transaction(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE expires_at<=?", time.Now().Unix()); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO sessions VALUES(?,?,?)", id, user, expires.Unix())
		return err
	})
}
func (s *SQLite) Session(ctx context.Context, id string) (User, error) {
	return scanUser(s.db.QueryRowContext(ctx, "SELECT "+userColumns+" FROM sessions JOIN users ON user_id=users.id WHERE sessions.id=? AND expires_at>?", id, time.Now().Unix()))
}
func (s *SQLite) DeleteSession(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE id=?", id)
	return err
}

type executor interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

func affected(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return ErrNotFound
	}
	return err
}
func (s *SQLite) Templates(ctx context.Context, user string) (Templates, error) {
	result := Templates{
		Version:     1,
		Type:        TemplatesType,
		Default:     &Layout{Fields: []string{"status", "assignee", "priority", "issuetype", "labels", "reporter", "project", "components", "fixVersions", "created", "updated"}},
		ByIssueType: make(map[string]Layout),
	}
	rows, err := s.db.QueryContext(ctx, "SELECT issue_type,fields FROM field_templates WHERE user_id=?", user)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var issueType string
		var fields []byte
		if err = rows.Scan(&issueType, &fields); err != nil {
			return result, err
		}
		var layout Layout
		if err = json.Unmarshal(fields, &layout.Fields); err != nil {
			return result, err
		}
		if issueType == "" {
			result.Default = &layout
		} else {
			result.ByIssueType[issueType] = layout
		}
	}
	return result, rows.Err()
}
func setTemplate(ctx context.Context, db executor, user, issueType string, layout Layout) error {
	if len(issueType) > 255 || layout.Fields == nil || len(layout.Fields) > 500 {
		return ErrInvalid
	}
	seen := make(map[string]bool, len(layout.Fields))
	for _, id := range layout.Fields {
		if strings.TrimSpace(id) == "" || len(id) > 255 || seen[id] {
			return ErrInvalid
		}
		seen[id] = true
	}
	data, err := json.Marshal(layout.Fields)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, "INSERT INTO field_templates VALUES(?,?,?) ON CONFLICT(user_id,issue_type) DO UPDATE SET fields=excluded.fields", user, issueType, string(data))
	return err
}
func (s *SQLite) SaveTemplate(ctx context.Context, user, issueType string, layout Layout) error {
	return setTemplate(ctx, s.db, user, issueType, layout)
}
func (s *SQLite) DeleteTemplate(ctx context.Context, user, issueType string) error {
	return affected(s.db.ExecContext(ctx, "DELETE FROM field_templates WHERE user_id=? AND issue_type=?", user, issueType))
}
func (s *SQLite) ImportTemplates(ctx context.Context, user string, data Templates, replace bool) error {
	if data.Version != 1 || data.Type != TemplatesType || len(data.ByIssueType) > 500 {
		return ErrInvalid
	}
	return s.transaction(ctx, func(tx *sql.Tx) error {
		if replace {
			if _, err := tx.ExecContext(ctx, "DELETE FROM field_templates WHERE user_id=?", user); err != nil {
				return err
			}
		}
		if data.Default != nil {
			if err := setTemplate(ctx, tx, user, "", *data.Default); err != nil {
				return err
			}
		}
		for issueType, layout := range data.ByIssueType {
			if issueType == "" {
				return ErrInvalid
			}
			if err := setTemplate(ctx, tx, user, issueType, layout); err != nil {
				return err
			}
		}
		return nil
	})
}
func (s *SQLite) Filters(ctx context.Context, user string) (Filters, error) {
	result := Filters{Version: 1, Type: FiltersType, Filters: []Filter{}}
	rows, err := s.db.QueryContext(ctx, "SELECT filter FROM saved_filters WHERE user_id=? ORDER BY json_extract(filter,'$.pinned') DESC, lower(json_extract(filter,'$.name')),id", user)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		var f Filter
		if err = rows.Scan(&raw); err != nil {
			return result, err
		}
		if err = json.Unmarshal(raw, &f); err != nil {
			return result, err
		}
		result.Filters = append(result.Filters, f)
	}
	return result, rows.Err()
}
func validateFilter(f Filter) error {
	if strings.TrimSpace(f.Name) == "" || len(f.Name) > 255 || (f.Mode != "basic" && f.Mode != "jql") || strings.TrimSpace(f.JQL) == "" || len(f.JQL) > 32000 || len(f.ID) > 100 {
		return ErrInvalid
	}
	return nil
}
func (s *SQLite) SaveFilter(ctx context.Context, user string, f Filter, create bool) (Filter, error) {
	f.Name = strings.TrimSpace(f.Name)
	if err := validateFilter(f); err != nil {
		return f, err
	}
	now := time.Now().UTC()
	f.UpdatedAt = now
	err := s.transaction(ctx, func(tx *sql.Tx) error {
		if create {
			f.ID = "flt_" + uuid.NewString()
			f.CreatedAt = now
		} else {
			var raw []byte
			var previous Filter
			if err := tx.QueryRowContext(ctx, "SELECT filter FROM saved_filters WHERE user_id=? AND id=?", user, f.ID).Scan(&raw); err != nil {
				return err
			}
			if err := json.Unmarshal(raw, &previous); err != nil {
				return err
			}
			f.CreatedAt = previous.CreatedAt
		}
		return setFilter(ctx, tx, user, f)
	})
	return f, err
}
func setFilter(ctx context.Context, db executor, user string, f Filter) error {
	if err := validateFilter(f); err != nil {
		return err
	}
	data, err := json.Marshal(f)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, "INSERT INTO saved_filters VALUES(?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET filter=excluded.filter", user, f.ID, string(data))
	return err
}
func (s *SQLite) DeleteFilter(ctx context.Context, user, id string) error {
	return affected(s.db.ExecContext(ctx, "DELETE FROM saved_filters WHERE user_id=? AND id=?", user, id))
}
func (s *SQLite) ImportFilters(ctx context.Context, user string, data Filters, replace bool) error {
	if data.Version != 1 || data.Type != FiltersType || data.Filters == nil || len(data.Filters) > 500 {
		return ErrInvalid
	}
	return s.transaction(ctx, func(tx *sql.Tx) error {
		if replace {
			if _, err := tx.ExecContext(ctx, "DELETE FROM saved_filters WHERE user_id=?", user); err != nil {
				return err
			}
		}
		seen := make(map[string]bool)
		for _, f := range data.Filters {
			if f.ID == "" {
				f.ID = "flt_" + uuid.NewString()
			}
			if seen[f.ID] {
				return ErrInvalid
			}
			seen[f.ID] = true
			if f.CreatedAt.IsZero() {
				f.CreatedAt = time.Now().UTC()
			}
			if f.UpdatedAt.IsZero() {
				f.UpdatedAt = f.CreatedAt
			}
			if err := setFilter(ctx, tx, user, f); err != nil {
				return err
			}
		}
		return nil
	})
}
