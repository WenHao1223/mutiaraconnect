# MutiaraConnect API wrapper

Node.js + Express + TypeScript middleware for MutiaraConnect. It keeps Supabase table/view/column
names, RPC calls, Storage buckets and Edge Function paths on the server, while PostgreSQL RLS
remains the authority for authorization.

```text
Browser (React SPA)
   │  Authorization: Bearer <Supabase access token>
   ▼
backend/ API wrapper
   │  verify JWT + Zod validation + DTO mapping
   ▼
Supabase client scoped to the caller's JWT
   ▼
PostgreSQL RLS · RPCs · Storage policies
```

Supabase Auth stays in the browser so the SPA can sign in, register, refresh tokens, verify OTPs
and sign out. Every database, RPC, Storage and Edge Function data call goes through this API.

## Prerequisites

- **Node.js 20+**
- **npm**
- A running Supabase project or local Supabase stack (see [`../database/README.md`](../database/README.md))
- The backend uses only `SUPABASE_ANON_KEY`; **never** put the service-role key here or in the frontend

## Getting started

Run these commands from `backend/`:

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create the local environment file:

   ```bash
   cp .env.example .env
   ```

   Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `.env`.

3. Start the development server:

   ```bash
   npm run dev
   ```

   The API listens on <http://localhost:4000> by default. Check readiness at
   <http://localhost:4000/health>.

4. Start the frontend separately in `frontend/` (see [`../frontend/README.md`](../frontend/README.md)).
   In local development `VITE_API_URL` can stay empty; Vite proxies `/api` to this server.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API with `tsx watch` and auto-reload on changes. |
| `npm run build` | Compile TypeScript from `src/` into `dist/`. |
| `npm start` | Run the compiled API with `node dist/index.js`. |
| `npm run typecheck` | Run `tsc --noEmit` without writing build output. |

## Environment variables

Create `backend/.env` from [`.env.example`](.env.example). `.env` is git-ignored.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | HTTP port the API listens on. |
| `FRONTEND_ORIGIN` | No | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated browser origins allowed by CORS. Requests with no `Origin` header (curl/health checks) are allowed. |
| `SUPABASE_URL` | Yes | — | Supabase project API URL. Local default: `http://127.0.0.1:54351`. |
| `SUPABASE_ANON_KEY` | Yes | — | Supabase anon key. The caller's JWT is forwarded per request; no service-role key is used. |
| `MAX_DOCUMENT_BYTES` | No | `5242880` (5 MB) | Decoded size limit per business supporting document. |
| `MAX_PHOTO_BYTES` | No | `3145728` (3 MB) | Decoded size limit per ticket photo. |

For production, set `FRONTEND_ORIGIN` to the deployed frontend origin(s), for example
`https://app.example.com`, and serve the API behind HTTPS.

## Authentication and authorization

- Protected routes expect `Authorization: Bearer <supabase-access-token>`.
- [`src/middleware/auth.ts`](src/middleware/auth.ts) verifies the token via Supabase Auth
  (`auth.getUser(token)`).
- A valid token creates a per-request Supabase client carrying that token
  ([`src/lib/supabase.ts`](src/lib/supabase.ts)). Tables, views, RPCs and Storage calls execute as
  that user, so RLS, column grants, `SECURITY DEFINER` RPCs and bucket policies still apply.
- Requests without a token use the anon Supabase client, so only public RLS policies succeed.
  Calling a protected route without a valid token returns `401`.
- `userId` always comes from the verified token, never from the request body.
- Role checks (admin/super-admin/business) are enforced by database policies and RPCs, not by
  trusting the browser.

## Request and response conventions

- Request bodies are JSON (except no multipart endpoints are used; files are sent as validated data
  URLs inside JSON).
- Every body/query is validated with **Zod**; invalid requests return `400`.
- Responses use camelCase domain DTOs defined in [`src/domain.ts`](src/domain.ts) and mapped in
  [`src/mappers.ts`](src/mappers.ts). Database column names are not returned.
- Successful deletes and some updates return `204 No Content`.
- Error shape:

  ```json
  { "error": "Human-readable message.", "code": "MACHINE_CODE" }
  ```

- [`src/lib/http.ts`](src/lib/http.ts) logs raw Supabase/PostgREST errors server-side. Only intentional
  database `RAISE EXCEPTION` messages (SQLSTATE `P0001`) are passed through as user-facing messages;
  other database details are replaced with a generic message.
- The browser calls only `/api/...` helper routes from `frontend/src/lib/api.ts`.

## API routes

All routes are prefixed with `/api`. `Auth` means a valid Bearer token is required; `Public` works
with no token (and optionally uses one when present).

### Health

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Readiness probe (`{ "ok": true }`). |

