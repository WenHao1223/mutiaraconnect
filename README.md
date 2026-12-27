# MutiaraConnect

Community Information and Incident Response Portal for the Penang LRT Mutiara Line.

Residents report incidents, businesses report road access impact, and admins manage tickets,
announcements, road closures, and construction schedules.

## Repository layout

| Path | Purpose |
| --- | --- |
| `frontend/` | React + Vite single-page app. See [`frontend/README.md`](frontend/README.md) for setup, environment variables, browser storage, scripts, and contributor notes. |
| `backend/` | Node.js + Express API wrapper (TypeScript). Owns all table, RPC, Storage and Edge Function data calls; validates input with Zod and returns domain DTOs. See [`backend/README.md`](backend/README.md). |
| `database/` | Supabase backend: SQL schema, RLS policies, seed data, and Edge Functions. See [`database/README.md`](database/README.md). |
| `database/scripts/` | Node helpers for applying snippets and uploading storage files. See [`database/scripts/README.md`](database/scripts/README.md). |
| `docs/` | Design documents, including the ERD. |
| `CONTRIBUTING.md` | Branching, commit, and pull request guidelines. |
| `.github/workflows/` | Automated GitHub Actions CI pipeline for frontend linting, typechecking, building, testing, and backend compilation. |

## Documentation

- [`frontend/README.md`](frontend/README.md) — frontend setup and internals
- [`backend/README.md`](backend/README.md) — API wrapper setup, environment variables, routes, and deployment
- [`database/README.md`](database/README.md) — database schema, policies, and modules
- [`database/scripts/README.md`](database/scripts/README.md) — database and storage helper scripts
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to contribute

## Running locally

1. Start the local Supabase stack (see [`database/README.md`](database/README.md)).
2. Configure and start the API wrapper:

   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run dev
   ```

   Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `backend/.env`. The API listens on
   <http://localhost:4000> by default.

3. Configure and start the frontend:

   ```bash
   cd frontend
   cp .env.example .env
   npm install
   npm run dev
   ```

   Keep `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Supabase Auth. Leave `VITE_API_URL`
   empty in local development to use `/api` through the Vite proxy (`http://localhost:4000`); set it
   to the deployed API base URL (for example `https://api.example.com/api`) in production.

## Deployment

In production, the stack is split across three hosted services that deploy from `main`:

| Layer | Platform | Configuration |
| --- | --- | --- |
| Frontend (`frontend/`) | **Vercel** | Static Vite build with SPA rewrite (`frontend/vercel.json`). Set `VITE_API_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`. |
| Backend API (`backend/`) | **Render** | Node.js Web Service (`npm install --include=dev && npm run build`, start with `npm start`). Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `FRONTEND_ORIGIN`. |
| Database & Edge Functions (`database/`) | **Supabase** | Hosted PostgreSQL, Auth, Storage, and Edge Functions (`mydigitalid-auth`, `manage-users`) deployed via Supabase CLI (`supabase functions deploy`). |

## Continuous Integration (Automated Verification)

Every push and pull request targeting `main` or `dev` triggers the GitHub Actions workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) to enforce code quality and build integrity before merging:

- **Frontend (`frontend/`)**: Installs dependencies (`npm ci`), runs ESLint (`npm run lint`), verifies TypeScript types (`npm run typecheck`), validates the Vite production bundle (`npm run build`), and executes Vitest (`npm run test -- --passWithNoTests`).
- **Backend (`backend/`)**: Installs dependencies (`npm ci`), verifies TypeScript types (`npm run typecheck`), and compiles the Express API (`npm run build`).

---

# Consolidated Report Part A

## Client background

MutiaraConnect is a community information and incident response portal for residents, businesses,
and project administrators affected by construction of the Penang LRT Mutiara Line. Construction
activity can cause road closures, access disruptions, noise, dust, and safety concerns. The portal
gives the public one place to read official updates, report issues, track responses, and find
alternative access to local businesses.

The project is implemented as a React + TypeScript frontend, a Node.js + Express API wrapper in
`backend/`, and Supabase (PostgreSQL, Auth, Storage, and Edge Functions). The browser calls the
API wrapper with domain routes such as `/api/tickets`; the API forwards the caller's Supabase JWT
to PostgreSQL so RLS, column grants, RPCs and Storage policies remain the security boundary.

## Stakeholder requirements

| Stakeholder | Requirement | How the project addresses it |
| --- | --- | --- |
| Residents | See official construction and road-access information | Public pages for stations/alignment, construction updates, announcements, road closures, and local businesses |
| Residents | Report incidents and follow up | Public ticket submission and ticket tracking by public ID; signed-in residents get personal ticket history and notifications |
| Businesses | Understand road impact on their premises | Business map and closure/access notices linked to nearby premises |
| Businesses | Request support and manage premises | Business dashboard, support requests (signage, delivery, parking), and additional premise applications |
| Admins | Publish updates and manage operations | Admin dashboard for announcements, road closures, construction schedules, tickets, business applications, support desk, and audit log |
| Super admins | Manage privileged accounts safely | Role changes, account deactivation/reactivation, and admin/business invitations through protected Edge Functions |
| Guests | Use public information without an account | Guest access to public content, anonymous ticket/feedback submission, and limited ticket tracking |
| Project team | Maintain a secure, auditable system | Node API wrapper with JWT forwarding + Zod validation, Supabase Auth, PostgreSQL RLS, constrained RPCs, Storage policies, and append-only audit logs |

## Workflow overview

### Problem

Residents and businesses lacked a single trustworthy channel to report construction-related issues
and receive status updates. Admins needed a controlled way to publish road closures, announcements,
and schedules while keeping private reports and account data protected.

### User roles (RBAC)

Role codes are stored in `PROFILES.ROLE` and enforced in PostgreSQL RLS as well as frontend route
guards.

| Capability | Guest | Resident `R` | Business `B` | Admin `A` | Super admin `S` |
| --- | --- | --- | --- | --- | --- |
| Read closures, announcements, schedule, stations, shop map | Yes | Yes | Yes | Yes | Yes |
| Submit a ticket / feedback | Yes (anonymous) | Yes | Yes | Yes | Yes |
| Track a ticket by ID (progress only) | Yes | Yes | Yes | Yes | Yes |
| Read tickets, notifications, applications | No | Own | Own | All | All |
| Apply for a business account | No | Yes | No | No | No |
| Register another shop, support desk | No | No | Yes | No | No |
| Publish closures / announcements / schedule | No | No | No | Yes | Yes |
| Update tickets, review applications, answer support | No | No | No | Yes | Yes |
| Read the audit log | No | No | No | Yes | Yes |
| Change roles, deactivate accounts, invite users | No | No | No | No | Yes |

Reference: [`database/README.md`](database/README.md), [`frontend/src/components/auth/RequireRole.tsx`](frontend/src/components/auth/RequireRole.tsx), [`frontend/src/routes.tsx`](frontend/src/routes.tsx).

### Core functional scope

