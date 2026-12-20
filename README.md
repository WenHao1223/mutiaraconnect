# MutiaraConnect

Community Information and Incident Response Portal for the Penang LRT Mutiara Line.

Residents report incidents, businesses report road access impact, and admins manage tickets,
announcements, road closures, and construction schedules.

## Repository layout

| Path | Purpose |
| --- | --- |
| `frontend/` | React + Vite single-page app. See [`frontend/README.md`](frontend/README.md) for setup, environment variables, browser storage, scripts, and contributor notes. |
| `database/` | Supabase backend: SQL schema, RLS policies, seed data, and Edge Functions. See [`database/README.md`](database/README.md). |
| `database/scripts/` | Node helpers for applying snippets and uploading storage files. See [`database/scripts/README.md`](database/scripts/README.md). |
| `backend/` | Reserved for a separate API server (not yet implemented). |
| `docs/` | Design documents, including the ERD. |
| `CONTRIBUTING.md` | Branching, commit, and pull request guidelines. |

## Documentation

- [`frontend/README.md`](frontend/README.md) — frontend setup and internals
- [`database/README.md`](database/README.md) — database schema, policies, and modules
- [`database/scripts/README.md`](database/scripts/README.md) — database and storage helper scripts
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to contribute

---

# Consolidated Report Part A

## Client background

MutiaraConnect is a community information and incident response portal for residents, businesses,
and project administrators affected by construction of the Penang LRT Mutiara Line. Construction
activity can cause road closures, access disruptions, noise, dust, and safety concerns. The portal
gives the public one place to read official updates, report issues, track responses, and find
alternative access to local businesses.

The project is currently implemented as a React + TypeScript frontend backed by Supabase
(PostgreSQL, Auth, Storage, and Edge Functions).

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
| Project team | Maintain a secure, auditable system | Supabase Auth, PostgreSQL RLS, constrained RPCs, Storage policies, and append-only audit logs |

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
    SupaAPI["Supabase API layer<br/>Auth + PostgREST + Storage API"]
    Edge["Supabase Edge Functions<br/>mydigitalid-auth, manage-users"]
    DB[("PostgreSQL<br/>20 tables + RLS + RPCs + views")]
    Storage[("Supabase Storage<br/>ticket-photos, business-documents,<br/>announcement-letters")]
    MyID["MyDigital ID / Keycloak OIDC<br/>(external identity provider)"]
    Maps["Google Maps + OpenRouteService<br/>(browser API calls)"]

    Browser --> Vercel
    Browser --> SupaAPI
    Browser --> Edge
    Browser --> Maps
    Browser -.->|"OIDC redirect + auth code"| MyID
    Edge -->|"token exchange + userinfo<br/>client secret server-side"| MyID
    SupaAPI --> DB
    Edge --> DB
    SupaAPI --> Storage
    Vercel -.->|"serves built assets"| Browser
```

There is no custom server in `backend/` yet; Supabase acts as the backend/API layer. The browser
uses the Supabase anon key plus the user's JWT. Authorization is enforced by PostgreSQL RLS, column
grants, `SECURITY DEFINER` RPCs, and Storage policies rather than by trusting the frontend.

## Folder structure

```text
.
├─ frontend/                 React + Vite single-page app
│  ├─ public/                Static assets
│  ├─ src/
│  │  ├─ components/         UI, auth guards, navbar, admin/business/ticket components
│  │  ├─ data/               Seed JSON for demo accounts and data
│  │  ├─ hooks/              Reusable React hooks
│  │  ├─ lib/                Supabase client, auth, tickets, admin, maps, business, settings
│  │  ├─ pages/              Route-level pages
│  │  ├─ types/              Shared TypeScript types
│  │  └─ routes.tsx          Route and path source of truth
│  ├─ .env.example
│  ├─ vercel.json            SPA rewrite configuration
│  └─ vite.config.ts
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
├─ backend/                  Reserved for future API server
└─ README.md
```

## Deployment environment

| Environment | Components | Notes |
| --- | --- | --- |
| Local development | Vite dev server (`http://localhost:5173`) + local Supabase (`http://127.0.0.1:54351`) | Config in [`frontend/.env`](frontend/.env.example), [`database/supabase/config.jsonc`](database/supabase/config.jsonc), and [`database/supabase/functions/.env.example`](database/supabase/functions/.env.example) |
| Frontend production | Vercel static build with SPA rewrite | [`frontend/vercel.json`](frontend/vercel.json) rewrites all paths to `/index.html` for React Router |
| Backend production | Hosted Supabase project | PostgreSQL + Auth + Storage + Edge Functions; SQL applied via [`database/scripts/run-snippets.js`](database/scripts/run-snippets.js) or dashboard snippets |
| Secrets | Supabase anon key in frontend; service role and MyDigital ID client secret only in Edge Functions | Never expose service role or OIDC client secret in `VITE_*` variables |
| Local Supabase ports | API `54351`, DB `54352`, Studio `54353` | Defined in [`database/supabase/config.jsonc`](database/supabase/config.jsonc) |

