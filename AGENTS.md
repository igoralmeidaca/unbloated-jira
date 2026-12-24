# Un~~bloated~~ Jira

All the issues. None of the bloat.

- `backend/` contains the Go 1.27 and Gin API. The store interface isolates the embedded pure-Go SQLite database. Startup applies migrations and enables WAL mode. The database lives at `data/unbloated-jira.db`.
- Local accounts use bcrypt and signed HttpOnly SameSite=Lax session cookies. Jira connection details are encrypted with AES-256-GCM. Keep the database and application secret together when backing up the workspace. JSON exports contain field templates and saved filters only.
- Use Jira Cloud REST v3 and Agile APIs. Use `POST /rest/api/3/search/jql`, token pagination, and minimal list projections. Cache metadata per user and keep comments and changelog in separate endpoints.
- `frontend/` contains the React, TypeScript, Vite, Tailwind v4 and shadcn/ui SPA. Follow the shadcn skill. Use semantic tokens, gap utilities, FieldGroup and Field for forms, grouped items, and Skeleton, Empty and Alert for feedback. Use TanStack Query for server state and React Router for navigation.
- Ticket creation, Timeline and Calendar are outside the v1 scope.

## Development

Run `cd backend && go run ./cmd/server` and `cd frontend && npm ci && npm run dev` in separate terminals. Vite proxies `/api` to port 8080. Go creates the database and a durable development secret in the repository's `data/` directory on first run.

## Production

Copy `.env.example` to `.env` if you need to override defaults. Run `docker compose up -d --build` and open port 3000. Nginx serves the SPA and proxies the API. Compose mounts `./data` into the API container. Set `COOKIE_SECURE=true` when serving the application over HTTPS.

## Verification

- `cd backend && go test -v ./...`
- `cd frontend && npm ci && npm run lint && npm run typecheck && npm run build`
- `docker compose config && docker compose build`
