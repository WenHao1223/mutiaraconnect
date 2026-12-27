# MutiaraConnect frontend

React + TypeScript single-page app for MutiaraConnect.

## Prerequisites

- **Node.js 20.19+** (or 22.12+) — required by Vite 8.
- **npm** (bundled with Node.js).

Check your version:

```bash
node -v
npm -v
```

## Getting started

The SPA loads all database, RPC, Storage and Edge Function data through the Node API wrapper in
`../backend`. Start that API first (see the root [`README.md`](../README.md#running-locally)):

```bash
cd ../backend
cp .env.example .env   # set SUPABASE_URL and SUPABASE_ANON_KEY
npm install
npm run dev            # http://localhost:4000
```

Then run these commands from this folder (`frontend/`):

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your local environment file from the example:

   ```bash
   cp .env.example .env
   ```

   Then fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for Supabase Auth and any optional
   keys you need (see [Environment variables](#environment-variables)). Without
   `VITE_GOOGLE_MAPS_API_KEY` the map shows a "no API key" hint, and without `VITE_ORS_API_KEY`
   shop routes are unavailable.

3. Start the dev server:

   ```bash
   npm run dev
   ```

4. Open the printed URL (default <http://localhost:5173>) in your browser.

In local development `VITE_API_URL` can stay empty: the browser calls `/api` and Vite proxies it
to `http://localhost:4000` (override with `VITE_API_PROXY_TARGET` if needed). The dev server
hot-reloads on save. Press `Ctrl+C` to stop it.

## Available scripts

All app scripts run from inside `frontend/`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with HMR. |
| `npm run build` | Type-check (`tsc -b`) then build for production into `dist/`. |
| `npm run preview` | Serve the production build locally to test it. |
| `npm run lint` | Run ESLint over the project. |

To run the test runner (Vitest is installed) once a `test` script is added:

```bash
npx vitest
```

## Environment variables

Create `frontend/.env` (copied from `.env.example`). Vite only exposes variables prefixed with
`VITE_`.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_API_URL` | No (local) / Yes (production) | `/api` | Base URL of the Node API wrapper. Leave empty locally to use the Vite proxy; set to the deployed API base URL (for example `https://api.example.com/api`) in production. |
| `VITE_SUPABASE_URL` | Yes | — | Supabase project URL, used by the browser **only** for Supabase Auth session lifecycle. |
| `VITE_SUPABASE_ANON_KEY` | Yes | — | Supabase anon key for the Auth-only browser client. Never put the service-role key in `VITE_*`. |
| `VITE_GOOGLE_MAPS_API_KEY` | No | — | Google Maps JavaScript API key. Powers the map views and the shop location picker. Enable **Maps JavaScript API** and **Geocoding API** for the key at <https://console.cloud.google.com/google/maps-apis>. |
| `VITE_ANNOUNCEMENTS_EVENT` | No | `mutiaraconnect:announcements-changed` | Name of the custom browser event fired when announcements change, so the navbar bell and announcements page refresh in real time. |
| `VITE_ORS_API_KEY` | No | — | OpenRouteService key (free, <https://openrouteservice.org/dev/#/signup>). Plans driving routes to shops on the map that avoid fully closed roads. Without it the map still works but shows no routes. |
| `VITE_MYDIGITALID_BASE_URL` | No | `https://sso.digital-id.my` | MyDigital ID OIDC base URL. |
| `VITE_MYDIGITALID_REALM` | No | `mydid` | MyDigital ID Keycloak realm. |
| `VITE_MYDIGITALID_CLIENT_ID` | No | — | Public MyDigital ID OIDC client id (client secret stays in the Edge Function). |
| `VITE_MYDIGITALID_DEMO` | No | `false` | Enables the local demo SSO page when paired with `MYDIGITALID_DEMO_MODE=true` on `mydigitalid-auth`; never enable in production. |

`.env` is git-ignored — never commit real keys.

## Browser storage

| Storage | Key | Used for |
| --- | --- | --- |
| `localStorage` | `mutiaraconnect.theme` | Light/dark theme preference, read before first paint by `index.html` and managed in `src/lib/settings/settings.tsx`. |
| `localStorage` | `sb-<project-ref>-auth-token` (library default, derived from the Supabase URL) | Supabase Auth session (access and refresh tokens), persisted by the Auth-only `@supabase/supabase-js` client. Data calls go through the Node API with this JWT as a Bearer token. |
| `localStorage` | `mutiaraconnect.auth.last-activity` | `{ userId, at }` timestamp of the last signed-in user activity. Enforces a 30-minute idle timeout across reloads and tabs; cleared on sign-out. |
| `sessionStorage` | `mutiaraconnect.mydigitalid.pending` | Temporary My Digital ID OAuth state, nonce, redirect URI and return path; removed when the callback completes. |
| Cookies | — | The app does not set any cookies. |

## Demo accounts

The seed accounts are documented in [`database/demo-accounts.md`](../database/demo-accounts.md).
Sign in with the full email address and password; the seed password is `Mutiara@12345` for all
four local/demo accounts (stored as a bcrypt hash by Supabase Auth). Never ship these accounts to
production.

| Role | Email |
| --- | --- |
| Resident | `resident@example.com` |
| Business owner | `business@example.com` |
| Admin | `admin@example.com` |
| Super admin | `superadmin@example.com` |

## Project structure

```text
.
├─ public/              Static assets served as-is
├─ src/
│  ├─ assets/           Imported images and styles
│  ├─ components/
│  │  ├─ admin/         Admin & super-admin dashboard widgets
│  │  ├─ auth/          Route guards (RequireRole) and auth layout
│  │  ├─ business/      Business-facing components
│  │  ├─ custom/        Shared app-specific components
│  │  ├─ navbar/        Navigation bar and profile menu
│  │  ├─ tickets/       Ticket reporting UI
│  │  └─ ui/            shadcn/ui primitives (button, input, ...)
│  ├─ data/             Seed JSON (users, tickets, closures, schedule, announcements)
│  ├─ hooks/            Reusable React hooks
│  ├─ lib/              API client + Auth-only Supabase client + feature services/maps/settings
│  ├─ pages/            Route-level pages
│  ├─ types/            Shared TypeScript types
│  └─ routes.tsx        Single source of truth for URLs and navigation
├─ .env.example         Template for local environment variables
├─ components.json      shadcn/ui configuration
└─ vite.config.ts       Vite config (dev server, @ alias, plugins, /api proxy)
```

The API wrapper is a sibling project in [`../backend/`](../backend). It is the only code that
queries Supabase tables/views, calls RPCs, accesses Storage or invokes Edge Functions.

## Tech stack

- **React 19** + **TypeScript**
- **Vite 8** for dev server and builds
- **React Router 7** for routing
- **Tailwind CSS 4** + **shadcn/ui** (Radix primitives) for styling
- **Recharts** for dashboard charts
- **@vis.gl/react-google-maps** for maps
- **react-hook-form** + **zod-style** validation for forms
- **Vitest** for tests

## Notes for contributors

- Import from the source root with the `@/` alias (e.g. `import { PATHS } from "@/routes"`), not
  long relative paths.
- Add or change URLs in `src/routes.tsx` only; use the exported `PATHS` everywhere else.
- Keep browser-storage access inside `src/lib/*`; components should not read `localStorage`
  directly.
- All data access goes through [`src/lib/api.ts`](src/lib/api.ts) domain endpoints. Do not add direct
  Supabase `.from()`, `.rpc()`, `.storage` or `functions.invoke` calls to the frontend; add or adjust
  a route in the Node API wrapper instead.
- Signed-in sessions time out after 30 minutes without activity (`src/lib/auth/idle.ts`, wired into
  `AuthProvider`). Timeout signs out through Supabase, records a `sign_out` audit event, clears the
  activity timestamp and shows a warning toast; an already-idle restored session is rejected on load.

See [`CONTRIBUTING.md`](../CONTRIBUTING.md) for branching, commit, and pull request guidelines.