---

# Session Management & Tracking

## How authentication works

| Flow | Implementation | Evidence |
| --- | --- | --- |
| Email/password sign-up | `supabase.auth.signUp`, then `TR_AUTH_USERS_NEW_PROFILE` creates a `PROFILES` row with role `R` | [`auth.tsx`](frontend/src/lib/auth/auth.tsx), [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql) |
| Email/password sign-in | `supabase.auth.signInWithPassword`, load profile, reject deactivated accounts | [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| MyDigital ID SSO | Browser redirects to Keycloak/OIDC; Edge Function exchanges code with client secret, reads `nric`/`nama`, maps profile, returns magic-link `token_hash`; frontend calls `verifyOtp` | [`mydigitalid.ts`](frontend/src/lib/auth/mydigitalid.ts), [`MyDigitalIdCallbackPage.tsx`](frontend/src/pages/auth/MyDigitalIdCallbackPage.tsx), [`mydigitalid-auth/index.ts`](database/supabase/functions/mydigitalid-auth/index.ts) |
| Demo SSO fallback | Explicit local demo identity page, enabled only by `VITE_MYDIGITALID_DEMO=true` and `MYDIGITALID_DEMO_MODE=true`; uses the same callback, state check, account mapping, and Supabase session flow | [`MyDigitalIdDemoPage.tsx`](frontend/src/pages/auth/MyDigitalIdDemoPage.tsx), [`mydigitalid-auth/index.ts`](database/supabase/functions/mydigitalid-auth/index.ts) |
| Logout | Logs `sign_out` audit event, then `supabase.auth.signOut()` and clears local user state | [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| Session restore | `getSession()` on load plus `onAuthStateChange` listener refresh the app user | [`auth.tsx`](frontend/src/lib/auth/auth.tsx) |
| Role-based route protection | `RequireRole` redirects guests to `/login` and unauthorized roles to their own dashboard | [`RequireRole.tsx`](frontend/src/components/auth/RequireRole.tsx), [`routes.tsx`](frontend/src/routes.tsx) |

## Session persistence and token handling

Supabase Auth issues short-lived JWT access tokens and rotating refresh tokens. `@supabase/supabase-js`
persists the session in browser storage automatically:

```ts
// frontend/src/lib/supabase.ts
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

### Session tracking mechanisms

The app does **not** use secure cookies or URL rewriting. It relies on Supabase JWTs persisted by
the Supabase client, plus server-side database tracking:

| Mechanism | Details | Evidence |
| --- | --- | --- |
| Browser session persistence | Supabase library stores the auth session under `localStorage` key `sb-<project-ref>-auth-token` | [`supabase.ts`](frontend/src/lib/supabase.ts), [`frontend/README.md`](frontend/README.md#browser-storage) |
| Temporary OIDC state | `sessionStorage` key `mutiaraconnect.mydigitalid.pending` holds state, nonce, redirect URI, return path; removed on callback | [`frontend/src/lib/auth/mydigitalid.ts`](frontend/src/lib/auth/mydigitalid.ts) |
| Sign-in/sign-out audit | `fn_log_session_event(p_action)` writes `sign_in` or `sign_out` into `AUDIT_LOGS`; only those actions are accepted | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql) |
| Immediate deactivation | `FN_SET_USER_ACTIVE(false)` sets `IS_ACTIVE=false` and deletes all `auth.sessions` rows for the user; `FN_CURRENT_ROLE()` returns `NULL` for inactive profiles so RLS denies even unexpired JWTs | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql) |
| Token refresh | `autoRefreshToken: true` and refresh-token rotation in Supabase config | [`supabase.ts`](frontend/src/lib/supabase.ts), [`config.jsonc`](database/supabase/config.jsonc) |

Storage table:

| Storage | Key | Used for |
| --- | --- | --- |
| `localStorage` | `mutiaraconnect.theme` | Light/dark theme preference |
| `localStorage` | `sb-<project-ref>-auth-token` | Supabase Auth session (access + refresh tokens) |
| `sessionStorage` | `mutiaraconnect.mydigitalid.pending` | Temporary MyDigital ID OAuth state/nonce/redirect data |
| Cookies | — | The app does not set any cookies |

## Code proof

### Email/password login, profile load, deactivation check, session audit

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
});
if (error || !data.user) throw new AuthError("Incorrect email or password.");

const profile = await fetchProfileAndPremises(data.user.id);
if (!profile) {
    await supabase.auth.signOut();
    throw new AuthError("Could not load your account profile. Please try again.");
}
if (profile.active === false) {
    await supabase.auth.signOut();
    throw new AuthError("This account has been deactivated.");
}
setUserState(profile);
await supabase.rpc("fn_log_session_event", { p_action: "sign_in" });
```

Full file: [`frontend/src/lib/auth/auth.tsx`](frontend/src/lib/auth/auth.tsx).

### Logout

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
async signOut() {
    try {
        if (user?.id) {
            await supabase.rpc("fn_log_session_event", { p_action: "sign_out" });
        }
    } catch {
        // Best-effort audit log before clearing session.
    }
    await supabase.auth.signOut();
    setUserState(null);
}
```

### MyDigital ID callback to Supabase session

```ts
// frontend/src/lib/auth/auth.tsx (excerpt)
const { data, error } = await supabase.functions.invoke<{ token_hash?: string; error?: string }>(
    "mydigitalid-auth",
    { body: { code, demo: pending.demo } },
);
if (error) throw new AuthError(await readFunctionError(error, "MyDigitalID sign-in failed."));
if (!data?.token_hash) throw new AuthError(data?.error ?? "MyDigitalID sign-in failed.");

const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: data.token_hash,
    type: "magiclink",
});
if (verifyError || !verified.user) {
    throw new AuthError("MyDigitalID sign-in could not be completed. Please try again.");
}
```

The Edge Function keeps the MyDigital ID client secret server-side:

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
| RBAC + Row-Level Security | Role checks in PostgreSQL policies; RLS enabled on all tables; frontend guards are only UX-level | [`4.0-rls-general.sql`](database/supabase/snippets/4-rls/4.0-rls-general.sql), [`4.1-rls-auth.sql`](database/supabase/snippets/4-rls/4.1-rls-auth.sql), [`RequireRole.tsx`](frontend/src/components/auth/RequireRole.tsx) |
| Password hashing & policy | Supabase Auth stores bcrypt hashes; password policy + refresh-token rotation + JWT expiry configured | [`config.jsonc`](database/supabase/config.jsonc), [`7-insert-data.sql`](database/supabase/snippets/7-insert-data.sql) |
| Input validation & sanitization | Client trims/normalizes input; database `CHECK` constraints and RPC validation reject bad values | [`1-create-tables.sql`](database/supabase/snippets/1-create-tables.sql), [`3.4-procedure-ticket.sql`](database/supabase/snippets/3-procedures/3.4-procedure-ticket.sql) |
| SQL injection prevention | Parameterized supabase-js/PostgREST calls and typed RPC parameters; no dynamic SQL in app-facing functions; `search_path` pinned | [`3.0-procedure-general.sql`](database/supabase/snippets/3-procedures/3.0-procedure-general.sql), [`4.0-rls-general.sql`](database/supabase/snippets/4-rls/4.0-rls-general.sql) |
| XSS mitigation | React escapes rendered values; user content is not injected as HTML; sole raw HTML usage is shadcn chart CSS variables | [`chart.tsx`](frontend/src/components/ui/chart.tsx), page/component files under [`frontend/src/`](frontend/src) |
| Least privilege & privilege escalation prevention | New profiles always role `R`; users can update only safe columns; role/status changes require super admin RPC; guard trigger blocks self-escalation | [`3.1-procedure-auth.sql`](database/supabase/snippets/3-procedures/3.1-procedure-auth.sql), [`4.1-rls-auth.sql`](database/supabase/snippets/4-rls/4.1-rls-auth.sql) |
| Private file access control | Private buckets, MIME/size limits, per-owner Storage policies, short-lived signed URLs | [`8-storage.sql`](database/supabase/snippets/8-storage.sql), [`supabase.ts`](frontend/src/lib/supabase.ts) |
| CSRF / cross-origin protection | Supabase API auth uses `Authorization: Bearer` tokens, not ambient cookies, so classic cookie CSRF does not apply; Edge Function CORS is restricted to `FRONTEND_URL` | [`supabase.ts`](frontend/src/lib/supabase.ts), [`mydigitalid-auth/index.ts`](database/supabase/functions/mydigitalid-auth/index.ts) |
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

await supabase.rpc("fn_note_password_changed");
```