### LRT

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/lrt` | Public | LRT lines and stations (`{ lines, stations }`). |

### Announcements

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/announcements` | Public/Auth | Feed ordered pinned then newest; authenticated users receive their read state. |
| `POST` | `/api/announcements` | Auth (admin) | Publish a manual advisory or one generated notice per closure. |
| `PATCH` | `/api/announcements/:id/pin` | Auth (admin) | Set pinned state (`{ pinned }`). |
| `DELETE` | `/api/announcements/:id` | Auth (admin) | Delete announcement and cascaded links. |
| `POST` | `/api/announcements/reads` | Auth | Mark one announcement read (`{ announcementId }`). |
| `DELETE` | `/api/announcements/reads/:id` | Auth | Remove the caller's read mark. |
| `POST` | `/api/announcements/reads/all` | Auth | Mark supplied `ids` (or the whole feed) read. |
| `POST` | `/api/announcements/sync-closure` | Auth (admin) | Update text of an existing closure-linked advisory only. |

### Closures and access notices

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/closures` | Public/Auth | Returns `{ items, states }` for closures/notices. |
| `POST` | `/api/closures` | Auth (admin) | Create a temporary road closure (optional `scheduleId` pre-check). |
| `POST` | `/api/access-notices` | Auth (admin) | Create a business access notice. |
| `PATCH` | `/api/closures/:id/status` | Auth (admin) | Set status `active` or `ended`. |
| `POST` | `/api/closures/:id/schedule` | Auth (admin) | Move closure and generated advisory to a schedule. |
| `POST` | `/api/closures/:id/notify` | Auth (admin) | Notify nearby active business owners (`{ radiusM? }`). |

### Construction schedules

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/schedules` | Public/Auth | All schedules with linked station/closure/announcement IDs. |
| `POST` | `/api/schedules` | Auth (admin) | Create schedule and validated links. |
| `PATCH` | `/api/schedules/:id` | Auth (admin) | Update fields and replace links while preserving closure ownership invariants. |

### Tickets and feedback

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/tickets` | Auth | RLS-visible tickets with short-lived signed photo URLs. |
| `GET` | `/api/tickets/resolved?limit=20` | Public/Auth | Public recently resolved tickets. |
| `POST` | `/api/tickets/track` | Public/Auth | Progress-only lookup by public tracking ID (`{ id }`). |
| `POST` | `/api/tickets` | Public/Auth | Submit a ticket; signed-in reporters can include up to 5 photo data URLs. |
| `PATCH` | `/api/tickets/:id/status` | Auth (admin) | Add a ticket update/status via RPC; DB updates status and notifications. |
| `GET` | `/api/feedback` | Auth (admin) | Admin feedback list under RLS. |
| `POST` | `/api/feedback` | Public/Auth | Submit general feedback (`{ category, message }`). |

### Business applications, documents and support

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/business/applications` | Auth | Own applications or admin queue under RLS. |
| `POST` | `/api/business/applications` | Auth | Submit account/premise application; uploads documents then calls the DB RPC. |
| `POST` | `/api/business/applications/:id/review` | Auth (admin) | Approve or reject (`{ approve, reason? }`). |
| `GET` | `/api/business/premises` | Auth | Active premises owned by the caller. |
| `DELETE` | `/api/business/premises/:id` | Auth (business) | Soft-remove an owned premise. |
| `POST` | `/api/business/documents` | Auth | Upload 1–5 supporting documents as data URLs. |
| `POST` | `/api/business/documents/signed-urls` | Auth | Create short-lived signed URLs for private documents. |
| `GET` | `/api/business/support-requests` | Auth | Visible support requests under RLS. |
| `POST` | `/api/business/support-requests` | Auth (business) | Submit a support request (`{ premiseId, type, note }`). |
| `PATCH` | `/api/business/support-requests/:id` | Auth (admin) | Answer with `status` (`arranged` or `declined`) and `reply`. |

### Account, notifications and admin

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/me` | Auth | Current profile plus premises for business accounts. |
| `PATCH` | `/api/me` | Auth | Update editable profile fields (`name`, `gender`). |
| `PATCH` | `/api/me/notifications` | Auth | Pause/resume non-security notifications (`{ enabled }`). |
| `POST` | `/api/me/password-changed` | Auth | Record password-change security notice via RPC. |
| `POST` | `/api/me/session-events` | Auth | Record `sign_in` or `sign_out` audit event. |
| `GET` | `/api/notifications` | Auth | Own notifications plus read-state IDs (`{ items, readIds }`). |
| `PATCH` | `/api/notifications/:id/read` | Auth | Mark one notification read/unread (`{ read }`). |
| `POST` | `/api/notifications/read-all` | Auth | Mark supplied `ids` (or all unread own rows) read. |
| `GET` | `/api/premises` | Public/Auth | Public shop list without owner UUIDs. |
| `GET` | `/api/audit` | Auth (admin) | Newest audit log entries (max 500). |
| `GET` | `/api/admin/users` | Auth (admin) | Account directory. |
| `GET` | `/api/admin/business-accounts` | Auth (admin) | Business accounts with active premises. |
| `PATCH` | `/api/admin/users/:identifier/role` | Auth (super admin) | Change role (`{ role }`); `:identifier` is profile UUID or email. |
| `PATCH` | `/api/admin/users/:identifier/active` | Auth (super admin) | Activate/deactivate (`{ active }`). |
| `POST` | `/api/admin/users/invite` | Auth (super admin) | Invite user via `manage-users` Edge Function proxy. |

### Auth helper

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/mydigitalid/exchange` | Public | Proxy `mydigitalid-auth` Edge Function with `{ code, demo? }`; returns a token hash for browser `verifyOtp`. |

