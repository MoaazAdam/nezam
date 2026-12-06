# Nezam — نظام

**Live Demo:** https://nezam-management.vercel.app

A bilingual (Arabic RTL default / English LTR) **Client, Contract, HR, Asset/Unit, Request, Task, Compliance, and Invoice Management System** built with Next.js 16 (App Router), TypeScript (strict), PostgreSQL 17+, Prisma ORM 7, Better Auth, `pg-boss`, Playwright, and ExcelJS.

> **Portfolio Showcase Notice:** All companies, clients, contracts, employees, residents, documents, and financial amounts in this repository and its demo seed are **100% fictional**. All demo accounts use `@example.com` addresses and fictional ID/tax numbers.

---

## Screenshots (Demo Mode)

### Desktop

| Sign-In | Dashboard |
| :---: | :---: |
| ![Desktop Sign-In](./docs/screenshots/desktop-login.png) | ![Desktop Dashboard](./docs/screenshots/desktop-dashboard.png) |

| Invoices & Payments | Units & Assets |
| :---: | :---: |
| ![Desktop Invoices & Payments](./docs/screenshots/desktop-invoices.png) | ![Desktop Units & Assets](./docs/screenshots/desktop-units.png) |

### Mobile

| Sign-In | Dashboard | Contracts |
| :---: | :---: | :---: |
| ![Mobile Sign-In](./docs/screenshots/mobile-login.png) | ![Mobile Dashboard](./docs/screenshots/mobile-dashboard.png) | ![Mobile Contracts](./docs/screenshots/mobile-contracts.png) |

---

## Architecture Overview

```mermaid
flowchart LR
  UI["Next.js 16 App Router UI (/ar, /en)"] --> API["/api/v1 Route Handlers & Server Components"]
  API --> Services["Service Layer (Business Rules & Policy)"]
  Services --> DBContext["withDbContext() + set_config()"]
  DBContext --> PG[("PostgreSQL 17 + FORCE RLS")]
  Worker["pg-boss Worker (Alerts, Mail, Exports, Backups)"] --> DBContext
  Worker --> Storage["Private Storage (Local Demo / Cloudinary)"]
  Worker --> Mail["Mailer (EmailOutbox Demo / Nodemailer SMTP)"]
```

### Entity-Relationship Overview

```mermaid
erDiagram
  User ||--o{ UserRole : has
  User ||--o{ ContractMembership : scoped_to
  Client ||--o{ Contract : owns
  Contract ||--o{ ContractClause : defines
  Contract ||--o{ Position : funds
  Contract ||--o{ UnitGroup : contains
  Contract ||--o{ Violation : incurs
  Contract ||--o{ Invoice : bills
  Employee ||--o{ PositionAssignment : fills
  UnitGroup ||--o{ Unit : groups
  Unit ||--o{ Allocation : houses
  Request ||--o{ ApprovalStep : routes
  Request ||--o{ Decision : records
  Violation ||--o{ DeductionApplication : deducts
  Invoice ||--o{ Payment : settles
```

---

## Prerequisites (Native Windows / Linux)

- **Node.js 24 LTS**
- **PostgreSQL 17+** (`psql`, `pg_dump`, `pg_restore`, `btree_gist` extension)
- **Playwright Chromium** (`npx playwright install chromium` for PDF export & E2E tests)

---

## Clean-Clone Setup (Native PostgreSQL 17 — Verified)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure `.env`:**
   - Copy `.env.example` to `.env` and set your PostgreSQL 17 role connection strings (`DATABASE_URL`, `DATABASE_URL_APP`, `DATABASE_URL_WORKER`, `DATABASE_URL_BACKUP`, `TEST_DATABASE_URL`, `TEST_DATABASE_URL_APP`).
   - Run the secret generator (never overwrites existing values):
     ```bash
     npm run setup:env
     ```
3. **Generate Prisma 7 client & run migrations:**
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   ```
4. **Seed fictional demo data:**
   ```bash
   npm run db:seed
   ```
5. **Run web & worker:**
   ```bash
   npm run dev
   npm run dev:worker
   ```

### Docker Compose Setup (Unverified)

`Dockerfile.web`, `Dockerfile.worker`, and `docker-compose.yml` are included for containerized VPS deployment. They are **unverified** in this build environment because Docker is not installed locally.

---

## Demo Accounts & Fixed Demo-Only TOTP Secrets

All seeded accounts share the demo password **`NezamDemo#2026`**:

