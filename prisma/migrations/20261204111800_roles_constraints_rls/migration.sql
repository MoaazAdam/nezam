-- Ensure btree_gist is available
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================================
-- 1. Least-privilege role grants (guarded for portability)
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_app') THEN
    GRANT USAGE ON SCHEMA public TO nezam_app, nezam_worker, nezam_backup;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nezam_app, nezam_worker;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM nezam_app, nezam_worker;
    GRANT SELECT, INSERT ON TABLE "audit_logs" TO nezam_app, nezam_worker;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nezam_app, nezam_worker;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO nezam_backup;

    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO nezam_backup;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nezam_app, nezam_worker;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO nezam_app, nezam_worker;
  END IF;
END $$;

-- ============================================================================
-- 2. Exclusion constraints (Section 5)
-- ============================================================================

-- No overlapping active assignments for one position
ALTER TABLE "position_assignments"
  ADD CONSTRAINT "excl_position_active_assignment"
  EXCLUDE USING gist (
    "positionId" WITH =,
    daterange("startDate", COALESCE("endDate", 'infinity'::date), '[]') WITH &&
  )
  WHERE ("status" = 'ACTIVE');

-- No overlapping active primary assignments for one employee
ALTER TABLE "position_assignments"
  ADD CONSTRAINT "excl_employee_primary_assignment"
  EXCLUDE USING gist (
    "employeeId" WITH =,
    daterange("startDate", COALESCE("endDate", 'infinity'::date), '[]') WITH &&
  )
  WHERE ("isPrimary" = true AND "status" = 'ACTIVE');

-- No overlapping active allocations for one unit
ALTER TABLE "allocations"
  ADD CONSTRAINT "excl_unit_active_allocation"
  EXCLUDE USING gist (
    "unitId" WITH =,
    daterange("startDate", COALESCE("endDate", 'infinity'::date), '[]') WITH &&
  )
  WHERE ("status" = 'ACTIVE');

-- No overlapping active allocations for one resident
ALTER TABLE "allocations"
  ADD CONSTRAINT "excl_resident_active_allocation"
  EXCLUDE USING gist (
    "residentUserId" WITH =,
    daterange("startDate", COALESCE("endDate", 'infinity'::date), '[]') WITH &&
  )
  WHERE ("status" = 'ACTIVE');

-- No overlapping approved leave/secondment for one employee (inclusive range)
ALTER TABLE "employee_absence_periods"
  ADD CONSTRAINT "excl_employee_absence_period"
  EXCLUDE USING gist (
    "employeeId" WITH =,
    daterange("startDate", "endDate", '[]') WITH &&
  );

-- ============================================================================
-- 3. Partial unique indexes (Section 5)
-- ============================================================================

-- One open application per person, unit group and request type
CREATE UNIQUE INDEX "uq_requests_one_open_per_person_group_type"
  ON "requests" ("requesterId", "unitGroupId", "type")
  WHERE "status" IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'WAITLISTED', 'OFFERED')
    AND "unitGroupId" IS NOT NULL
    AND "archivedAt" IS NULL;

-- One non-cancelled invoice per contract billing period
CREATE UNIQUE INDEX "uq_invoices_one_active_per_period"
  ON "invoices" ("contractId", "periodStart", "periodEnd")
  WHERE "status" <> 'CANCELLED'
    AND "archivedAt" IS NULL;

-- Unique invoice number when assigned (drafts have NULL)
CREATE UNIQUE INDEX "uq_invoices_number_not_null"
  ON "invoices" ("number")
  WHERE "number" IS NOT NULL;

-- ============================================================================
-- 4. Row-Level Security (Section 4.1)
-- ============================================================================

CREATE OR REPLACE FUNCTION app_is_privileged() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT
    COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
    OR COALESCE(current_setting('app.system_job', true), 'false') = 'true';
$$;

CREATE OR REPLACE FUNCTION app_has_contract(cid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT
    app_is_privileged()
    OR (
      cid IS NOT NULL
      AND cid = ANY(
        COALESCE(
          string_to_array(NULLIF(current_setting('app.contract_ids', true), ''), ',')::uuid[],
          ARRAY[]::uuid[]
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION app_is_client(clid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT
    clid IS NOT NULL
    AND NULLIF(current_setting('app.client_id', true), '') IS NOT NULL
    AND clid = NULLIF(current_setting('app.client_id', true), '')::uuid;
$$;

-- Contracts
ALTER TABLE "contracts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contracts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "rls_contracts_policy" ON "contracts"
  USING (app_has_contract("id") OR app_is_client("clientId"))
  WITH CHECK (app_has_contract("id"));

-- Clients
ALTER TABLE "clients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "clients" FORCE ROW LEVEL SECURITY;
CREATE POLICY "rls_clients_policy" ON "clients"
  USING (
    app_is_privileged()
    OR app_is_client("id")
    OR EXISTS (
      SELECT 1 FROM "contracts" c
      WHERE c."clientId" = "clients"."id" AND app_has_contract(c."id")
    )
  )
  WITH CHECK (app_is_privileged());

-- Client contacts
ALTER TABLE "client_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_contacts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "rls_client_contacts_policy" ON "client_contacts"
  USING (
    app_is_privileged()
    OR app_is_client("clientId")
    OR EXISTS (
      SELECT 1 FROM "contracts" c
      WHERE c."clientId" = "client_contacts"."clientId" AND app_has_contract(c."id")
    )
  )
  WITH CHECK (app_is_privileged());

-- Documents
ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY "rls_documents_policy" ON "documents"
  USING (
    app_is_privileged()
    OR ("contractId" IS NOT NULL AND app_has_contract("contractId"))
    OR ("clientId" IS NOT NULL AND app_is_client("clientId"))
  )
  WITH CHECK (
    app_is_privileged()
    OR ("contractId" IS NOT NULL AND app_has_contract("contractId"))
  );

-- Notifications
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY "rls_notifications_policy" ON "notifications"
  USING (
    app_is_privileged()
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
    OR ("contractId" IS NOT NULL AND app_has_contract("contractId"))
  )
  WITH CHECK (
    app_is_privileged()
    OR ("contractId" IS NOT NULL AND app_has_contract("contractId"))
  );

-- Standard contractId-scoped tables
DO $$
DECLARE
  tbl text;
  contract_tables text[] := ARRAY[
    'contract_clauses',
    'contract_memberships',
    'positions',
    'employees',
    'position_assignments',
    'attendances',
    'leave_balances',
    'leaves',
    'secondments',
    'employee_absence_periods',
    'overtimes',
    'transfers',
    'unit_groups',
    'units',
    'assets',
    'allocations',
    'handover_inspections',
    'requests',
    'eligibility_rules',
    'eligibility_checks',
    'waiting_list_entries',
    'unit_offers',
    'approval_steps',
    'decisions',
    'tasks',
    'task_events',
    'clause_measurements',
    'violations',
    'violation_comments',
    'deduction_applications',
    'invoices',
    'invoice_lines',
    'credit_notes',
    'payments'
  ];
BEGIN
  FOREACH tbl IN ARRAY contract_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (app_has_contract("contractId")) WITH CHECK (app_has_contract("contractId"));',
      'rls_' || tbl || '_policy',
      tbl
    );
  END LOOP;
END $$;
