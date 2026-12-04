-- ============================================================================
-- Nezam (نظام) - Neon PostgreSQL 17 Role & Extension Setup (Idempotent)
--
-- Run this ONCE as your Neon database owner role (e.g. neondb_owner)
-- BEFORE running `npx prisma migrate deploy` and `npm run db:seed`.
--
-- IMPORTANT: Replace the 3 placeholder passwords below before running!
-- ============================================================================

-- 1. Create least-privilege roles (idempotent)
--    Note: btree_gist and pgboss schema are created by `prisma migrate deploy`
--    so the database remains empty for Prisma's initial migration check (avoids P3005).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_app') THEN
    CREATE ROLE nezam_app WITH LOGIN PASSWORD 'Nezam_app.175' NOSUPERUSER NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_worker') THEN
    CREATE ROLE nezam_worker WITH LOGIN PASSWORD 'Nezam_worker.175' NOSUPERUSER NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_backup') THEN
    CREATE ROLE nezam_backup WITH LOGIN PASSWORD 'Nezam_backup.175' NOSUPERUSER BYPASSRLS;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    -- On managed Postgres where BYPASSRLS cannot be granted, create nezam_backup without BYPASSRLS
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_backup') THEN
      CREATE ROLE nezam_backup WITH LOGIN PASSWORD 'Nezam_backup.175' NOSUPERUSER;
    END IF;
END $$;

-- 2. Grant database & schema permissions
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO nezam_app, nezam_worker, nezam_backup', current_database());
  EXECUTE format('GRANT CREATE ON DATABASE %I TO nezam_worker', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO nezam_app, nezam_worker, nezam_backup;

-- 3. Default privileges for tables/sequences created by future migrations
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nezam_app, nezam_worker;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nezam_app, nezam_worker;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON TABLES TO nezam_backup;

-- 4. Optional read-all role for pg_dump backups (best-effort on managed Postgres)
DO $$
BEGIN
  GRANT pg_read_all_data TO nezam_backup;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping GRANT pg_read_all_data (managed Postgres restriction); table-level SELECT grants apply.';
END $$;

-- 5. If tables already exist (e.g. re-running after migrations), re-apply exact grants
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nezam_app, nezam_worker;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nezam_app, nezam_worker;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO nezam_backup;
  END IF;

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM nezam_app, nezam_worker;
    GRANT SELECT, INSERT ON TABLE "audit_logs" TO nezam_app, nezam_worker;
  END IF;
END $$;