| Role | Email | 2FA Required | Fixed Demo TOTP Secret (Base32) |
|---|---|---|---|
| **Admin** | `admin@example.com` | Yes | `JBSWY3DPEHPK3PXP` |
| **Supervisor 1** | `supervisor1@example.com` | Yes | `KRSXG5CTMVRXEZLU` |
| **Supervisor 2** | `supervisor2@example.com` | Yes | `KRSXG5CTMVRXEZLU` |
| **Employee** | `employee1@example.com` | Optional | — |
| **Client** | `client1@example.com` | Optional | — |
| **Resident** | `resident1@example.com` | Optional | — |

In Demo Mode (`DEMO_MODE=true`), you can also use the **Demo Sign-In with Google** buttons on the login page. **2FA is still strictly enforced** after mock Google sign-in.

---

## Environment Variables Reference

See [.env.example](./.env.example) for all variables and inline comments:
- `DEMO_MODE`: Enables local private storage, `EmailOutbox` viewer, and mock Google sign-in.
- `ALLOW_DEMO_IN_PRODUCTION`: Must be `"true"` if running a `NODE_ENV=production` build in Demo Mode; otherwise startup is refused. Default/placeholder secrets are always refused in production.
- `STORAGE_MODE`: `local` (default) | `cloudinary`.
- `MAIL_MODE`: `outbox` (default) | `smtp`.
- `AUTH_GOOGLE_MODE`: `mock` (default, requires `DEMO_MODE=true`) | `google`.

---

## External Service Adapters (Unverified Without Live Credentials)

Real production adapters are implemented for:
- **Google OAuth:** Configure `AUTH_GOOGLE_MODE=google`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET`. Callback URL: `<APP_URL>/api/auth/callback/google`.
- **Cloudinary Private Storage:** Configure `STORAGE_MODE=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`. Ensure **PDF and ZIP files delivery** is enabled in Cloudinary Security Settings so authenticated PDF uploads/downloads succeed.
- **Nodemailer SMTP:** Configure `MAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
  - **Demo & Reserved Email Guard:** `isDemoOrReservedEmail()` in [`src/lib/mail/mailer.ts`](./src/lib/mail/mailer.ts) (tested in [`tests/unit/mailer.test.ts`](./tests/unit/mailer.test.ts)) blocks real SMTP delivery to `@example.com`, `example.org`, `example.net`, `localhost`, and RFC 2606/6761 reserved TLDs (`.example`, `.test`, `.invalid`, `.localhost`), marking them skipped in `EmailOutbox`.
- **Crawler & Privacy Controls:** [`src/app/robots.ts`](./src/app/robots.ts) disallows search indexing (`Disallow: /`) for the private enterprise app, and `src/app/[locale]/privacy` provides the localized privacy notice page.

> **Note:** These external adapters were not tested against live Google, Cloudinary, or SMTP accounts because no external credentials were provided.

---

## Running Tests & Quality Checks

```bash
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint + no direct PrismaClient import rule
npm run check:i18n   # Verifies 100% key parity between messages/ar.json and messages/en.json
npm test             # Vitest unit, integration, RLS isolation, and BR-01..BR-27 tests
npm run test:e2e     # Playwright Chromium E2E tests (5 journeys, 2FA, AR/EN, 4 viewports)
```

---

## Backup & Restore

- **Create AES-256-GCM encrypted backup** (runs as read-only `nezam_backup` role):
  ```bash
  npm run backup
  ```
- **Restore encrypted backup** into a target database (auto-creates `btree_gist` and required roles first):
  ```bash
  npm run restore -- ./backups/<file>.dump.enc "postgresql://postgres:PASS@localhost:5432/nezam_restored"
  ```
- For off-site disaster recovery, sync `./backups/*.enc` and `./storage/private` (or Cloudinary bucket) to an off-site encrypted volume.

---

## Free Deployment (Vercel + Neon + Cloudinary + GitHub Actions)

Nezam can be deployed at **$0/month** using free tiers:

- **Vercel (Free):** Hosts the Next.js web app and `/api/v1` route handlers (`build` runs `prisma generate && next build`). PDF export requests queue an `ExportJob` in PostgreSQL rather than running Playwright on Vercel.
- **Neon (Free PostgreSQL 17):** Hosts the database with `btree_gist` and `FORCE RLS`.
  - **Setup order:**
    1. Run [`scripts/neon-setup.sql`](./scripts/neon-setup.sql) as the Neon owner role (after replacing the 3 placeholder passwords).
    2. Run `npx prisma migrate deploy` using the **direct** (non-pooled) `DATABASE_URL`.
    3. Run `npm run db:seed` using the **direct** `DATABASE_URL`.
  - **Pooled vs. Direct URL:** `withDbContext()` uses transaction-local `set_config(..., true)` inside `$transaction`, so `DATABASE_URL_APP` on Vercel can safely use Neon's **pooled** connection string. Migrations, seeding, and `DATABASE_URL_WORKER` (`pg-boss`) must use the **direct** (non-pooled) connection string.
  - **Free-tier caveats:** Neon free compute auto-suspends after idle periods (so the first request after idle may take a couple of seconds to wake) and has monthly compute-hours and storage quotas.
