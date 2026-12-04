import { RoleType } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";

export type ResourceArea =
  | "clients_contracts"
  | "hr"
  | "units_requests"
  | "tasks"
  | "violations"
  | "invoices"
  | "admin_system";

export type ActionKind =
  | "view"
  | "manage"
  | "view_own"
  | "create_review"
  | "approve"
  | "comment"
  | "update_assigned";

export interface AuthActor {
  userId: string;
  roles: RoleType[];
  contractIds: string[];
  clientId: string | null;
}

export function hasRole(actor: AuthActor, ...roles: RoleType[]): boolean {
  return roles.some((r) => actor.roles.includes(r));
}

export function isAdmin(actor: AuthActor): boolean {
  return hasRole(actor, RoleType.ADMIN);
}

/**
 * Central Section 8 Permissions Matrix.
 * Unauthorised resource access throws NOT_FOUND (404) rather than 403 per Section 4.1.
 */
export function canAccessArea(
  actor: AuthActor,
  area: ResourceArea,
  required: "read" | "write" | "approve" = "read"
): boolean {
  if (isAdmin(actor)) return true;

  switch (area) {
    case "clients_contracts":
      if (required === "read") {
        return hasRole(actor, RoleType.SUPERVISOR, RoleType.CLIENT);
      }
      return false;

    case "hr":
      if (required === "read") {
        return hasRole(actor, RoleType.SUPERVISOR, RoleType.EMPLOYEE, RoleType.CLIENT);
      }
      return hasRole(actor, RoleType.SUPERVISOR, RoleType.EMPLOYEE);

    case "units_requests":
      if (required === "read") {
        return hasRole(
          actor,
          RoleType.SUPERVISOR,
          RoleType.EMPLOYEE,
          RoleType.CLIENT,
          RoleType.RESIDENT
        );
      }
      return hasRole(actor, RoleType.SUPERVISOR, RoleType.EMPLOYEE, RoleType.RESIDENT);

    case "tasks":
      if (required === "read") {
        return hasRole(
          actor,
          RoleType.SUPERVISOR,
          RoleType.EMPLOYEE,
          RoleType.CLIENT,
          RoleType.RESIDENT
        );
      }
      return hasRole(actor, RoleType.SUPERVISOR, RoleType.EMPLOYEE, RoleType.RESIDENT);

    case "violations":
      if (required === "approve") return false; // Admin only
      if (required === "write") {
        return hasRole(actor, RoleType.SUPERVISOR, RoleType.CLIENT); // Client can comment
      }
      return hasRole(actor, RoleType.SUPERVISOR, RoleType.CLIENT);

    case "invoices":
      if (required === "read") {
        return hasRole(actor, RoleType.SUPERVISOR, RoleType.CLIENT);
      }
      return false; // Admin only

    case "admin_system":
      return false; // Admin only
  }
}

export function assertAreaAccess(
  actor: AuthActor,
  area: ResourceArea,
  required: "read" | "write" | "approve" = "read"
): void {
  if (!canAccessArea(actor, area, required)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }
}

export function assertContractScope(actor: AuthActor, contractId: string): void {
  if (isAdmin(actor)) return;
  if (!actor.contractIds.includes(contractId)) {
    throw new AppError("NOT_FOUND", "Resource not found.");
  }
}
