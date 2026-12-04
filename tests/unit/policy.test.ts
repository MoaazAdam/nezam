import { describe, expect, it } from "vitest";
import { RoleType } from "@/generated/prisma/client";
import { assertAreaAccess, canAccessArea } from "@/lib/auth/policy";

describe("Section 8: Central policy matrix", () => {
  const makeActor = (roles: RoleType[]) => ({
    userId: "u-1",
    roles,
    contractIds: ["c-1"],
    clientId: roles.includes(RoleType.CLIENT) ? "cl-1" : null,
  });

  it("grants Admin full access across all areas", () => {
    const admin = makeActor([RoleType.ADMIN]);
    expect(canAccessArea(admin, "admin_system", "write")).toBe(true);
    expect(canAccessArea(admin, "violations", "approve")).toBe(true);
    expect(canAccessArea(admin, "invoices", "write")).toBe(true);
  });

  it("restricts Supervisor from admin_system, invoice writes, and violation approval", () => {
    const sup = makeActor([RoleType.SUPERVISOR]);
    expect(canAccessArea(sup, "clients_contracts", "read")).toBe(true);
    expect(canAccessArea(sup, "clients_contracts", "write")).toBe(false);
    expect(canAccessArea(sup, "violations", "write")).toBe(true);
    expect(canAccessArea(sup, "violations", "approve")).toBe(false);
    expect(canAccessArea(sup, "invoices", "read")).toBe(true);
    expect(canAccessArea(sup, "invoices", "write")).toBe(false);
    expect(() => assertAreaAccess(sup, "admin_system", "read")).toThrow(/not found/i);
  });

  it("restricts Client to read own contracts/invoices and comment on violations", () => {
    const client = makeActor([RoleType.CLIENT]);
    expect(canAccessArea(client, "clients_contracts", "read")).toBe(true);
    expect(canAccessArea(client, "clients_contracts", "write")).toBe(false);
    expect(canAccessArea(client, "violations", "write")).toBe(true);
    expect(canAccessArea(client, "invoices", "read")).toBe(true);
    expect(canAccessArea(client, "invoices", "write")).toBe(false);
  });

  it("restricts Resident and Employee appropriately", () => {
    const resident = makeActor([RoleType.RESIDENT]);
    expect(canAccessArea(resident, "units_requests", "write")).toBe(true);
    expect(canAccessArea(resident, "tasks", "write")).toBe(true);
    expect(canAccessArea(resident, "invoices", "read")).toBe(false);
    expect(canAccessArea(resident, "hr", "read")).toBe(false);

    const emp = makeActor([RoleType.EMPLOYEE]);
    expect(canAccessArea(emp, "hr", "write")).toBe(true);
    expect(canAccessArea(emp, "tasks", "write")).toBe(true);
    expect(canAccessArea(emp, "clients_contracts", "read")).toBe(false);
  });
});