- **Cloudinary (Free):** Private file storage (`STORAGE_MODE=cloudinary`). Enable **PDF and ZIP files delivery** in Cloudinary Security Settings.
- **SMTP Provider (Brevo / Resend / Gmail App Password):** Real email delivery (`MAIL_MODE=smtp`) processed by the worker.
- **GitHub Actions (Scheduled Worker):** Runs `.github/workflows/worker.yml` (`npm run worker:once`) every 5 minutes to process pending alerts, SMTP emails, and Playwright PDF exports, then exits cleanly so Neon can auto-suspend.
  - **Quotas & caveats:** GitHub Actions is free for **public** repositories; **private** repositories share a monthly free-minutes quota (and 5-minute cron runs can consume it quickly). Scheduled workflows may be delayed by a few minutes under load and are automatically disabled by GitHub after **60 days of repository inactivity** (push a commit or manually re-enable in the Actions tab).
  - **Backups:** `worker:once` intentionally skips `pg_dump` backups; use Neon's built-in point-in-time restore on the free tier (or run `npm run backup` locally/self-hosted).

### Environment Variables by Target

| Variable | Vercel | GitHub Actions Secrets | Local / CLI Only | Notes |
|---|---|---|---|---|
| `NODE_ENV` | `production` (auto) | `production` (workflow) | `development` | |
| `APP_URL` | `https://<project>.vercel.app` | Secret | `http://localhost:3000` | Must match deployment URL |
| `DEMO_MODE` / `ALLOW_DEMO_IN_PRODUCTION` | `"true"` / `"true"` | `"true"` (workflow) | `"true"` / `"false"` | Showcase demo mode |
| `STORAGE_MODE` | `cloudinary` | `cloudinary` (workflow) | `local` | |
| `MAIL_MODE` | `smtp` | `smtp` (workflow) | `outbox` | |
| `AUTH_GOOGLE_MODE` | `mock` (or `google`) | `mock` (workflow) | `mock` | |
| `DATABASE_URL` | — | — | **Direct** owner URL | Only for `prisma migrate deploy` & `db:seed` |
| `DATABASE_URL_APP` | **Pooled** `nezam_app` URL | — | `nezam_app` URL | Transaction-local RLS (`set_config(..., true)`) |
| `DATABASE_URL_WORKER` | — | **Direct** `nezam_worker` URL | `nezam_worker` URL | Required by `pg-boss` |
| `DATABASE_URL_BACKUP` | — | — | `nezam_backup` URL | Local/self-hosted `pg_dump` only |
| `BETTER_AUTH_SECRET` | Secret (32+ chars) | Secret | `.env` | Session signing |
| `FIELD_ENCRYPTION_KEY` | Secret (64 hex) | Secret (64 hex) | `.env` | AES-256-GCM field encryption |
| `BLIND_INDEX_KEY` | Secret (64 hex) | Secret (64 hex) | `.env` | HMAC-SHA256 blind index |
| `BACKUP_ENCRYPTION_KEY` | — | — | `.env` | Local/self-hosted backups only |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | Secrets | Secrets | Optional | Required when `STORAGE_MODE=cloudinary` |
| `SMTP_HOST` / `_PORT` / `_SECURE` / `_USER` / `_PASS` / `_FROM` | — | Secrets | Optional | Required when `MAIL_MODE=smtp` |

---

## Production Deployment (HTTPS — Self-Hosted VPS)

Deploy `web` and `worker` behind a TLS-terminating reverse proxy (Nginx / Caddy) on a VPS with `NODE_ENV=production`, `DEMO_MODE=false`, `APP_URL=https://your-domain.example`, and unique 64-hex-character cryptographic keys.

---

## User Guides & API Specification

- OpenAPI 3.1 Specification: [docs/openapi.yaml](./docs/openapi.yaml)
- Arabic User Guides: [docs/guides/ar/README.md](./docs/guides/ar/README.md)
- English User Guides: [docs/guides/en/README.md](./docs/guides/en/README.md)

---

## Troubleshooting

- **`DEMO_MODE=true` refused in production:** Set `ALLOW_DEMO_IN_PRODUCTION=true` for local production build testing, or set `DEMO_MODE=false` with real credentials.
- **PostgreSQL `permission denied` on `audit_logs`:** By design, `nezam_app` and `nezam_worker` only have `SELECT` and `INSERT` on `audit_logs` (append-only).
- **PowerShell `npm.ps1` execution policy error:** Run `npm.cmd` instead of `npm` in PowerShell.
