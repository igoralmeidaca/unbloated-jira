# Un~~bloated~~ Jira

All the issues. None of the bloat.

A fast, self-hosted desktop workspace for daily Jira Cloud issue work—with optional GitLab merge request lookups and Tempo work log tracking.

## Features

- **Dashboard** — Quick snapshot of work assigned to you.
- **Issues** — Basic search, raw JQL, saved filters, and customizable table columns.
- **Boards** — Pin Jira Agile boards and switch between list and Kanban views.
- **Issue Detail** — Edit fields, transition statuses, inspect history/changelog, and discuss issues with rich comments (Jira ADF via Tiptap, threaded replies, syntax-highlighted code blocks, and attachments).
- **GitLab Integration (optional)** — Searches configured GitLab groups and subgroups in parallel for merge requests matching an issue's numeric key suffix, loaded on demand by default.
- **Tempo Integration (optional)** — Preview and sync Tempo work logs locally, classify entries with custom colors, and review breakdowns with charts.
- **Personal Workspace & Portability** — Local accounts with per-user saved preferences, reusable field templates, and JSON import/export for field templates and saved filters.

> **v1 Scope:** Designed for desktop daily workflows on existing issues. Ticket creation, Timeline, Calendar, and mobile layouts are intentionally out of scope.

## Tech Stack

- **Backend:** Go 1.27, Gin, embedded pure-Go SQLite (`modernc.org/sqlite`, WAL mode), Jira Cloud REST v3 & Agile APIs, Tempo API v4, GitLab REST API v4.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, TanStack Query, React Router, Tiptap, Recharts.
- **Deployment:** Docker Compose (Go API + Nginx serving the SPA and proxying `/api`).

## Quick Start (Docker Compose)

1. Optionally copy `.env.example` to `.env` to override defaults (set `COOKIE_SECURE=true` when serving over HTTPS):

   ```bash
   cp .env.example .env
   ```

2. Build and start the stack:

   ```bash
   docker compose up -d --build
   ```

3. Open `http://localhost:3000`, create a local workspace account, and connect your Jira Cloud (plus optional GitLab and Tempo) credentials under **Settings → Connections**.

Compose mounts `./data` into the API container for the SQLite database (`data/unbloated-jira.db`) and auto-generated encryption key (`data/.secret` if `APP_SECRET` is unset).

## Local Development

**Prerequisites:** Go 1.27+ and Node.js 24+.

Run the backend and frontend in separate terminals:

```bash
# Terminal 1 — API (http://localhost:8080)
cd backend
go run ./cmd/server
```

```bash
# Terminal 2 — SPA (http://localhost:5173, proxies /api to :8080)
cd frontend
npm ci
npm run dev
```

On first run, the backend automatically creates `data/unbloated-jira.db` (applying migrations and enabling WAL mode) and a durable development secret in `data/.secret`.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | API listen port |
| `DATA_DIR` | `./data` (`/app/data` in Docker) | Directory for SQLite database and generated `.secret` |
| `APP_SECRET` | *(auto-generated)* | Optional 64-character hex key (32+ bytes) used for session signing and credential encryption |
| `CORS_ORIGINS` | *(empty)* | Comma- or space-separated allowed origins (e.g. `http://localhost:5173`) |
| `WEB_PORT` | `3000` | Host port exposed by the Nginx container in Docker Compose |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS |
| `LOGIN_MAX_ATTEMPTS` | `5` | Failed login attempts per email before temporary lockout |
| `LOGIN_LOCKOUT_MINUTES` | `5` | Lockout duration in minutes after reaching `LOGIN_MAX_ATTEMPTS` |

## Security & Backups

- Local accounts use bcrypt password hashing, signed `HttpOnly` `SameSite=Lax` session cookies, and per-email login rate limiting.
- Jira Cloud, Tempo, and GitLab credentials are stored encrypted at rest using AES-256-GCM.
- Keep `data/unbloated-jira.db` together with your `APP_SECRET` (or `data/.secret`) when backing up—stored credentials cannot be decrypted without the key.
- JSON exports from Settings contain field templates and saved filters only (never credentials).

## Verification

```bash
# Backend tests
cd backend && go test -v ./...

# Frontend lint, typecheck, and build
cd frontend && npm ci && npm run lint && npm run typecheck && npm run build

# Docker Compose validation
docker compose config && docker compose build
```
