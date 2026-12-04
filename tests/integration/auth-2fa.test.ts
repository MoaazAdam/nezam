import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MfaStatus, RoleType, UserStatus } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { generateTotpCode } from "@/lib/auth/totp";
import { encryptField } from "@/lib/crypto/fields";
import { redactSensitiveData } from "@/modules/audit/audit.service";

// Mock next/headers cookies & headers for server service tests
const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name)! } : undefined),
    set: (name: string, val: string) => cookieJar.set(name, val),
    delete: (name: string) => cookieJar.delete(name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "127.0.0.1" }),
}));

// Ensure tests hit nezam_test
process.env.DATABASE_URL_APP = process.env.TEST_DATABASE_URL_APP ?? process.env.DATABASE_URL_APP;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

import {
  confirmMfaSetup,
  beginMfaSetup,
  deactivateUser,
  signInWithMockGoogle,
  signInWithPassword,
  updateUserRoles,
  verifyMfaChallenge,
} from "@/modules/auth/auth.service";
import { getAuthContext, requireAuthContext, SESSION_COOKIE_NAME } from "@/lib/auth/context";
import { hashPassword } from "@/modules/auth/password";

let ownerClient: PrismaClient;
const adminId = "10000000-0000-4000-8000-000000000001";
const supId = "10000000-0000-4000-8000-000000000002";

describe("Phase 2: Fail-closed 2FA (password + mock Google), BR-26, and audit redaction", () => {
  beforeAll(async () => {
    ownerClient = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });

    await ownerClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_admin', 'true', true), set_config('app.system_job', 'true', true)`;
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE audit_logs, sessions, two_factors, accounts, user_roles, users, rate_limit_entries CASCADE
      `);

      const pw = await hashPassword("StrongPass#2026");
      const totpSecret = "JBSWY3DPEHPK3PXP";

      await tx.user.create({
        data: {
          id: adminId,
          name: "Admin Test",
          email: "admin-auth@example.com",
          emailVerified: true,
          status: UserStatus.ACTIVE,
          twoFactorEnabled: true,
        },
      });
      await tx.userRole.create({ data: { userId: adminId, role: RoleType.ADMIN } });
      await tx.account.create({
        data: {
          userId: adminId,
          providerId: "credential",
          accountId: adminId,
          password: pw,
        },
      });
      await tx.twoFactor.create({
        data: {
          userId: adminId,
          secret: encryptField(totpSecret),
          backupCodes: JSON.stringify([]),
        },
      });

      // Supervisor without 2FA yet -> must land in PENDING_SETUP
      await tx.user.create({
        data: {
          id: supId,
          name: "Supervisor Test",
          email: "sup-auth@example.com",
          emailVerified: true,
          status: UserStatus.ACTIVE,
          twoFactorEnabled: false,
        },
      });
      await tx.userRole.create({ data: { userId: supId, role: RoleType.SUPERVISOR } });
      await tx.account.create({
        data: {
          userId: supId,
          providerId: "credential",
          accountId: supId,
          password: pw,
        },
      });
    });
  });

  afterAll(async () => {
    await ownerClient?.$disconnect();
  });

  it("blocks access until 2FA is verified after password login AND rotates session token", async () => {
    cookieJar.clear();
    const res = await signInWithPassword({
      email: "admin-auth@example.com",
      password: "StrongPass#2026",
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
    });

    expect(res.mfaStatus).toBe(MfaStatus.PENDING_CHALLENGE);
    const preToken = cookieJar.get(SESSION_COOKIE_NAME);
    expect(preToken).toBeTruthy();

    // Central guard fails closed before TOTP verification
    expect(await getAuthContext()).toBeNull();
    await expect(requireAuthContext()).rejects.toThrow(/two-factor/i);

    // Verify TOTP
    const code = generateTotpCode("JBSWY3DPEHPK3PXP");
    const pendingCtx = {
      sessionId: (await ownerClient.session.findUniqueOrThrow({ where: { token: preToken! } })).id,
      userId: adminId,
      email: "admin-auth@example.com",
      name: "Admin Test",
      nameAr: null,
      locale: "ar" as const,
      twoFactorEnabled: true,
      mfaStatus: MfaStatus.PENDING_CHALLENGE,
      roles: [RoleType.ADMIN],
      contractIds: [],
      clientId: null,
      isAdmin: true,
      ipAddress: "127.0.0.1",
    };
    await verifyMfaChallenge(pendingCtx, code);

    const postToken = cookieJar.get(SESSION_COOKIE_NAME);
    expect(postToken).toBeTruthy();
    expect(postToken).not.toBe(preToken); // Session rotated!

    const verifiedCtx = await getAuthContext();
    expect(verifiedCtx?.userId).toBe(adminId);
  });

  it("enforces 2FA after mock Google sign-in as well (no OAuth 2FA bypass)", async () => {
    cookieJar.clear();
    const res = await signInWithMockGoogle({
      email: "admin-auth@example.com",
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
    });

    expect(res.mfaStatus).toBe(MfaStatus.PENDING_CHALLENGE);
    expect(await getAuthContext()).toBeNull();
  });

  it("requires Supervisor without 2FA to complete PENDING_SETUP before access", async () => {
    cookieJar.clear();
    const res = await signInWithMockGoogle({
      email: "sup-auth@example.com",
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
    });

    expect(res.mfaStatus).toBe(MfaStatus.PENDING_SETUP);
    expect(await getAuthContext()).toBeNull();

    const preToken = cookieJar.get(SESSION_COOKIE_NAME)!;
    const sessionRow = await ownerClient.session.findUniqueOrThrow({ where: { token: preToken } });
    const pendingCtx = {
      sessionId: sessionRow.id,
      userId: supId,
      email: "sup-auth@example.com",
      name: "Supervisor Test",
      nameAr: null,
      locale: "ar" as const,
      twoFactorEnabled: false,
      mfaStatus: MfaStatus.PENDING_SETUP,
      roles: [RoleType.SUPERVISOR],
      contractIds: [],
      clientId: null,
      isAdmin: false,
      ipAddress: "127.0.0.1",
    };

    const setup = await beginMfaSetup(pendingCtx);
    const code = generateTotpCode(setup.secret);
    await confirmMfaSetup(pendingCtx, code);

    const verifiedCtx = await getAuthContext();
    expect(verifiedCtx?.userId).toBe(supId);
    expect(verifiedCtx?.twoFactorEnabled).toBe(true);
  });

  it("BR-26: refuses to demote or deactivate the last active Admin", async () => {
    const adminCtx = {
      sessionId: "s-1",
      userId: adminId,
      email: "admin-auth@example.com",
      name: "Admin Test",
      nameAr: null,
      locale: "ar" as const,
      twoFactorEnabled: true,
      mfaStatus: MfaStatus.VERIFIED,
      roles: [RoleType.ADMIN],
      contractIds: [],
      clientId: null,
      isAdmin: true,
      ipAddress: "127.0.0.1",
    };

    await expect(updateUserRoles(adminCtx, adminId, [RoleType.SUPERVISOR])).rejects.toThrow(/BR-26/);
    await expect(deactivateUser(adminCtx, adminId)).rejects.toThrow(/BR-26/);
  });

  it("redacts sensitive fields in audit logs", () => {
    const redacted = redactSensitiveData({
      name: "Tariq",
      password: "secret",
      nationalId: "29001011234567",
      nested: { iban: "EG380019000500000000263180002", safe: "ok" },
    }) as Record<string, unknown>;

    expect(redacted.name).toBe("Tariq");
    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.nationalId).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).iban).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).safe).toBe("ok");
  });
});
