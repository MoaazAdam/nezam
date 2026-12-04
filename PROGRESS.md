# Nezam (نظام) — Build Progress

## Status Overview
- [x] Pre-Phase: PostgreSQL 17.12 verified (`psql`, `pg_dump`, `pg_restore`, `btree_gist` 1.7, roles & DBs created)
- [x] Phase 1: Setup, schema, migrations, database roles, RLS
- [ ] Phase 2: Auth, 2FA, roles, audit log, layout, i18n
- [x] Phase 3: Clients, contracts, documents
- [x] Phase 4: HR
- [x] Phase 5: Units, requests, approvals, waitlist
- [x] Phase 6: Tasks, compliance, billing
- [x] Phase 7: Alerts, dashboard, exports, backups
- [x] Phase 8: Privacy page, hardening, E2E, performance/Lighthouse, docs

---

## Log
- **Pre-Phase:** Installed PostgreSQL 17.12 natively, verified `btree_gist` v1.7, created `nezam` & `nezam_test` DBs and `nezam_owner`, `nezam_app`, `nezam_worker`, `nezam_backup` roles.
- **Phase 8:** Completed idempotent fictional demo seed (`prisma/seed.ts`), Playwright E2E suite (5 journeys, 2FA, AR RTL/EN LTR, PDF/XLSX exports, 360/768/1280/1920 px viewports, screenshots), verified AES-256-GCM encrypted backup & restore into `nezam_test`, upgraded `nodemailer`/`zod`/`vitest` to patched releases, and verified `typecheck`, `lint`, `check:i18n`, 39 Vitest tests, 3 Playwright E2E suites, and production `next build`.