| Module | Core functions | Main frontend pages |
| --- | --- | --- |
| Public information | Home, station/alignment info, construction updates, announcements, FAQs, about | `HomePage`, `ConstructionInfoPage`, `ConstructionUpdatesPage`, `AnnouncementsPage`, `FaqPage`, `AboutPage` |
| Road & access | Map of LRT route, road closures, access notices, local businesses, shop routing | `MapPage`, `BusinessNoticesPage` |
| Support tickets | Submit ticket/feedback, track by public ID, ticket updates and photos | `PublicTicketsPage`, `ProfileTicketsPage` |
| Accounts & auth | Email/password registration and login, MyDigital ID SSO, profile settings, password change | `LoginPage`, `RegisterPage`, `ProfileSettingsPage`, MyDigital ID pages |
| Business | Business application, premises, support requests, business dashboard | `BusinessApplicationPage`, `BusinessDashboardPage` |
| Admin | Manage announcements, closures, schedules, tickets, applications, support, users, audit | `AdminDashboardPage` |
| API wrapper | Domain API routes for all data/storage/Edge Function access, JWT verification, input validation, DTO mapping, safe errors | `backend/src/index.ts` and `backend/src/routes/*` |

## Database schema (ERD)

The entity-relationship diagram is stored at:

- [`docs/design/ERD.png`](docs/design/ERD.png)
- [`docs/design/ERD.drawio`](docs/design/ERD.drawio)

![MutiaraConnect ERD](docs/design/ERD.png)

The schema contains 20 tables across six modules:

| Module | Domain | Main tables |
| --- | --- | --- |
| 1 | Accounts | `PROFILES` |
| 2 | LRT network | `LRT_LINES`, `LRT_STATIONS` |
| 3 | Businesses | `BUSINESS_PREMISES`, `BUSINESS_APPLICATIONS`, `APPLICATION_DOCUMENTS`, `SUPPORT_REQUESTS` |
| 4 | Tickets & feedback | `TICKETS`, `TICKET_UPDATES`, `TICKET_PHOTOS`, `FEEDBACK` |
| 5 | Content | `ROAD_CLOSURES`, `ANNOUNCEMENTS`, `ANNOUNCEMENT_READS`, `CONSTRUCTION_SCHEDULES`, `SCHEDULE_STATIONS`, `SCHEDULE_CLOSURES`, `SCHEDULE_ANNOUNCEMENTS` |
| 6 | System | `NOTIFICATIONS`, `AUDIT_LOGS` |

Schema source: [`database/supabase/snippets/1-create-tables.sql`](database/supabase/snippets/1-create-tables.sql), indexes: [`2-create-indexes.sql`](database/supabase/snippets/2-create-indexes.sql), procedures: [`database/supabase/snippets/3-procedures/`](database/supabase/snippets/3-procedures), RLS: [`database/supabase/snippets/4-rls/`](database/supabase/snippets/4-rls).

## Sitemap

```mermaid
flowchart TD
    Home["/ Home"]
    Construction["/construction → /construction/info"]
    Updates["/construction/updates"]
    Announcements["/announcements"]
    RoadAccess["/road-access"]
    Tickets["/tickets Support"]
    Business["/business Local Businesses"]
    FAQs["/faqs"]
    About["/about"]
    Login["/login"]
    Register["/register"]
    MyDigital["/auth/mydigitalid/callback + /demo"]
    Profile["/profile → /profile/tickets"]
    Settings["/profile/settings"]
    MyTickets["/profile/tickets"]
    Notifications["/profile/notifications"]
    BusinessApp["/profile/business"]
    BusinessDash["/business/dashboard"]
    Admin["/admin"]

    Home --> Construction
    Home --> RoadAccess
    Home --> Tickets
    Home --> Business
    Home --> FAQs
    Home --> About
    Construction --> Updates
    Construction --> Announcements
    Home --> Login
    Login --> Register
    Login --> MyDigital
    Profile --> Settings
    Profile --> MyTickets
    Profile --> Notifications
    Profile --> BusinessApp
    BusinessApp --> BusinessDash
    Login --> Admin
```

Source of truth: [`frontend/src/routes.tsx`](frontend/src/routes.tsx).

| Route | Access | Page |
| --- | --- | --- |
| `/`, `/construction/info`, `/construction/updates`, `/announcements`, `/road-access`, `/tickets`, `/business`, `/faqs`, `/about` | Public | Public information and submission pages |
| `/login`, `/register`, `/auth/mydigitalid/*` | Public | Authentication flow |
| `/profile/*` | Signed-in resident / business where applicable | Profile, tickets, notifications, business application |
| `/business/dashboard` | Business owner (`business_premise`) | Business dashboard |
| `/admin` | Admin / super admin | Admin dashboard |

## UI/UX wireframes

The UI is designed as a responsive single-page application with a persistent navbar, shared card
and form components, and role-specific dashboards.

> Wireframe image files are not yet committed to `docs/design/`. The screen blueprints below
> describe the intended layouts to be exported as wireframes.

| Screen | Key layout / components |
| --- | --- |
| Home | Hero, quick links to construction/road access/support, latest announcements, role-aware sign-in prompt |
| Map / Road & Access | Full-width map, closure markers and status filters, shop markers, route/access panel |
| Support tickets | Ticket form with category/location/description/map pin/photo, public ticket tracking panel |
| Announcements | Filterable announcement cards, read state, letter PDF link |
| Login / Register | Email/password form, MyDigital ID button, validation messages, link to register |
| Profile | Account details, password change, ticket history, notifications, business application entry |
| Business dashboard | Premises summary, support request form, application/premise status |
| Admin dashboard | Summary metrics, tabbed management for content, tickets, applications, support, users and audit log |

---

# System Architecture & Database Implementation

## Full-stack architecture diagram

```mermaid
flowchart LR
    Browser["Browser<br/>React 19 + Vite + TypeScript SPA"]
    Vercel["Vercel static hosting<br/>SPA rewrite → index.html"]
    API["Node.js API wrapper<br/>Express + TypeScript + Zod<br/>JWT verification · validation · DTO mapping"]
    SupaAuth["Supabase Auth<br/>login · refresh · JWT verification"]
    SupaAPI["Supabase API<br/>PostgREST + Storage API"]
    Edge["Supabase Edge Functions<br/>mydigitalid-auth, manage-users"]
    DB[("PostgreSQL<br/>20 tables + RLS + RPCs + views")]
    Storage[("Supabase Storage<br/>ticket-photos, business-documents,<br/>announcement-letters")]
    MyID["MyDigital ID / Keycloak OIDC<br/>(external identity provider)"]
    Maps["Google Maps + OpenRouteService<br/>(browser API calls)"]

    Browser --> Vercel
    Browser -->|"Auth only: sign in/up, refresh,<br/>verifyOtp, sign out"| SupaAuth
    Browser -->|"HTTPS + Authorization: Bearer <JWT><br/>domain routes: /api/tickets, /api/announcements…"| API
    Browser --> Maps
    Browser -.->|"OIDC redirect + auth code"| MyID
    API -->|"verify JWT"| SupaAuth
    API -->|"anon key + forwarded user JWT<br/>RLS enforced per request"| SupaAPI
    API -->|"server-side invoke with user/anon token"| Edge
    Edge -->|"token exchange + userinfo<br/>client secret server-side"| MyID
    SupaAPI --> DB
    Edge --> DB
    SupaAPI --> Storage
    Vercel -.->|"serves built assets"| Browser
```

