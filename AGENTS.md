# Un~~bloated~~ Jira

All the issues. None of the bloat.

- `backend/` contains the Go 1.27 and Gin API. The store interface isolates the embedded pure-Go SQLite database (`modernc.org/sqlite`). Startup applies migrations and enables WAL mode. The database lives at `data/unbloated-jira.db`.
- Local accounts use bcrypt, signed HttpOnly SameSite=Lax session cookies, and an in-memory per-email login rate limiter (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_MINUTES`, returning `429` + `Retry-After`).
- Jira Cloud, Tempo, and GitLab connection details are stored together in a single AES-256-GCM encrypted `users.credentials` blob and updated atomically via `updateCredentials` (`ReplaceCredentials`). Handlers must preserve other integrations' fields when updating or disconnecting one. Keep the database and application secret together when backing up the workspace. JSON exports contain field templates and saved filters only.
- Use Jira Cloud REST v3 and Agile APIs. Use `POST /rest/api/3/search/jql`, token pagination, and minimal list projections. Cache metadata per user and keep comments and changelog in separate endpoints.
- `backend/internal/tempo` integrates with Tempo API v4 to preview and sync work logs into user-scoped SQLite tables (`work_logs`, `work_classifications` supporting preset color keys and `#rrggbb` hex colors).
- `backend/internal/gitlab` integrates with GitLab REST API v4 (`PRIVATE-TOKEN`), searching configured groups in parallel (`include_subgroups=true`, `%2F`-encoded nested paths) by the numeric Jira ticket suffix, sanitizing `web_url` schemes, and supporting opt-in `insecureSkipVerify` via a dedicated cloned `http.Transport` (never mutate `http.DefaultTransport`).
- All outbound HTTP clients (Jira, Tempo, GitLab) disable automatic redirects (`http.ErrUseLastResponse`) and wrap their transport with `trace.Transport(...)` for opt-in request span tracing (`X-Trace: 1` → `X-Trace-Spans`).
- Per-user workspace preferences live as JSON in `user_preferences` (table columns/widths, pinned boards, board views, issue templates, time tracking fields, grouping toggles, and detail card pin/collapse state). New preference fields must keep backwards-compatible defaults when unmarshaling existing rows.
- `frontend/` contains the React, TypeScript, Vite, Tailwind v4 and shadcn/ui SPA. Follow the shadcn skill. Use semantic tokens, gap utilities, `FieldGroup` and `Field` for forms, grouped items, and `Skeleton`, `Empty` and `Alert` for feedback. Use TanStack Query for server state and React Router for navigation.
- Issue detail sidebar cards (`Properties`, `Merge requests`, `Time tracking`) share the tray-card pattern (`rounded-2xl border bg-tray p-1.5`, collapsible header, pin toggle, quick settings `Sheet`, inner `rounded-xl border bg-card`). `Merge requests` is hidden when GitLab is unconfigured and, with `autoFind` disabled by default, starts collapsed per ticket and loads on demand when expanded.
- Settings tabs are `Connections` (`?tab=connections`, aliasing legacy `?tab=jira`), `Field templates`, `Saved filters`, `Developer`, and `Account`. Rich comments use Tiptap converted to/from Jira ADF with threaded replies and attachments; charts use Recharts via shadcn's `Chart` wrapper.
- Ticket creation, Timeline, Calendar, and mobile layout/support are outside the v1 scope (desktop-only UI — do not spend time checking or fixing mobile viewports).

## Development

Run `cd backend && go run ./cmd/server` and `cd frontend && npm ci && npm run dev` in separate terminals. Vite proxies `/api` to port 8080. Go creates the database and a durable development secret in the repository's `data/` directory on first run.

## Production

Copy `.env.example` to `.env` if you need to override defaults (`COOKIE_SECURE=true` over HTTPS, plus optional `LOGIN_MAX_ATTEMPTS` and `LOGIN_LOCKOUT_MINUTES`). Run `docker compose up -d --build` and open port 3000. Nginx serves the SPA and proxies the API. Compose mounts `./data` into the API container.

## Verification

- `cd backend && go test -v ./...`
- `cd frontend && npm ci && npm run lint && npm run typecheck && npm run build`
- `docker compose config && docker compose build`