## 3. Input validation and sanitization

Validation happens at three levels:

1. **Client normalizes input** — email lowercased/trimmed, IC digits-only, names trimmed.
2. **Database constraints** enforce allowed values, lengths, and ranges.
3. **Server-side RPC functions** validate every submitted field before writing.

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

The frontend does not concatenate SQL strings. It calls Supabase/PostgREST with parameters, and RPC
functions receive typed arguments:

```ts
// frontend/src/lib/auth/auth.tsx
const { data: profile } = await supabase
    .from("profiles")
    .select("profile_id, email, role, disp_name, ic, ...")
    .eq("profile_id", userId)
    .maybeSingle();

await supabase.rpc("fn_log_session_event", { p_action: "sign_in" });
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
The app creates short-lived signed URLs for private buckets:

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
// frontend/src/lib/supabase.ts
export async function createSignedUrls(
    bucket: "ticket-photos" | "business-documents",
    paths: string[],
    expiresInSeconds = 3600,
): Promise<Record<string, string>> {
    const unique = Array.from(new Set(paths.filter(Boolean)));
    if (unique.length === 0) return {};
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(unique, expiresInSeconds);
    ...
}
```

## 8. CSRF, CORS, and transport notes

- Supabase Auth uses `Authorization: Bearer <jwt>` headers rather than ambient cookies, so
  traditional cookie-based CSRF does not apply. The trade-off is that the Supabase session token is
  stored in `localStorage`, which is why XSS prevention and dependency hygiene matter.