## Upload limits and file handling

- Business documents: 1–5 files, PDF/JPEG/PNG, max `MAX_DOCUMENT_BYTES` (default 5 MB) per decoded
  file. Stored under `business-documents/<userId>/<safeName>`.
- Ticket photos: max 5 photos, JPEG/PNG/WebP, max `MAX_PHOTO_BYTES` (default 3 MB) per decoded file.
  Stored under `ticket-photos/<ticketId>/<safeName>`, then registered with `FN_ATTACH_TICKET_PHOTO`.
- Files are sent as base64 data URLs in JSON. [`src/lib/files.ts`](src/lib/files.ts) validates the
  MIME type and decoded byte size; filenames are sanitized before upload.
- Uploads use the caller's JWT-scoped Supabase client, so Storage policies still apply. Orphaned
  files are removed when a follow-up database RPC fails.
- Private downloads always use short-lived signed URLs generated server-side
  ([`src/lib/storage.ts`](src/lib/storage.ts)). Public announcement letter URLs are resolved in
  [`src/mappers.ts`](src/mappers.ts).

## Middleware and protections

- [`src/index.ts`](src/index.ts): disables `x-powered-by`, sets `Cache-Control: no-store` on `/api`,
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, configures CORS, and mounts
  routes.
- [`src/middleware/rateLimit.ts`](src/middleware/rateLimit.ts): in-memory per-IP limit of 300 requests
  per minute on `/api` (single-instance deployment assumption).
- JSON body limit: 40 MB to allow up to five base64-encoded documents; upload size limits are
  rechecked after decoding.
- Unmatched routes return `404 { error, code: "NOT_FOUND" }`; unexpected errors return a generic
  `500` without exposing internals.

## Project structure

```text
backend/
├─ src/
│  ├─ index.ts                 Express app, CORS, rate limit, route mounting, error handler
│  ├─ config.ts                Environment parsing and defaults
│  ├─ domain.ts                CamelCase public DTO types
│  ├─ mappers.ts               Supabase row → DTO mapping, relative time, letter URL resolution
│  ├─ middleware/
│  │  ├─ auth.ts               Optional/required JWT verification and per-request client
│  │  └─ rateLimit.ts          In-memory per-IP rate limiter
│  ├─ lib/
│  │  ├─ supabase.ts           Anon client + per-request JWT-scoped client
│  │  ├─ http.ts               HttpError, Zod parsing, safe Supabase error mapping, error middleware
│  │  ├─ files.ts              Data URL decoding, MIME/size validation, filename sanitization
│  │  ├─ storage.ts            Server-side signed URL helper
│  │  └─ functions.ts          Edge Function invocation helper
│  ├─ routes/
│  │  ├─ lrt.ts
│  │  ├─ announcements.ts
│  │  ├─ closures.ts
│  │  ├─ schedules.ts
│  │  ├─ tickets.ts
│  │  ├─ business.ts
│  │  ├─ account.ts
│  │  ├─ admin.ts
│  │  └─ auth.ts
│  └─ types/
│     └─ express.d.ts          Request auth context typing
├─ .env.example
├─ package.json
└─ tsconfig.json
```

## Checks and local verification

```bash
cd backend
npm run typecheck
npm run build
```

Then start the API and smoke-test:

```bash
curl http://localhost:4000/health
curl http://localhost:4000/api/announcements
curl http://localhost:4000/api/me          # expect 401 without a token
```

## Deployment notes

- Build with `npm run build`; start with `npm start`.
- Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FRONTEND_ORIGIN`, and `PORT`.
- Terminate TLS at the host/proxy (HTTPS in production).
- The rate limiter is in-memory; for multiple API replicas use a shared store or edge/platform rate
  limiting.
- No session state is stored in the API process; sessions live in Supabase Auth and are refreshed by
  the browser Auth client.
- See the root [`README.md`](../README.md) for the full architecture, session management, and web
  security report, and [`../database/README.md`](../database/README.md) for schema/RLS/Edge Function
  details.
