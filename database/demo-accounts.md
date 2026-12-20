# Demo accounts

Accounts created by [`supabase/snippets/7-insert-data.sql`](supabase/snippets/7-insert-data.sql)
for testing. They exist only in the local / demo Supabase project. **Never ship these to
production.**

- **Login**: the email address. The frontend calls
  `supabase.auth.signInWithPassword({ email, password })`, so type the full email.
- **Password**: `Mutiara@12345` for every account (meets the policy in `supabase/config.jsonc`:
  8+ characters with lower case, upper case and a digit).
- **Emails are pre-confirmed** (`email_confirmed_at` is set), so no verification mail is sent.
- The seed inserts `auth.users` and `auth.identities` rows directly; `PROFILES.PROFILE_ID` is
  the `auth.users.id`.
- Fixed ids: `a0000000-0000-4000-8000-00000000000N`, where `N` is `1`-`4` (account number below).
- Re-seeding needs an empty database: run `6-truncate-data.sql` first, then `7-insert-data.sql`.

## Role codes

| Code | Role | Frontend `AppUser.role` |
| --- | --- | --- |
| `R` | Resident | `resident` |
| `B` | Business premise owner | `business_premise` |
| `A` | Admin | `admin` |
| `S` | Super admin | `super_admin` |

## Accounts

| # | Email | Password | Role | Display name | IC | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `resident@example.com` | `Mutiara@12345` | R | DEMO RESIDENT | `900101-07-0001` | Owns ticket FB-2041, has a pending business application `BA-DEMO-RESIDENT` |
| 2 | `business@example.com` | `Mutiara@12345` | B | DEMO BUSINESS OWNER | `850505-07-0002` | Owns premise `BP-KOPITIAM` |
| 3 | `admin@example.com` | `Mutiara@12345` | A | DEMO ADMIN | `880808-07-0003` | Content, tickets, review queue, support desk, audit log |
| 4 | `superadmin@example.com` | `Mutiara@12345` | S | DEMO SUPER ADMIN | `800303-07-0004` | Admin rights plus roles and account status |

## Test flows

| Flow | Sign in as | What to do |
| --- | --- | --- |
| Public read | nobody | Closures, announcements, schedule, stations and the shop map load without an account. |
| Guest report | nobody | `rpc('fn_submit_ticket', ...)`, then `rpc('fn_track_ticket', { p_ticket_id })`. |
| Ticket progress | admin | `rpc('fn_add_ticket_update', ...)`. The resident gets a notification. |
| Business upgrade | resident, then admin | Resident submits an application, admin calls `fn_review_application`. The resident becomes `B` and gets a premise. |
| Support desk | business, then admin | `fn_submit_support_request`, then `fn_reply_support_request`. |
| Roles / lock-out | super admin | `fn_set_user_role`, `fn_set_user_active(false)` ends every session of that user at once. |
| RLS check | resident | `select * from tickets` returns only their own rows; `select * from audit_logs` returns nothing. |

## Useful queries

```sql
-- Who is who
select email, role, is_active from profiles order by role, email;

-- What the admin pages show
select * from v_admin_summary;
select * from v_application_queue where status = 'pending';

-- Recent audit trail
select at, actor_label, action, detail from audit_logs order by at desc limit 20;
```
