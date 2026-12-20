# Database scripts

Helper scripts for the SQL files in [`../supabase/snippets/`](../supabase/snippets/).

| Script                     | What it does                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `run-snippets.js`          | Runs the snippet files against a database, in order.                                                                            |
| `build-upload-snippets.js` | Builds `upload-snippets-inline.js`, which you paste into the browser to save the snippets in the Supabase dashboard SQL editor. |
| `upload-letters.js`        | Uploads the announcement letter PDFs in `frontend/src/data/letters` to the `announcement-letters` Storage bucket.              |
| `env.js`                   | Shared `.env` loader used by the scripts.                                                                                       |

## Setup

Requires Node 22 or newer. For hosted targets, `run-snippets.js` also needs the Supabase CLI, logged in (`supabase login`).

```powershell
cd database/scripts
npm install
Copy-Item .env.example .env   # then fill in the values
```

`.env` is gitignored. It holds the targets:

| Variable           | Used for                                            |
| ------------------ | --------------------------------------------------- |
| `LOCAL_DB_URL`          | Postgres URL of the local Supabase stack (`local`).                    |
| `LOCAL_API_URL`         | Storage API URL of the local stack; defaults to `http://127.0.0.1:54351`. |
| `LOCAL_SERVICE_ROLE_KEY`| Local service-role key for `upload-letters.js local` (`supabase status`). |
| `PROD_PROJECT_REF`      | Hosted project ref for `prod`.                                         |
| `PROD_SERVICE_ROLE_KEY` | Hosted service-role key for `upload-letters.js prod`. Keep it secret.  |

## Run the snippets against a database

```powershell
node run-snippets.js local                  # local Supabase stack
node run-snippets.js prod                   # hosted prod project
node run-snippets.js prod --project <ref>   # any hosted project by ref
```

The same targets are available as `npm run db:local` and `npm run db:prod`.

A default run executes `1 -> 2 -> 3.* -> 4.* -> 5.* -> 7 -> 8`.

Use `prod` instead of `local` for a hosted target.

| Option            | Effect                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `--only <list>`   | Only run files whose number starts with these prefixes, e.g. `--only 3,4,5` or `--only 3.1,7`. |
| `--reset`         | Also run `0-reset-all` first (drops the whole `public` schema).                                |
| `--no-seed`       | Skip `7-insert-data` (demo data and demo accounts).                                            |
| `--project <ref>` | Use this hosted project ref instead of the one in `.env` (`prod` only).                       |
| `--db-url <url>`  | Use this Postgres URL instead of `LOCAL_DB_URL` (`local` only).                                |
| `--dry-run`       | List what would run, then exit.                                                                |
| `--yes`           | Skip the confirmation prompt.                                                                  |

Things to know:

- **A default run wipes data.** `1-create-tables` drops and recreates every table. To reapply only procedures, RLS and views, use `--only 3,4,5`.
- **Guards are enabled for you.** `0-reset-all`, `1-create-tables` and `6-truncate-data` need a `SET app.allow_* = 'yes';` line; the script uncomments it in the copy it runs. The files on disk are not changed.
- **Confirmation.** Hosted runs ask you to type the project ref. Local runs ask `y/N` only when a destructive file is included.
- **First failure stops the run.** Files before it stay applied.
- **`7-insert-data` is skipped when sample data already exists.** Its guard also counts leftover `@example.com` logins in `auth.users`, which survive `1-create-tables`. So after a default run on a database that was seeded before, the tables are empty and the seed is skipped.
- **Reloading sample data:** `--only 6,7`. `6-truncate-data` only runs when named in `--only`, and it deletes **every** row in `auth.users`, not just the demo accounts.
- **Demo accounts on prod.** `7-insert-data` is part of the default run; add `--no-seed` if you do not want the demo logins there.

Local runs connect with the `pg` client. Hosted runs go through `supabase db query --remote=<ref>`.

## Upload the announcement letter PDFs

The bucket and its policies are created by `8-storage.sql`, but SQL cannot upload
files. `upload-letters.js` sends each PDF in `frontend/src/data/letters` through the
Storage API with the service-role key, renaming `letter-AN-101.pdf` to `AN-101.pdf`
to match `ANNOUNCEMENTS.LETTER_PATH` in `7-insert-data.sql` (existing files are
overwritten). Run it after `8-storage.sql`:

```powershell
node upload-letters.js local                  # local Supabase stack
node upload-letters.js prod                   # hosted prod project
node upload-letters.js prod --project <ref>   # any hosted project by ref
node upload-letters.js local --dry-run        # list files, upload nothing
```

Also available as `npm run upload:letters:local` and `npm run upload:letters:prod`.

## Save the snippets in the Supabase dashboard

This copies the SQL files into the dashboard's SQL editor as private snippets. It does not execute them.

```powershell
node build-upload-snippets.js               # prod (default); or: <project-ref>
Get-Content -Raw upload-snippets-inline.js | Set-Clipboard
```

Then open `https://supabase.com/dashboard/project/<ref>/sql` while logged in, open DevTools -> Console, paste, and press Enter. Chrome may ask you to type `allow pasting` first.

- Subfolders (`3-procedures`, `4-rls`, `5-views`) become folders in the dashboard.
- Each run replaces snippets: an existing private snippet with the same name is deleted, then the current file is uploaded.
- The pasted script uses the dashboard's internal API, which is not documented and may change.
- `upload-snippets-inline.js` is generated and gitignored. Rebuild it whenever the SQL files change.

## Deploy the user-invitation function

A super admin invites admins or business owners through the `manage-users` Edge Function, because
creating a login for someone else needs the service-role key. Role changes and (de)activation do
not use it: the browser calls the SQL functions `fn_set_user_role` and `fn_set_user_active`.

```powershell
supabase functions deploy manage-users --project-ref <ref>
supabase secrets set FRONTEND_URL=https://<frontend-host> --project-ref <ref>
```

Supabase provides the function with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY`. The configured frontend host must be allowed as a redirect URL in the
Supabase Auth URL configuration.