The Node API wrapper in `backend/` is the **only** component that queries database tables/views,
calls RPCs, accesses Storage buckets or invokes Edge Functions. The React app calls domain
endpoints (`/api/...`) and does not contain table/view/column names, SQL filter parameters, RPC
names, bucket names or Edge Function paths. Supabase Auth remains the identity provider: the SPA
keeps an Auth-only client (`signInWithPassword`, `signUp`, `verifyOtp`, `getSession`, `signOut`)
and sends the access token as `Authorization: Bearer <jwt>` to the API.

For each API request, [`backend/src/middleware/auth.ts`](backend/src/middleware/auth.ts) verifies
the JWT with Supabase Auth and attaches a **per-request Supabase client carrying that token**
([`backend/src/lib/supabase.ts`](backend/src/lib/supabase.ts)). Every table/RPC/Storage call runs
as that user, so PostgreSQL RLS, column grants, `SECURITY DEFINER` RPCs and Storage policies remain
authoritative. Public routes use the anon client. The API uses only `SUPABASE_ANON_KEY`; no
service-role key is present in the browser or the Node API.

### API route groups

| Route group | Purpose | Source |
| --- | --- | --- |
| `GET /health` | API readiness probe | [`backend/src/index.ts`](backend/src/index.ts) |
| `/api/lrt` | Public LRT lines/stations | [`lrt.ts`](backend/src/routes/lrt.ts) |
| `/api/announcements` | Feed, publish, pin, delete, read state, closure sync | [`announcements.ts`](backend/src/routes/announcements.ts) |
| `/api/closures`, `/api/access-notices` | Closures/notices list, create, status, schedule link, nearby notify | [`closures.ts`](backend/src/routes/closures.ts) |
| `/api/schedules` | Construction schedule reads, create, link-safe updates | [`schedules.ts`](backend/src/routes/schedules.ts) |
| `/api/tickets` | Submit/track/list/status updates, resolved board, photo uploads | [`tickets.ts`](backend/src/routes/tickets.ts) |
| `/api/business/*` | Applications, document upload/signed URLs, premises, support desk, review | [`business.ts`](backend/src/routes/business.ts) |
| `/api/me`, `/api/notifications` | Profile/preferences, session events, notifications | [`account.ts`](backend/src/routes/account.ts) |
| `/api/premises`, `/api/audit`, `/api/feedback`, `/api/admin/*` | Public shop map, audit, feedback, user/business admin | [`admin.ts`](backend/src/routes/admin.ts) |
| `/api/auth/mydigitalid/exchange` | Server-side proxy for the MyDigital ID Edge Function | [`auth.ts`](backend/src/routes/auth.ts) |

Request bodies are validated with Zod schemas in each route module, and errors pass through
[`backend/src/lib/http.ts`](backend/src/lib/http.ts) so raw PostgREST/SQL details are logged
server-side and never returned to the browser. Mappers in [`backend/src/mappers.ts`](backend/src/mappers.ts)
convert database rows to camelCase domain DTOs.

## Folder structure

```text
.
├─ frontend/                 React + Vite single-page app
│  ├─ public/                Static assets
│  ├─ src/
│  │  ├─ components/         UI, auth guards, navbar, admin/business/ticket components
│  │  ├─ data/               Seed JSON for demo accounts and data
│  │  ├─ hooks/              Reusable React hooks
│  │  ├─ lib/                API client, Auth-only Supabase client, feature services, maps, settings
│  │  ├─ pages/              Route-level pages
│  │  ├─ types/              Shared TypeScript types
│  │  └─ routes.tsx          Route and path source of truth
│  ├─ .env.example
│  ├─ vercel.json            SPA rewrite configuration
│  └─ vite.config.ts         Dev proxy /api → localhost:4000
├─ backend/                  Node.js + Express API wrapper (TypeScript)
│  ├─ src/
│  │  ├─ index.ts            Express app, CORS allow-list, rate limit, route mounting
│  │  ├─ config.ts           SUPABASE_URL, SUPABASE_ANON_KEY, PORT, FRONTEND_ORIGIN
│  │  ├─ domain.ts           Public camelCase DTO types
│  │  ├─ mappers.ts          Database row → DTO mapping and letter URL resolution
│  │  ├─ middleware/         JWT verification/auth context, in-memory rate limiting
│  │  ├─ lib/                Supabase clients, file validation, signed URLs, Edge Function calls, errors
│  │  └─ routes/             lrt, announcements, closures, schedules, tickets, business, account, admin, auth
│  ├─ .env.example
│  ├─ package.json
│  └─ tsconfig.json
├─ database/
│  ├─ demo-accounts.md
│  ├─ scripts/               SQL runner and storage upload helpers
│  └─ supabase/
│     ├─ config.jsonc        Local Supabase stack configuration
│     ├─ functions/
│     │  ├─ mydigitalid-auth/
│     │  └─ manage-users/
│     └─ snippets/           Schema, procedures, RLS, views, seed, storage
├─ docs/design/              ERD files
└─ README.md
```

## Deployment environment

| Environment | Components | Notes |
| --- | --- | --- |
| Local development | Vite dev server (`http://localhost:5173`) + Node API wrapper (`http://localhost:4000`) + local Supabase (`http://127.0.0.1:54351`) | Config in [`frontend/.env.example`](frontend/.env.example), [`backend/.env.example`](backend/.env.example), [`database/supabase/config.jsonc`](database/supabase/config.jsonc), and [`database/supabase/functions/.env.example`](database/supabase/functions/.env.example) |
| Frontend production | Vercel static build with SPA rewrite | [`frontend/vercel.json`](frontend/vercel.json) rewrites all paths to `/index.html`; set `VITE_API_URL` to the deployed API base URL |
| API wrapper production | Node.js host running `npm run build && npm start` from `backend/` | Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `FRONTEND_ORIGIN` (comma-separated Vercel/custom origins), and `PORT` |
| Database/Auth/Storage production | Hosted Supabase project | PostgreSQL + Auth + Storage + Edge Functions; SQL applied via [`database/scripts/run-snippets.js`](database/scripts/run-snippets.js) or dashboard snippets |
| Secrets | Supabase anon key in frontend (Auth only) and Node API; service role and MyDigital ID client secret only in Edge Functions | Never expose service role or OIDC client secret in `VITE_*` or backend environment variables |
| Local ports | Frontend `5173`, Node API `4000`, Supabase API `54351`, DB `54352`, Studio `54353` | Defined in [`backend/.env.example`](backend/.env.example), [`frontend/vite.config.ts`](frontend/vite.config.ts), and [`database/supabase/config.jsonc`](database/supabase/config.jsonc) |

---

# Session Management & Tracking

## How authentication works

