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
| `docs/` | Design documents. |
| `CONTRIBUTING.md` | Branching, commit, and pull request guidelines. |

## Documentation

- [`frontend/README.md`](frontend/README.md) — frontend setup and internals
- [`database/README.md`](database/README.md) — database schema, policies, and modules
- [`database/scripts/README.md`](database/scripts/README.md) — database and storage helper scripts
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to contribute
