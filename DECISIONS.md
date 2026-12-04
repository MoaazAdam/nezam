# Architectural & Implementation Decisions (DECISIONS.md)

All key technical choices, assumptions, and scope clarifications are recorded here.

---

## 1. Portfolio Showcase & Fictional Data
- All companies, clients, contracts, employees, residents, documents, and financial amounts are 100% fictional.
- Email addresses use `example.com`; registration/tax IDs and national IDs use obviously fictional values.
- External services (Google OAuth, Cloudinary, SMTP) are implemented as real adapters behind service interfaces, while local execution and verification run in **Demo Mode** (`DEMO_MODE=true`). Real external adapters are documented as unverified without live credentials.

## 2. Private Internal System (No SEO / No Marketing)
- Root `/` routes to sign-in (or dashboard if authenticated).
- No public marketing pages, sitemap, Open Graph, JSON-LD, `hreflang`, canonical SEO metadata, or `llms.txt`.
- One simple bilingual Privacy page is retained (`/[locale]/privacy`).
- `X-Robots-Tag: noindex, nofollow` is sent on all responses, and `robots.txt` disallows all crawlers (`Disallow: /`).
- Lighthouse targets (Performance, Accessibility, Best Practices >= 90) apply to the sign-in page.

## 3. Prisma ORM 7 Configuration
- Pinned `prisma@^7`, `@prisma/client@^7`, and `@prisma/adapter-pg@^7`.
- `prisma.config.ts` loads environment variables explicitly via `import "dotenv/config"` and provides `DATABASE_URL` to Prisma CLI.
- `prisma/schema.prisma` uses `provider = "prisma-client"` with explicit `output = "../src/generated/prisma"` and instantiates `PrismaClient` using `PrismaPg`.

## 4. Next.js 16 `proxy.ts` Request Boundary
- Next.js 16 replaces `middleware.ts` with `src/proxy.ts` (Node.js runtime) for `next-intl` locale negotiation (`/ar` default, `/en`), `X-Robots-Tag: noindex, nofollow`, and security headers.
- `proxy.ts` is **never** the sole authorization check: every service and route handler enforces session, MFA, role, and contract scoping independently.

## 5. Fail-Closed Session `mfaStatus` (2FA across Credential & OAuth)
- `Session` carries `mfaStatus` (`PENDING_CHALLENGE` | `PENDING_SETUP` | `VERIFIED`), defaulting to `PENDING_CHALLENGE`.
- Central `getAuthContext()` fails closed unless `mfaStatus === "VERIFIED"`.
- Both credential sign-in and Google OAuth (real & demo mock) evaluate whether the user has 2FA enabled or holds `ADMIN`/`SUPERVISOR` (mandatory 2FA).
- Completing 2FA setup or TOTP/backup-code challenge rotates the session token and upgrades `mfaStatus` to `VERIFIED`.

## 6. Database Roles & `nezam_backup`
- `nezam_owner`: migration & seed owner.
- `nezam_app`: `NOSUPERUSER NOBYPASSRLS`, constrained by `FORCE ROW LEVEL SECURITY` on all contract-scoped tables, `INSERT`-only on `audit_logs`.
- `nezam_worker`: `NOSUPERUSER NOBYPASSRLS`, `INSERT`-only on `audit_logs`, `pgboss` schema access, sets contract/system context via `withDbContext`.
- `nezam_backup`: read-only (`pg_read_all_data` + `BYPASSRLS`), separate credentials, covered by `ALTER DEFAULT PRIVILEGES` for future tables. `scripts/restore.ts` ensures required roles exist before restoring.

## 7. Local Self-Hosted Fonts & PDF Embedding
- IBM Plex Sans Arabic and IBM Plex Sans `.woff2` files + `OFL.txt` license are stored locally under `public/fonts/` and loaded via `next/font/local` and embedded directly in Playwright PDF HTML templates.

## 8. Cross-Table Absence Exclusion (`employee_absence_periods`)
- To prevent overlapping approved `Leave` and `Secondment` records for the same employee at the database level, `employee_absence_periods` stores one row per approved leave or secondment with an inclusive `daterange(start_date, end_date, '[]')` and an `EXCLUDE USING gist (employee_id WITH =, daterange(start_date, end_date, '[]') WITH &&)` constraint, updated inside the same transaction as approval or cancellation.

## 9. Demo Mode & Secret Validation Guard
- `.env.example` sets `DEMO_MODE=true` and `ALLOW_DEMO_IN_PRODUCTION=false`.
- `NODE_ENV=production` with `DEMO_MODE=true` refuses to start unless `ALLOW_DEMO_IN_PRODUCTION=true`.
- When `DEMO_MODE=false`, mock sign-in is disabled regardless of other flags.
- Default or placeholder secrets (`CHANGE_ME_*`) are always refused in production.
- `npm run setup:env` generates missing random secrets into `.env` without overwriting existing values.

## 10. Native PostgreSQL 17 & Unverified Docker Files
- Local environment runs PostgreSQL 17.12 natively on Windows; `Dockerfile.web`, `Dockerfile.worker`, and `docker-compose.yml` are provided for containerized VPS deployment and marked as unverified (Docker is not installed in the build environment).