| Flow | Implementation | Evidence |
| --- | --- | --- |
| Email/password sign-up | `supabase.auth.signUp`, then `TR_AUTH_USERS_NEW_PROFILE` creates a `PROFILES` row with role `R` | [`auth.tsx`](frontend/src/lib/auth/auth.tsx), [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql) |
| Email/password sign-in | `supabase.auth.signInWithPassword`, load profile, reject deactivated accounts | [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| MyDigital ID SSO | Browser redirects to Keycloak/OIDC; frontend calls `POST /api/auth/mydigitalid/exchange`; the API proxies the Edge Function, which exchanges the code with the client secret, reads `nric`/`nama`, maps the profile and returns magic-link `token_hash`; frontend calls `verifyOtp` | [`mydigitalid.ts`](frontend/src/lib/auth/mydigitalid.ts), [`MyDigitalIdCallbackPage.tsx`](frontend/src/pages/auth/MyDigitalIdCallbackPage.tsx), [`auth.ts`](backend/src/routes/auth.ts), [`mydigitalid-auth/index.ts`](database/supabase/functions/mydigitalid-auth/index.ts) |
| Demo SSO fallback | Explicit local demo identity page, enabled only by `VITE_MYDIGITALID_DEMO=true` and `MYDIGITALID_DEMO_MODE=true`; uses the same callback, state check, account mapping, and Supabase session flow | [`MyDigitalIdDemoPage.tsx`](frontend/src/pages/auth/MyDigitalIdDemoPage.tsx), [`mydigitalid-auth/index.ts`](database/supabase/functions/mydigitalid-auth/index.ts) |
| Logout | Logs `sign_out` via `POST /api/me/session-events`, then `supabase.auth.signOut()` and clears local user state | [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| Idle timeout | After 30 minutes without pointer, keyboard, wheel, touch or scroll activity, the browser logs `sign_out`, calls `supabase.auth.signOut()` (revoking the refresh token), clears local state and shows a warning; activity is shared across reloads and tabs | [`idle.ts`](frontend/src/lib/auth/idle.ts), [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| Session restore | `getSession()` on load plus `onAuthStateChange` listener refresh the app user via `GET /api/me`; an expired idle timestamp signs the restored session out before loading the profile | [`auth.tsx`](frontend/src/lib/auth/auth.tsx), [`idle.ts`](frontend/src/lib/auth/idle.ts), [`api.ts`](frontend/src/lib/api.ts) |
| API request authorization | Every `/api` request attaches `Authorization: Bearer <access_token>`; the API verifies the JWT and forwards it to Supabase so RLS applies | [`api.ts`](frontend/src/lib/api.ts), [`auth.ts`](backend/src/middleware/auth.ts) |
| Role-based route protection | `RequireRole` redirects guests to `/login` and unauthorized roles to their own dashboard | [`RequireRole.tsx`](frontend/src/components/auth/RequireRole.tsx), [`routes.tsx`](frontend/src/routes.tsx) |

## Session persistence and token handling

Supabase Auth issues short-lived JWT access tokens and rotating refresh tokens. The browser keeps
an **Auth-only** `@supabase/supabase-js` client, which persists the session automatically. The
Node API wrapper is stateless: it never stores sessions, verifies the JWT with Supabase Auth on
requests that carry one, and forwards that same JWT to Supabase for table/RPC/Storage calls.

```ts
// frontend/src/lib/supabase.ts
// Used only for Auth session lifecycle; data calls go through frontend/src/lib/api.ts.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
    },
});
```

Auth settings in [`database/supabase/config.jsonc`](database/supabase/config.jsonc):

- `jwt_expiry`: `3600` seconds (1 hour)
- `enable_refresh_token_rotation`: `true`
- `refresh_token_reuse_interval`: `10` seconds
- `site_url` and `additional_redirect_urls`: allow-list for auth redirects
- Hosted Supabase `sessions.inactivity_timeout` (`30m`) is documented as a Pro-plan server-side
  backstop in [`database/supabase/config.jsonc`](database/supabase/config.jsonc); on the free plan
  the frontend enforces the same 30-minute idle timeout.

### Session tracking mechanisms

The app does **not** use secure cookies or URL rewriting. It relies on Supabase JWTs persisted by
the Supabase client, plus server-side database tracking:

| Mechanism | Details | Evidence |
| --- | --- | --- |
| Browser session persistence | Supabase Auth client stores the auth session under `localStorage` key `sb-<project-ref>-auth-token` | [`supabase.ts`](frontend/src/lib/supabase.ts), [`frontend/README.md`](frontend/README.md#browser-storage) |
| Temporary OIDC state | `sessionStorage` key `mutiaraconnect.mydigitalid.pending` holds state, nonce, redirect URI, return path; removed on callback | [`frontend/src/lib/auth/mydigitalid.ts`](frontend/src/lib/auth/mydigitalid.ts) |
| Browser idle timeout | `localStorage` key `mutiaraconnect.auth.last-activity` stores `{ userId, at }`; listeners record activity (writes throttled to 5 s) and a 15 s check plus visibility/storage events sign out at 30 minutes, including after reloads and across tabs | [`idle.ts`](frontend/src/lib/auth/idle.ts), [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| API request context | API verifies Bearer JWT and creates a per-request Supabase client with that token; userId comes from verified token, never from request body | [`backend/src/middleware/auth.ts`](backend/src/middleware/auth.ts), [`backend/src/lib/supabase.ts`](backend/src/lib/supabase.ts) |
| Sign-in/sign-out audit | `fn_log_session_event(p_action)` writes `sign_in` or `sign_out` into `AUDIT_LOGS`; only those actions are accepted | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql) |
| Immediate deactivation | `FN_SET_USER_ACTIVE(false)` sets `IS_ACTIVE=false` and deletes all `auth.sessions` rows for the user; `FN_CURRENT_ROLE()` returns `NULL` for inactive profiles so RLS denies even unexpired JWTs | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql) |
| Token refresh | `autoRefreshToken: true` and refresh-token rotation in Supabase config | [`supabase.ts`](frontend/src/lib/supabase.ts), [`config.jsonc`](database/supabase/config.jsonc) |

Storage table:

| Storage | Key | Used for |
| --- | --- | --- |
| `localStorage` | `mutiaraconnect.theme` | Light/dark theme preference |
| `localStorage` | `sb-<project-ref>-auth-token` | Supabase Auth session (access + refresh tokens) |
| `localStorage` | `mutiaraconnect.auth.last-activity` | Last signed-in user activity timestamp for the 30-minute idle timeout |
| `sessionStorage` | `mutiaraconnect.mydigitalid.pending` | Temporary MyDigital ID OAuth state/nonce/redirect data |
| Cookies | — | The app does not set any cookies |

### Simulating an expired session (manual test)

To verify expired-session handling locally:

1. Sign in, then open the browser DevTools Console.
2. Replace the saved Supabase access token with an invalid one while keeping `expires_at` in the
   future so `supabase-js` does not silently refresh it:

```js
const key = Object.keys(localStorage).find(k => k.startsWith("sb-") && k.endsWith("-auth-token"));
const s = JSON.parse(localStorage.getItem(key));
s.access_token = "invalid.token.value";
s.expires_at = Math.floor(Date.now() / 1000) + 3600; // keep future so supabase-js won't refresh
localStorage.setItem(key, JSON.stringify(s));
location.reload();
```

3. Trigger an authenticated API request (reload a protected page or perform an action).

Expected result:

- The API returns `401 UNAUTHENTICATED`, the saved session is cleared, and the danger-styled toast
  `Your session is invalid or has expired. Please sign in again.` appears once.
- Protected pages redirect to `/login`.
- MyDigitalID sign-in clears the stale local session before the callback exchange and completes
  normally; `Back to sign in` / `Try again` on a failed callback return to `/login` with local
  session state cleared.
- To reset, sign in again or remove the auth key from `localStorage` and reload.

## Code proof

### Email/password login, profile load, deactivation check, session audit

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
});
if (error || !data.user) {
    throw new AuthError("Incorrect email or password.");
}
const profile = await fetchProfileAndPremises(); // GET /api/me with the Bearer JWT
if (!profile) {
    await supabase.auth.signOut();
    throw new AuthError("Could not load your account profile. Please try again.");
}
if (profile.active === false) {
    await supabase.auth.signOut();
    throw new AuthError("This account has been deactivated.");
}
setUserState(profile);
// Record sign-in in AUDIT_LOGS via the API/DB RPC (best effort).
await apiPost("/me/session-events", { action: "sign_in" }).catch(() => undefined);
```

Full file: [`frontend/src/lib/auth/auth.tsx`](frontend/src/lib/auth/auth.tsx).

### Logout

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
async signOut() {
    try {
        if (user?.id) {
            await apiPost("/me/session-events", { action: "sign_out" });
        }
    } catch {
        // Best-effort audit log before clearing session.
    }
    await supabase.auth.signOut();
    setUserState(null);
}
```

### Inactivity timeout (30 minutes)

```ts
// frontend/src/lib/auth/idle.ts (excerpt)
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

const checkIdle = () => {
    if (timedOut) return;
    if (!isIdleExpired(lastActivity, Date.now())) return;
    timedOut = true;
    clearLastActivity();
    onTimeoutRef.current();
};
```

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
const handleIdleTimeout = useCallback(() => {
    toast.warning(`You were signed out after ${IDLE_TIMEOUT_MINUTES} minutes of inactivity. Please sign in again.`);
    void signOut();
}, [signOut]);

useIdleTimeout(user?.id ?? null, handleIdleTimeout);
```

Full files: [`idle.ts`](frontend/src/lib/auth/idle.ts), [`auth.tsx`](frontend/src/lib/auth/auth.tsx).

### MyDigital ID callback to Supabase session

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
let data: { token_hash?: string; error?: string };
try {
    // The API proxies the Edge Function that holds the client secret and returns a token hash.
    data = await apiPost<{ token_hash?: string; error?: string }>("/auth/mydigitalid/exchange", {
        code,
        demo: pending.demo,
    });
} catch (error) {
    throw new AuthError(apiErrorMessage(error, "MyDigitalID sign-in failed. Please try again."));
}
if (!data?.token_hash) {
    throw new AuthError(data?.error ?? "MyDigitalID sign-in failed. Please try again.");
}

// Open the Supabase Auth session for the mapped account.
const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: data.token_hash,
    type: "magiclink",
});
if (verifyError || !verified.user) {
    throw new AuthError("MyDigitalID sign-in could not be completed. Please try again.");
}
```

The API route forwards to the Edge Function, which keeps the MyDigital ID client secret server-side:

```ts
// database/supabase/functions/mydigitalid-auth/index.ts (excerpt)
const tokenRes = await fetch(`${realmBase}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
    }).toString(),
});
```

### API request authentication and JWT forwarding

```ts
// frontend/src/lib/api.ts (excerpt) — browser sends only domain route + body
const { data } = await supabase.auth.getSession();
const token = data.session?.access_token;
const headers: Record<string, string> = {};
if (token) headers.Authorization = `Bearer ${token}`;
if (options.body !== undefined) headers["Content-Type"] = "application/json";

