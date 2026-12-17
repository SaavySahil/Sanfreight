# Sanfreight Admin Backend

A Flask + SQLAlchemy API backing the admin panel in [`/admin`](../admin). It
serves news articles and job postings — the main Sanfreight Next.js site
(`/src/app/en/news` and `/src/app/en/job-offers`) reads from the public
endpoints of this API server-side.

Ported from an internal Exellar backend and rebranded/rewired for
Sanfreight; the models, routes, and auth flow are otherwise unchanged
(Applications/Content endpoints exist and still work, but nothing on the
Sanfreight site currently reads from them — Articles and Jobs are the two
models actually wired up). The Projects feature (construction-business
portfolio entries) was removed entirely — it had no relevance to a
logistics company.

## Local development

```bash
cd server
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # defaults to a local SQLite DB
python3 run.py                  # http://localhost:5000
```

On first run it auto-creates the database tables and seeds:
- An admin user — `admin@sanfreight.com` / `Admin@123` (**change this
  before deploying anywhere public**)
- A few default `ContentField` rows (homepage tagline, about summary, etc.)

### Seeding existing Sanfreight content

The 4 existing news articles and 2 existing job postings that used to live
only as static files were migrated in with:

```bash
# from the repo root, with this backend running locally
python3 scripts/migrate_legacy_content.py --email admin@sanfreight.com --password Admin@123
```

Re-run the same command with `--api https://your-deployed-backend.example.com`
once you deploy, to seed a fresh production database the same way.

## Deploying

This needs a real host that runs a persistent Python process (Vercel does
not run Flask/SQLAlchemy apps like this) — Render, Railway, Fly.io, or
similar all work. You'll need:

1. **A Postgres database.** Set `DATABASE_URL` to its connection string
   (`postgres://...` or `postgresql://...` — either works, the app
   normalizes it).
2. **Environment variables** on the hosting platform — see `.env.example`
   for the full list. At minimum: `FLASK_ENV=production`, `SECRET_KEY`
   (a long random string — do not reuse the dev default), `DATABASE_URL`.
3. **CORS**: the allow-list in `app/__init__.py` already covers
   `*.vercel.app`, `*.pages.dev`, `*.github.io`, and
   localhost. If Sanfreight ends up on a custom domain outside those, add
   it to the `_ALWAYS_ALLOWED` regex.
4. Point the two clients at the deployed URL:
   - `admin/.env.production` (or the admin panel's Vercel env var)
     `VITE_API_BASE`
   - The main Sanfreight Next.js site's `API_BASE_URL` environment
     variable (Vercel project settings — this repo's own `.env.example`
     documents it)

Production runs on the VPS at `https://sanfreight-admin.leadvio.in`
(SQLite, systemd service `sanfreight-cms`, Nginx same-origin `/api/`).

## CMS upgrade (17 Dec 2026, backend)

Additive only: startup creates new tables (`enquiry`, `revision`, `audit_log`,
`page_view`) and `ALTER TABLE ADD COLUMN`s missing columns on
`article`/`job`/`admin_user`/`job_application`. Existing rows/API shapes keep
working; new fields are extra keys.

Optional env for application/enquiry email alerts (log-only when unset):
`SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`,
`SMTP_TLS` (true), `APPLICATION_ALERT_EMAIL` / `ALERT_EMAIL` /
`ENQUIRY_ALERT_EMAIL`.

Key new endpoints: `GET /api/admin/articles/<id>` + `/api/admin/jobs/<id>`
(full record), trash/restore/permanent + revisions for both,
`POST /api/auth/change-password`, `GET /api/admin/stats`,
`POST /api/enquiries` + admin inbox, `POST /api/track`,
`GET /api/admin/media`, `GET/POST/PATCH/DELETE /api/admin/users` (admin only),
`GET /api/admin/audit-log` (admin only),
`GET /api/admin/applications/export.csv`. Public forms accept a hidden
`website_hp` honeypot field (must stay empty). Errors are JSON
`{"error": "...", "message": "..."}`.

## Market-parity backend (18 Dec 2026)

Additive columns on startup: `admin_user.token_version/totp_secret/totp_enabled`,
`article.image_focal`, `job.image_focal` (JSON `{"x":0-100,"y":0-100}`).

- **Session revoke**: JWT carries `tv`; bumping `token_version` (change-password,
  admin password reset/deactivate/role change, 2FA disable, password reset)
  revokes older tokens. Change-password returns a fresh `token`.
  Query-string JWT auth is removed everywhere.
- **Resume signed link**: `POST /api/admin/applications/<id>/resume-link`
  returns `/api/applications/<id>/resume?sig=&exp=` (HMAC-SHA256, 5 min).
  Header-authed `GET /api/admin/applications/<id>/resume` still works.
- **2FA TOTP** (stdlib RFC 6238): `POST /api/auth/2fa/setup|enable|disable`;
  login with 2FA on and no/invalid code returns `401 {"error":"2fa_required"}`.
  Secret is a plain column, returned only by setup.
- **Forgot password**: `POST /api/auth/forgot-password` always generic 200;
  signed 1h single-use reset token emailed as
  `{ADMIN_BASE_URL}/reset-password?token=` when SMTP is set, inert otherwise.
  `POST /api/auth/reset-password {token,new_password}`.
  Mailer: `app/utils/mailer.py` (`SMTP_HOST/PORT/USER/PASS/FROM/TLS`,
  `ALERT_EMAILS`; legacy `SMTP_PASSWORD`/`ALERT_EMAIL` names still read).
  New application/enquiry alerts go through it (thread, non-blocking).
- **Analytics**: `GET /api/admin/analytics?days=30` (daily series, totals,
  top paths, referrers, per-article by slug) + `/export.csv`.
- **Audit**: `GET /api/admin/audit-log?action=&user=&from=&to=&q=` (admin)
  + `/api/admin/audit-log/export.csv`.
- **Bulk**: `POST /api/admin/articles/bulk`, `/jobs/bulk`
  (`publish|unpublish|trash|restore|delete`), `/applications/bulk`,
  `/enquiries/bulk` (`{ids,action:'status',status}` or `action:'delete'`).
- **Image focal/crop**: upload accepts `focal_x/focal_y` and
  `crop_x/crop_y/crop_width/crop_height` (percent); article/job create+update
  accept `image_focal {x,y}` or `focal_x/focal_y`.
- **Calendar**: `GET /api/admin/calendar?month=YYYY-MM`.
- **Health**: `GET /api/health` public `{status,db,time}`; 500s alert by
  email (throttled 1/10min) when SMTP is configured.
- Tests: `python3 tests_market.py` (temp SQLite, never the prod DB).
