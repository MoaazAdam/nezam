-- Grant nezam_worker schema creation & pgboss ownership so pg-boss can initialize its queue tables
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_worker') THEN
    EXECUTE format('GRANT CREATE ON DATABASE %I TO nezam_worker', current_database());
    CREATE SCHEMA IF NOT EXISTS pgboss;
    GRANT ALL ON SCHEMA pgboss TO nezam_worker;
  END IF;
END $$;