const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
});
```

```ts
// backend/src/middleware/auth.ts (excerpt) — verify JWT and scope every query to the caller
const { data, error } = await anonSupabase.auth.getUser(token);
if (error || !data.user) {
    next(new HttpError(401, "Your session is invalid or has expired. Please sign in again.", "UNAUTHENTICATED"));
    return;
}

req.auth = {
    userId: data.user.id,
    email: data.user.email ?? null,
    token,
    db: createUserClient(token), // Supabase client carries Authorization: Bearer <token>
};
```

Files: [`frontend/src/lib/api.ts`](frontend/src/lib/api.ts), [`backend/src/middleware/auth.ts`](backend/src/middleware/auth.ts), [`backend/src/lib/supabase.ts`](backend/src/lib/supabase.ts).

### Role-based route protection

```tsx
// frontend/src/components/auth/RequireRole.tsx
if (!user) return <Navigate to={PATHS.login} state={{ from: location.pathname }} replace />;
if (!allow.includes(user.role)) return <Navigate to={dashboardPathFor(user.role)} replace />;
return <>{children}</>;
```

Used in [`frontend/src/routes.tsx`](frontend/src/routes.tsx):

```tsx
{ path: PATHS.admin, label: "Admin Dashboard", element: (
    <RequireRole allow={["admin", "super_admin"]}>
        <AdminDashboardPage />
    </RequireRole>
) },
{ path: PATHS.businessDashboard, label: "Business Dashboard", element: (
    <RequireRole allow={["business_premise"]}>
        <BusinessDashboardPage />
    </RequireRole>
) },
```

### Session audit logging

```sql
-- database/supabase/snippets/3-procedures/3.1-procedure-auth.sql
CREATE OR REPLACE FUNCTION FN_LOG_SESSION_EVENT(P_ACTION TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_ROLE TEXT := FN_CURRENT_ROLE();
BEGIN
    IF V_ROLE IS NULL THEN
        RAISE EXCEPTION 'Not signed in.' USING ERRCODE = '42501';
    END IF;
    IF P_ACTION NOT IN ('sign_in', 'sign_out') THEN
        RAISE EXCEPTION 'Unsupported session event.' USING ERRCODE = '22023';
    END IF;

    PERFORM FN_WRITE_AUDIT(P_ACTION,
        CASE P_ACTION WHEN 'sign_in' THEN 'Signed in' ELSE 'Signed out' END
        || format(' (role %s).', V_ROLE));
END;
$$;
```

### Immediate session revocation on deactivation

```sql
-- database/supabase/snippets/3-procedures/3.1-procedure-auth.sql
IF NOT P_ACTIVE THEN
    DELETE FROM auth.sessions WHERE user_id = P_PROFILE_ID; -- refresh tokens go with them
END IF;
```

---

# Web Security Techniques

## Security controls summary

| Control | Implementation | Evidence |
| --- | --- | --- |
| RBAC + Row-Level Security | API verifies JWT and forwards it; role checks in PostgreSQL policies; RLS enabled on all tables; frontend guards are only UX-level | [`auth.ts`](backend/src/middleware/auth.ts), [`4.0-rls-general.sql`](database/supabase/snippets/4-rls/4.0-rls-general.sql), [`4.1-rls-auth.sql`](database/supabase/snippets/4-rls/4.1-rls-auth.sql), [`RequireRole.tsx`](frontend/src/components/auth/RequireRole.tsx) |
| Password hashing & policy | Supabase Auth stores bcrypt hashes; password policy + refresh-token rotation + JWT expiry configured | [`config.jsonc`](database/supabase/config.jsonc), [`7-insert-data.sql`](database/supabase/snippets/7-insert-data.sql) |
| Input validation & sanitization | Client trims/normalizes input; API validates every body/query with Zod; database `CHECK` constraints and RPC validation reject bad values | [`backend/src/routes/tickets.ts`](backend/src/routes/tickets.ts), [`backend/src/lib/http.ts`](backend/src/lib/http.ts), [`1-create-tables.sql`](database/supabase/snippets/1-create-tables.sql), [`3.4-procedure-ticket.sql`](database/supabase/snippets/3-procedures/3.4-procedure-ticket.sql) |
| SQL injection prevention | Typed Supabase query builder/RPC parameters on the server; browser supplies no table/column/filter names; no dynamic SQL in app-facing functions; `search_path` pinned | [`backend/src/lib/supabase.ts`](backend/src/lib/supabase.ts), [`3.0-procedure-general.sql`](database/supabase/snippets/3-procedures/3.0-procedure-general.sql), [`4.0-rls-general.sql`](database/supabase/snippets/4-rls/4.0-rls-general.sql) |
| Schema hiding / API boundary | Browser calls stable domain routes and receives camelCase DTOs; no `.from`, `.rpc`, `.storage`, `functions.invoke` or Edge Function path in frontend code | [`frontend/src/lib/api.ts`](frontend/src/lib/api.ts), [`backend/src/routes/`](backend/src/routes), [`backend/src/mappers.ts`](backend/src/mappers.ts) |
| XSS mitigation | React escapes rendered values; user content is not injected as HTML; sole raw HTML usage is shadcn chart CSS variables | [`chart.tsx`](frontend/src/components/ui/chart.tsx), page/component files under [`frontend/src/`](frontend/src) |
| Least privilege & privilege escalation prevention | New profiles always role `R`; users can update only safe columns; role/status changes require super admin RPC; guard trigger blocks self-escalation; API never holds a service-role key | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql), [`4.1-rls-auth.sql`](database/supabase/snippets/4-rls/4.1-rls-auth.sql), [`backend/src/config.ts`](backend/src/config.ts) |
| Private file access control | Private buckets, MIME/size limits, per-owner Storage policies, short-lived signed URLs, server-side upload validation/cleanup | [`8-storage.sql`](database/supabase/snippets/8-storage.sql), [`backend/src/lib/files.ts`](backend/src/lib/files.ts), [`backend/src/lib/storage.ts`](backend/src/lib/storage.ts) |
| CSRF / cross-origin protection | Bearer tokens rather than ambient cookies; Node API CORS allow-list + per-IP rate limit + no-store headers; Edge Function CORS restricted to `FRONTEND_URL` | [`backend/src/index.ts`](backend/src/index.ts), [`backend/src/middleware/auth.ts`](backend/src/middleware/auth.ts), [`mydigitalid-auth/index.ts`](database/supabase/functions/mydigitalid-auth/index.ts) |
| Audit logging | Append-only `AUDIT_LOGS` written by triggers/definer functions; includes session and privileged actions | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql), [`4.6-rls-notification-audit.sql`](database/supabase/snippets/4-rls/4.6-rls-notification-audit.sql) |
| Transport security | Hosted Supabase and Vercel terminate HTTPS/TLS; local Supabase config has TLS disabled for development only | [`config.jsonc`](database/supabase/config.jsonc), [`vercel.json`](frontend/vercel.json) |

## 1. RBAC and Row-Level Security

Authorization is enforced in the database, not only in React. `FN_CURRENT_ROLE()` returns `NULL`
for guests and deactivated accounts, and policies use `FN_HAS_ROLE(...)`:

```sql
-- database/supabase/snippets/3-procedures/3.1-procedure-auth.sql
CREATE OR REPLACE FUNCTION FN_CURRENT_ROLE()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT P.ROLE
      FROM PROFILES P
     WHERE P.PROFILE_ID = auth.uid()
       AND P.IS_ACTIVE;
$$;
```

```sql
-- database/supabase/snippets/4-rls/4.1-rls-auth.sql
SELECT FN_SETUP_RLS('PROFILES', 'none');

CREATE POLICY profiles_read ON PROFILES
    FOR SELECT TO authenticated
    USING (PROFILE_ID = (SELECT auth.uid()) OR (SELECT FN_HAS_ROLE('{A,S}')));

-- Guests get no access to PROFILES at all.
REVOKE ALL ON PROFILES FROM anon;

-- Signed-in users never insert or delete profiles.
REVOKE INSERT, DELETE, TRUNCATE ON PROFILES FROM authenticated;

-- A user can edit only these profile columns.
REVOKE UPDATE ON PROFILES FROM authenticated;
GRANT UPDATE (DISP_NAME, GENDER, NOTIF_PAUSED, IC) ON PROFILES TO authenticated;
```

The frontend guard is a UX layer that redirects unauthorized users; it is backed by the database
policy above:

```tsx
// frontend/src/components/auth/RequireRole.tsx
if (!user) return <Navigate to={PATHS.login} state={{ from: location.pathname }} replace />;
if (!allow.includes(user.role)) return <Navigate to={dashboardPathFor(user.role)} replace />;
```

## 2. Password hashing and password policy

Supabase Auth (GoTrue) stores password hashes using bcrypt; plaintext passwords are never stored in
the application database. The seed data shows the same bcrypt hashing pattern:

```sql
-- database/supabase/snippets/7-insert-data.sql
EMAIL, extensions.crypt('Mutiara@12345', extensions.gen_salt('bf')),
```

Password and token hardening in [`database/supabase/config.jsonc`](database/supabase/config.jsonc):

```jsonc
"jwt_expiry": 3600,
"enable_refresh_token_rotation": true,
"refresh_token_reuse_interval": 10,
"minimum_password_length": 8,
"password_requirements": "lower_upper_letters_digits",
```

Changing a password requires re-verifying the current password, and the change generates a
security notification:

```ts
// frontend/src/lib/auth/auth.tsx
const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: normalizeEmail(user.email),
    password: currentPassword,
});
if (verifyError) throw new AuthError("Your current password is incorrect.");