- The `mydigitalid-auth` Edge Function restricts CORS to `FRONTEND_URL`:

```ts
// database/supabase/functions/mydigitalid-auth/index.ts
const CORS_HEADERS = {
    "Access-Control-Allow-Origin": Deno.env.get("FRONTEND_URL") ?? "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};
```

- Hosted Vercel/Supabase deployments serve over HTTPS. Local Supabase TLS is disabled in
  `config.jsonc` for development; do not treat local HTTP as production transport.

## Security verification / proof checklist

| Proof | What to show |
| --- | --- |
| RLS blocks cross-user access | Sign in as resident A and query resident B's profile/tickets; PostgREST returns no rows |
| Column-grant protection | Attempt to update `profiles.role` or `is_active` from a normal user session; update is rejected |
| Role escalation blocked | Register a user with `role: "S"` in metadata; resulting `PROFILES.ROLE` is still `R` |
| Guest protection | Query private tables as `anon`; access is denied |
| Validation proof | Submit invalid ticket category/length or out-of-range coordinates; RPC raises error and inserts nothing |
| SQLi proof | Send quotes/SQL syntax in search or form fields; values are treated as data, no SQL execution |
| Storage protection | Try reading another user's private ticket photo without admin access; policy denies it |
| Session audit | Sign in/out as a demo user and inspect `audit_logs` for `sign_in` / `sign_out` entries |
| Deactivation proof | Deactivate a user as super admin; their existing session is revoked and access denied |

The database SQL was previously loaded into a clean PostgreSQL 16 instance with Supabase `auth` and
`storage` stand-ins and exercised as guest, resident, admin, and super admin (see
[`database/README.md`](database/README.md)). It has not yet been validated against a hosted Supabase
project, so run the checks above again after deployment.