const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
if (updateError) throw new AuthError(getSupabaseErrorMessage(updateError, "Could not save your new password."));

await apiPost("/me/password-changed").catch(() => undefined);
```

## 3. Input validation and sanitization

Validation happens at four levels:

1. **Client normalizes input** — email lowercased/trimmed, IC digits-only, names trimmed.
2. **API wrapper validates requests with Zod** — every route parses body/query values before touching Supabase; failures return HTTP 400 with a safe message.
3. **Database constraints** enforce allowed values, lengths, and ranges.
4. **Server-side RPC functions** validate every submitted field before writing.

API validation example from [`backend/src/routes/tickets.ts`](backend/src/routes/tickets.ts):

```ts
const submitSchema = z.object({
    email: z.string().max(254).optional(),
    category: ticketCategory,
    description: z.string().trim().min(1, "Description is required.").max(2000),
    location: z.string().trim().min(1, "Location is required.").max(200),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    premise: z.string().trim().max(200).optional(),
    premiseId: z.string().trim().max(100).optional(),
    photos: z.array(z.string().min(1)).max(5).optional(),
});

const input = parseBody(submitSchema, req.body);
```

[`backend/src/lib/http.ts`](backend/src/lib/http.ts) centralizes parsing/error handling, and
[`backend/src/lib/files.ts`](backend/src/lib/files.ts) validates upload data URLs by MIME type and byte size.

Database constraints from [`database/supabase/snippets/1-create-tables.sql`](database/supabase/snippets/1-create-tables.sql):

```sql
CONSTRAINT CK_PROFILES_ROLE CHECK (ROLE IN ('R', 'B', 'A', 'S')),
CONSTRAINT CK_PROFILES_IC CHECK (IC IS NULL OR IC ~ '^[0-9]{12}$'),
CONSTRAINT CK_PROFILES_NAME CHECK (char_length(btrim(DISP_NAME)) BETWEEN 1 AND 120),
CONSTRAINT CK_APPLICATIONS_PHONE CHECK (CONTACT_PHONE ~ '^[0-9+() -]{7,20}$'),
CONSTRAINT CK_APPLICATIONS_LAT CHECK (LATITUDE BETWEEN -90 AND 90),
CONSTRAINT CK_APPLICATIONS_LNG CHECK (LONGITUDE BETWEEN -180 AND 180),
```

Server-side ticket validation from [`database/supabase/snippets/3-procedures/3.4-procedure-ticket.sql`](database/supabase/snippets/3-procedures/3.4-procedure-ticket.sql):

```sql
IF P_CATEGORY IS NULL OR P_CATEGORY NOT IN
   ('noise', 'dust', 'traffic', 'pedestrian_access', 'business_access', 'safety', 'other') THEN
    RAISE EXCEPTION 'Choose a valid category.' USING ERRCODE = '22023';
END IF;
IF char_length(btrim(COALESCE(P_LOCATION, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Location is required (up to 200 characters).' USING ERRCODE = '22023';
END IF;
IF char_length(btrim(COALESCE(P_DESCRIPTION, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Description is required (up to 2000 characters).' USING ERRCODE = '22023';
END IF;
IF (P_LATITUDE IS NULL) <> (P_LONGITUDE IS NULL)
   OR P_LATITUDE NOT BETWEEN -90 AND 90 OR P_LONGITUDE NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Invalid map position.' USING ERRCODE = '22023';
END IF;
```

## 4. SQL injection prevention and parameterized queries

The browser only sends domain JSON to the API; table names, column lists, filters and RPC names
never appear in frontend code or network requests. Inside `backend/`, Supabase/PostgREST query
builder calls and typed RPC arguments are used; no SQL strings are concatenated:

```ts
// frontend/src/lib/tickets/tickets.ts — browser sends only a DTO request
const ticket = await apiPost<Ticket>("/tickets", {
    category: input.category,
    description: input.description.trim(),
    location: input.location.trim(),
    latitude: input.latitude,
    longitude: input.longitude,
});
```

```ts
// backend/src/routes/account.ts — server-side parameterized query
const { data: profile, error } = await db
    .from("profiles")
    .select("profile_id, email, role, disp_name, ic, gender, mydigital_id, is_active, notif_paused, created_at, updated_at")
    .eq("profile_id", userId)
    .maybeSingle();

// backend/src/routes/tickets.ts — typed RPC parameters
const { data: ticketIdData, error } = await db.rpc("fn_submit_ticket", {
    p_category: input.category,
    p_location: input.location,
    p_description: input.description,
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_premise_id: premiseId,
});
```

```sql
-- All application-facing functions pin search_path and use parameters only.
CREATE OR REPLACE FUNCTION FN_SUBMIT_TICKET(
    P_CATEGORY TEXT,
    P_LOCATION TEXT,
    P_DESCRIPTION TEXT,
    P_LATITUDE NUMERIC DEFAULT NULL,
    P_LONGITUDE NUMERIC DEFAULT NULL,
    P_PREMISE_ID TEXT DEFAULT NULL
)
...
SET search_path = public
```

The only function that builds dynamic SQL is `FN_SETUP_RLS`, an administrative setup helper, and it
is revoked from all app roles:

```sql
-- database/supabase/snippets/4-rls/4.0-rls-general.sql
REVOKE EXECUTE ON FUNCTION FN_SETUP_RLS(REGCLASS, TEXT, TEXT[], TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
```

All functions use `SET search_path = public` to prevent search-path hijacking:

```sql
-- database/supabase/snippets/3-procedures/3.0-procedure-general.sql
-- Security rules used by every function below:
--   * SET search_path = public on every function (stops search_path hijacking).
--   * SECURITY DEFINER only where the caller could not do the work through RLS;
--     such functions check the caller's role themselves first.
--   * EXECUTE is revoked from PUBLIC and anon, then granted back one by one.
```

## 5. XSS mitigation

- React escapes text values rendered through JSX by default.
- User-supplied input is stored/displayed as plain strings; the app does not render user HTML.
- The only `dangerouslySetInnerHTML` occurrence is in the shadcn chart wrapper and injects
  generated CSS custom properties, not user content: [`frontend/src/components/ui/chart.tsx`](frontend/src/components/ui/chart.tsx).

## 6. Privilege escalation prevention

New profiles are always created as resident (`R`), regardless of client-controlled metadata:

```sql
-- database/supabase/snippets/3-procedures/3.1-procedure-auth.sql
-- Role is fixed here. Never copy it from metadata.
INSERT INTO PROFILES (PROFILE_ID, EMAIL, ROLE, DISP_NAME, IC, GENDER)
VALUES (
    NEW.id,
    lower(NEW.email),
    'R',
    left(V_NAME, 120),
    CASE WHEN V_IC ~ '^[0-9]{12}$' THEN V_IC END,
    CASE WHEN V_GENDER IN ('M', 'F') THEN V_GENDER END
);
```

`TF_PROFILES_GUARD` additionally blocks users from changing protected columns (role, active status,
email, IC after it is set), while super-admin RPCs require `FN_HAS_ROLE('{S}')`:

```sql
-- database/supabase/snippets/3-procedures/3.1-procedure-auth.sql
IF NOT FN_HAS_ROLE('{S}') THEN
    RAISE EXCEPTION 'Only a super admin can deactivate or reactivate accounts.'
        USING ERRCODE = '42501';
END IF;
IF P_PROFILE_ID = auth.uid() THEN
    RAISE EXCEPTION 'You cannot deactivate your own account.' USING ERRCODE = '42501';
END IF;
```

## 7. Private file storage and signed URLs

Storage buckets use size and MIME restrictions, and private files require ownership or admin role.
The browser uploads base64 data to API routes; [`backend/src/lib/files.ts`](backend/src/lib/files.ts)
validates MIME type and byte size, then the API uploads using the caller's JWT-scoped Supabase
client and removes orphaned files when a database RPC rejects. Private URLs are signed server-side
with the same user-scoped client, so bucket names and storage paths stay out of frontend code:

```sql
-- database/supabase/snippets/8-storage.sql
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('business-documents', 'business-documents', FALSE, 10485760,
        ARRAY['application/pdf', 'image/jpeg', 'image/png']),
    ('ticket-photos', 'ticket-photos', FALSE, 5242880,
        ARRAY['image/jpeg', 'image/png', 'image/webp']),
    ('announcement-letters', 'announcement-letters', TRUE, 10485760,
        ARRAY['application/pdf']);

CREATE POLICY ticket_photos_read ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'ticket-photos' AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (EXISTS (SELECT 1 FROM public.tickets T
                         WHERE T.ticket_id = (storage.foldername(name))[1]
                           AND T.submitted_by = (SELECT auth.uid()))
                OR (SELECT FN_HAS_ROLE('{A,S}'))));
```

```ts
// backend/src/lib/storage.ts — private bucket names and signing happen server-side
export async function signedUrls(
    db: SupabaseClient,
    bucket: "ticket-photos" | "business-documents",
    paths: string[],
    expiresInSeconds = 3600,
): Promise<Record<string, string>> {
    const unique = [...new Set(paths.filter((path) => typeof path === "string" && path.length > 0))];
    if (unique.length === 0) return {};
    const { data, error } = await db.storage.from(bucket).createSignedUrls(unique, expiresInSeconds);
    if (error || !data) {
        console.error("[storage-signed-urls]", error);
        return {};
    }
    ...
}
```

```ts
// backend/src/routes/business.ts — browser calls domain endpoints, not Storage directly
businessRouter.post("/documents", async (req, res) => {
    const auth = requireAuth(req);
    const body = parseBody(uploadsSchema, req.body);
    const docs = await uploadBusinessDocuments(auth.db, auth.userId, body.files);
    res.status(201).json(docs);
});
```

Files: [`backend/src/lib/storage.ts`](backend/src/lib/storage.ts),
[`backend/src/routes/business.ts`](backend/src/routes/business.ts),
[`backend/src/routes/tickets.ts`](backend/src/routes/tickets.ts), [`backend/src/lib/files.ts`](backend/src/lib/files.ts).

## 8. CSRF, CORS, and transport notes

- Browser → Node API and browser → Supabase Auth both use `Authorization: Bearer <jwt>` headers
  rather than ambient cookies, so traditional cookie-based CSRF does not apply. The trade-off is
  that the Supabase session token is stored in `localStorage`, which is why XSS prevention and
  dependency hygiene matter.
- The Node API allows only configured frontend origins (`FRONTEND_ORIGIN`, comma-separated),
  accepts only the required methods/headers, and applies a per-IP rate limit plus no-store headers
  on `/api` responses:

```ts
// backend/src/index.ts (excerpt)
app.use(
    cors({
        origin(origin, callback) {
            if (!origin || config.frontendOrigins.includes(origin)) {
                callback(null, true);
                return;
            }
            callback(new HttpError(403, "Origin is not allowed.", "CORS_REJECTED"));
        },
        methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Authorization", "Content-Type"],
    }),
);

app.use("/api", rateLimit({ windowMs: 60_000, max: 300 }));
app.use("/api", attachAuth);
```

- The `mydigitalid-auth` Edge Function also restricts its direct CORS to `FRONTEND_URL`; the
  browser now reaches it only through the API proxy route: `POST /api/auth/mydigitalid/exchange`.
- Request bodies are capped (40 MB JSON for up to five base64 documents); upload MIME/size limits
  are enforced again in [`backend/src/lib/files.ts`](backend/src/lib/files.ts).
- Hosted Vercel/Supabase deployments serve over HTTPS. Local Supabase TLS is disabled in
  `config.jsonc` for development; deploy the Node API behind HTTPS in production and never treat
  local HTTP as production transport.

## 9. API wrapper boundary and schema hiding

The API wrapper prevents database structure details from reaching the browser while preserving
RLS and database-side validation:

| Concern | How the wrapper handles it |
| --- | --- |
| Table/view/column names | React services call domain routes (`/tickets`, `/announcements`, `/business/applications`) and receive camelCase DTOs defined in [`backend/src/domain.ts`](backend/src/domain.ts); mapping from snake_case rows happens in [`backend/src/mappers.ts`](backend/src/mappers.ts) |
| RPC names and parameters | Frontend never calls `.rpc()`; route modules in [`backend/src/routes/`](backend/src/routes) call the `fn_*` functions with validated parameters |
| Storage bucket names/paths | Uploads and signed URLs go through `/api/business/documents*` and `/api/tickets`; the API handles buckets and returns only document URLs or signed download URLs |
| Edge Function paths | `/api/auth/mydigitalid/exchange` and `/api/admin/users/invite` proxy `mydigitalid-auth` and `manage-users` server-side |
| JWT and identity | [`backend/src/middleware/auth.ts`](backend/src/middleware/auth.ts) verifies the token via Supabase Auth; `userId` comes from `auth.uid()` in the database, never from a client-supplied profile ID |
| Error details | [`backend/src/lib/http.ts`](backend/src/lib/http.ts) logs raw Supabase errors server-side; user-facing `RAISE EXCEPTION` messages pass through, while constraint/RLS/internal errors return a generic message |
| Authorization | Per-request Supabase client carries the user's JWT ([`backend/src/lib/supabase.ts`](backend/src/lib/supabase.ts)); all RLS policies, column grants, RPC role checks and Storage policies still execute |

The migration removed all direct data calls from the frontend. Only Supabase Auth lifecycle methods
remain in [`frontend/src/lib/supabase.ts`](frontend/src/lib/supabase.ts) and
[`frontend/src/lib/auth/auth.tsx`](frontend/src/lib/auth/auth.tsx). This is defence in depth and
schema hiding, not a replacement for RLS: Supabase Auth is still directly reachable by design, and
the anon key remains public for Auth.

Verification performed locally after the change:

- `cd backend && npm run typecheck && npm run build` — passed.
- `cd frontend && npm run build` — passed.
- API smoke tests against the local Supabase instance: `/health`, `/api/lrt`, `/api/announcements`,
  `/api/closures`, `/api/schedules`, `/api/premises`, `/api/tickets/resolved` returned 200;
  unauthenticated `/api/me` and `/api/tickets` returned 401; authenticated admin/business endpoints
  returned the same domain data as before; `/api/announcements` responses contained no snake_case
  schema keys (`announcement_id`, `published_at`, `letter_path`, etc.).

## Security verification / proof checklist

| Proof | What to show |
| --- | --- |
| RLS blocks cross-user access | Sign in as resident A and call `/api/me` or `/api/tickets`; API forwards A's JWT and RLS returns only A's rows |
| Column-grant protection | Attempt to update `profiles.role` or `is_active` from a normal user session; update is rejected |
| Role escalation blocked | Register a user with `role: "S"` in metadata; resulting `PROFILES.ROLE` is still `R` |
| Guest protection | Call `/api/me` or `/api/tickets` without a token; API returns 401; public routes use anon RLS only |
| Schema hiding proof | Search `frontend/src` for direct Supabase data calls (`.from("`, `.rpc(`, `.storage.from(`, `functions.invoke`): none remain; only Auth methods and `/api/...` helper calls are present. Inspect browser network requests during a page load: only domain routes and DTO fields are visible |
| API validation proof | Send invalid JSON/invalid category/short message to API routes; Zod returns 400 before Supabase is called |
| Validation proof | Submit invalid ticket category/length or out-of-range coordinates; RPC raises error and inserts nothing |
| SQLi proof | Send quotes/SQL syntax in search or form fields; values are treated as data, no SQL execution |
| Storage protection | Try reading another user's private ticket photo without admin access; policy denies it |
| Session audit | Sign in/out as a demo user and inspect `audit_logs` for `sign_in` / `sign_out` entries |
| Deactivation proof | Deactivate a user as super admin; their existing session is revoked and access denied |

The database SQL was previously loaded into a clean PostgreSQL 16 instance with Supabase `auth` and
`storage` stand-ins and exercised as guest, resident, admin, and super admin (see
[`database/README.md`](database/README.md)). It has not yet been validated against a hosted Supabase
project, so run the checks above again after deployment.
