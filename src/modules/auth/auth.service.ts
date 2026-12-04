import crypto from "node:crypto";
import { cookies } from "next/headers";
import { Locale, MfaStatus, RoleType, UserStatus } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { encryptField, decryptField } from "@/lib/crypto/fields";
import {
  AuthenticatedContext,
  createAppSession,
  rotateSessionAsVerified,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/context";
import { checkAndIncrementRateLimit, resetRateLimit } from "@/lib/auth/rate-limit";
import { assertAreaAccess } from "@/lib/auth/policy";
import {
  buildTotpUri,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from "@/lib/auth/totp";
import { recordAudit } from "@/modules/audit/audit.service";
import { hashPassword, verifyPassword } from "./password";

export async function signInWithPassword(params: {
  email: string;
  password: string;
  ipAddress: string | null;
  userAgent: string | null;
}): Promise<{ mfaStatus: MfaStatus; userId: string }> {
  const email = params.email.trim().toLowerCase();
  const rateKey = `login:email:${email}:${params.ipAddress ?? "unknown"}`;

  await checkAndIncrementRateLimit({
    key: rateKey,
    maxAttempts: 5,
    windowSeconds: 300,
    lockoutSeconds: 600,
  });

  const user = await withDbContext({ systemJob: true }, async (tx) => {
    return tx.user.findUnique({
      where: { email },
      include: { accounts: true },
    });
  });

  const credentialAccount = user?.accounts.find((a) => a.providerId === "credential");
  if (!user || !credentialAccount?.password) {
    throw new AppError("UNAUTHORIZED", "Invalid email or password.");
  }

  const valid = await verifyPassword(params.password, credentialAccount.password);
  if (!valid) {
    throw new AppError("UNAUTHORIZED", "Invalid email or password.");
  }

  if (user.status !== UserStatus.ACTIVE || user.archivedAt !== null || !user.emailVerified) {
    throw new AppError("UNAUTHORIZED", "Account is inactive or not verified.");
  }

  await resetRateLimit(rateKey);

  const session = await createAppSession({
    userId: user.id,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await withDbContext({ systemJob: true }, async (tx) => {
    await recordAudit(tx, {
      actorId: user.id,
      action: "LOGIN_PASSWORD",
      entityType: "Session",
      ipAddress: params.ipAddress,
      after: { mfaStatus: session.mfaStatus },
    });
  });

  return { mfaStatus: session.mfaStatus, userId: user.id };
}

export async function signInWithMockGoogle(params: {
  email: string;
  ipAddress: string | null;
  userAgent: string | null;
}): Promise<{ mfaStatus: MfaStatus; userId: string }> {
  const env = getEnv();
  if (!env.DEMO_MODE || env.AUTH_GOOGLE_MODE !== "mock") {
    throw new AppError("NOT_FOUND", "Mock Google sign-in is disabled.");
  }

  const email = params.email.trim().toLowerCase();
  const user = await withDbContext({ systemJob: true }, async (tx) => {
    return tx.user.findUnique({ where: { email } });
  });

  if (!user || user.status !== UserStatus.ACTIVE || user.archivedAt !== null || !user.emailVerified) {
    throw new AppError("UNAUTHORIZED", "Only invited active demo users can sign in.");
  }

  // Creates session with fail-closed mfaStatus (2FA still required!)
  const session = await createAppSession({
    userId: user.id,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await withDbContext({ systemJob: true }, async (tx) => {
    await recordAudit(tx, {
      actorId: user.id,
      action: "LOGIN_MOCK_GOOGLE",
      entityType: "Session",
      ipAddress: params.ipAddress,
      after: { mfaStatus: session.mfaStatus },
    });
  });

  return { mfaStatus: session.mfaStatus, userId: user.id };
}

export async function beginMfaSetup(ctx: AuthenticatedContext): Promise<{
  secret: string;
  otpauthUri: string;
  backupCodes: string[];
}> {
  const secret = generateTotpSecret();
  const backupCodes = generateBackupCodes(8);
  const hashedBackupCodes = backupCodes.map(hashBackupCode);

  await withDbContext({ systemJob: true }, async (tx) => {
    await tx.twoFactor.deleteMany({ where: { userId: ctx.userId } });
    await tx.twoFactor.create({
      data: {
        userId: ctx.userId,
        secret: encryptField(secret),
        backupCodes: JSON.stringify(hashedBackupCodes),
      },
    });
  });

  return {
    secret,
    otpauthUri: buildTotpUri({ secret, email: ctx.email }),
    backupCodes,
  };
}

export async function confirmMfaSetup(ctx: AuthenticatedContext, code: string): Promise<void> {
  const twoFactor = await withDbContext({ systemJob: true }, async (tx) => {
    return tx.twoFactor.findFirst({ where: { userId: ctx.userId } });
  });

  if (!twoFactor) {
    throw new AppError("VALIDATION_ERROR", "MFA setup has not been initiated.");
  }

  const secret = decryptField(twoFactor.secret);
  if (!verifyTotpCode(secret, code)) {
    throw new AppError("VALIDATION_ERROR", "Invalid verification code.");
  }

  await withDbContext({ systemJob: true }, async (tx) => {
    await tx.user.update({
      where: { id: ctx.userId },
      data: { twoFactorEnabled: true },
    });
    await recordAudit(tx, {
      actorId: ctx.userId,
      action: "MFA_ENABLED",
      entityType: "User",
      entityId: ctx.userId,
      ipAddress: ctx.ipAddress,
    });
  });

  await rotateSessionAsVerified(ctx.sessionId);
}

export async function verifyMfaChallenge(ctx: AuthenticatedContext, code: string): Promise<void> {
  await checkAndIncrementRateLimit({
    key: `mfa:user:${ctx.userId}`,
    maxAttempts: 6,
    windowSeconds: 300,
    lockoutSeconds: 300,
  });

  const twoFactor = await withDbContext({ systemJob: true }, async (tx) => {
    return tx.twoFactor.findFirst({ where: { userId: ctx.userId } });
  });

  if (!twoFactor) {
    throw new AppError("MFA_SETUP_REQUIRED", "Two-factor setup is required.");
  }

  const secret = decryptField(twoFactor.secret);
  let verified = verifyTotpCode(secret, code);

  if (!verified) {
    const hashes: string[] = JSON.parse(twoFactor.backupCodes);
    const candidateHash = hashBackupCode(code);
    const idx = hashes.indexOf(candidateHash);
    if (idx !== -1) {
      hashes.splice(idx, 1);
      await withDbContext({ systemJob: true }, async (tx) => {
        await tx.twoFactor.update({
          where: { id: twoFactor.id },
          data: { backupCodes: JSON.stringify(hashes) },
        });
      });
      verified = true;
    }
  }

  if (!verified) {
    throw new AppError("UNAUTHORIZED", "Invalid two-factor authentication code.");
  }

  await resetRateLimit(`mfa:user:${ctx.userId}`);
  await rotateSessionAsVerified(ctx.sessionId);

  await withDbContext({ systemJob: true }, async (tx) => {
    await recordAudit(tx, {
      actorId: ctx.userId,
      action: "MFA_VERIFIED",
      entityType: "Session",
      entityId: ctx.sessionId,
      ipAddress: ctx.ipAddress,
    });
  });
}

export async function signOutSession(ctx: AuthenticatedContext): Promise<void> {
  await withDbContext({ systemJob: true }, async (tx) => {
    await tx.session.deleteMany({ where: { id: ctx.sessionId } });
    await recordAudit(tx, {
      actorId: ctx.userId,
      action: "LOGOUT",
      entityType: "Session",
      entityId: ctx.sessionId,
      ipAddress: ctx.ipAddress,
    });
  });

  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete("better-auth.session_token");
}

export async function listActiveSessions(ctx: AuthenticatedContext) {
  return withDbContext({ systemJob: true }, async (tx) => {
    return tx.session.findMany({
      where: { userId: ctx.userId, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        mfaStatus: true,
        lastActivityAt: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { lastActivityAt: "desc" },
    });
  });
}

export async function revokeSession(ctx: AuthenticatedContext, targetSessionId: string): Promise<void> {
  await withDbContext({ systemJob: true }, async (tx) => {
    const target = await tx.session.findUnique({ where: { id: targetSessionId } });
    if (!target || target.userId !== ctx.userId) {
      throw new AppError("NOT_FOUND", "Session not found.");
    }
    await tx.session.delete({ where: { id: targetSessionId } });
    await recordAudit(tx, {
      actorId: ctx.userId,
      action: "SESSION_REVOKED",
      entityType: "Session",
      entityId: targetSessionId,
      ipAddress: ctx.ipAddress,
    });
  });
}

export async function createInvitation(
  actor: AuthenticatedContext,
  input: {
    email: string;
    name: string;
    nameAr?: string;
    roles: RoleType[];
    contractIds?: string[];
    clientId?: string | null;
    locale?: Locale;
  }
): Promise<{ invitationId: string; token: string; expiresAt: Date }> {
  assertAreaAccess(actor, "admin_system", "write");

  const email = input.email.trim().toLowerCase();
  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

  const invitation = await withDbContext({ isAdmin: true, userId: actor.userId }, async (tx) => {
    const existingUser = await tx.user.findUnique({ where: { email } });
    if (existingUser && existingUser.status === UserStatus.ACTIVE) {
      throw new AppError("DUPLICATE_RECORD", "An active user with this email already exists.");
    }

    const created = await tx.invitation.create({
      data: {
        email,
        name: input.name,
        nameAr: input.nameAr ?? null,
        roles: input.roles,
        contractIds: input.contractIds ?? [],
        clientId: input.clientId ?? null,
        tokenHash,
        expiresAt,
        createdById: actor.userId,
      },
    });

    const inviteUrl = `${getEnv().APP_URL}/${input.locale ?? "ar"}/invite/${rawToken}`;
    await tx.emailOutbox.create({
      data: {
        toEmail: email,
        locale: input.locale ?? Locale.ar,
        subject: input.locale === "en" ? "You are invited to Nezam" : "دعوة للانضمام إلى نظام",
        htmlBody: `<p>Accept your invitation: <a href="${inviteUrl}">${inviteUrl}</a></p>`,
        textBody: `Accept your invitation: ${inviteUrl}`,
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "INVITATION_CREATED",
      entityType: "Invitation",
      entityId: created.id,
      ipAddress: actor.ipAddress,
      after: { email, roles: input.roles, contractIds: input.contractIds ?? [] },
    });

    return created;
  });

  return { invitationId: invitation.id, token: rawToken, expiresAt };
}

export async function acceptInvitation(params: {
  token: string;
  password: string;
  name?: string;
}): Promise<{ userId: string; email: string }> {
  const tokenHash = crypto.createHash("sha256").update(params.token).digest("hex");
  const passwordHash = await hashPassword(params.password);

  return withDbContext({ systemJob: true }, async (tx) => {
    const invitation = await tx.invitation.findUnique({ where: { tokenHash } });
    if (!invitation || invitation.acceptedAt || invitation.expiresAt < new Date()) {
      throw new AppError("VALIDATION_ERROR", "Invitation is invalid or expired.");
    }

    const user = await tx.user.upsert({
      where: { email: invitation.email },
      create: {
        email: invitation.email,
        name: params.name?.trim() || invitation.name,
        nameAr: invitation.nameAr,
        emailVerified: true,
        status: UserStatus.ACTIVE,
        clientId: invitation.clientId,
      },
      update: {
        name: params.name?.trim() || invitation.name,
        emailVerified: true,
        status: UserStatus.ACTIVE,
        clientId: invitation.clientId,
        archivedAt: null,
      },
    });

    await tx.account.upsert({
      where: {
        providerId_accountId: { providerId: "credential", accountId: user.id },
      },
      create: {
        userId: user.id,
        providerId: "credential",
        accountId: user.id,
        password: passwordHash,
      },
      update: { password: passwordHash },
    });

    await tx.userRole.deleteMany({ where: { userId: user.id } });
    if (invitation.roles.length > 0) {
      await tx.userRole.createMany({
        data: invitation.roles.map((role) => ({ userId: user.id, role })),
      });
    }

    await tx.contractMembership.deleteMany({ where: { userId: user.id } });
    if (invitation.contractIds.length > 0) {
      const membershipRole = invitation.roles.includes(RoleType.SUPERVISOR)
        ? RoleType.SUPERVISOR
        : invitation.roles[0] ?? RoleType.EMPLOYEE;
      await tx.contractMembership.createMany({
        data: invitation.contractIds.map((contractId) => ({
          userId: user.id,
          contractId,
          role: membershipRole,
        })),
      });
    }

    await tx.invitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });

    await recordAudit(tx, {
      actorId: user.id,
      action: "INVITATION_ACCEPTED",
      entityType: "User",
      entityId: user.id,
      after: { email: user.email, roles: invitation.roles },
    });

    return { userId: user.id, email: user.email };
  });
}

/**
 * BR-26: The last active Admin cannot be removed or demoted.
 */
export async function updateUserRoles(
  actor: AuthenticatedContext,
  targetUserId: string,
  newRoles: RoleType[]
): Promise<void> {
  assertAreaAccess(actor, "admin_system", "write");

  await withDbContext({ isAdmin: true, userId: actor.userId }, async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      include: { roles: true },
    });

    if (!target) {
      throw new AppError("NOT_FOUND", "User not found.");
    }

    const hadAdmin = target.roles.some((r) => r.role === RoleType.ADMIN);
    const willHaveAdmin = newRoles.includes(RoleType.ADMIN);

    if (hadAdmin && !willHaveAdmin) {
      const otherActiveAdmins = await tx.user.count({
        where: {
          id: { not: targetUserId },
          status: UserStatus.ACTIVE,
          archivedAt: null,
          roles: { some: { role: RoleType.ADMIN } },
        },
      });
      if (otherActiveAdmins === 0) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-26: The last active Admin cannot be demoted or removed."
        );
      }
    }

    const beforeRoles = target.roles.map((r) => r.role);
    await tx.userRole.deleteMany({ where: { userId: targetUserId } });
    if (newRoles.length > 0) {
      await tx.userRole.createMany({
        data: newRoles.map((role) => ({ userId: targetUserId, role })),
      });
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "USER_ROLES_UPDATED",
      entityType: "User",
      entityId: targetUserId,
      ipAddress: actor.ipAddress,
      before: { roles: beforeRoles },
      after: { roles: newRoles },
    });
  });
}

/**
 * BR-25 & BR-26: Deactivating a user preserves history and cannot remove last active Admin.
 */
export async function deactivateUser(
  actor: AuthenticatedContext,
  targetUserId: string
): Promise<void> {
  assertAreaAccess(actor, "admin_system", "write");

  await withDbContext({ isAdmin: true, userId: actor.userId }, async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      include: { roles: true },
    });
    if (!target) {
      throw new AppError("NOT_FOUND", "User not found.");
    }

    if (target.roles.some((r) => r.role === RoleType.ADMIN)) {
      const otherActiveAdmins = await tx.user.count({
        where: {
          id: { not: targetUserId },
          status: UserStatus.ACTIVE,
          archivedAt: null,
          roles: { some: { role: RoleType.ADMIN } },
        },
      });
      if (otherActiveAdmins === 0) {
        throw new AppError(
          "BUSINESS_RULE_VIOLATION",
          "BR-26: The last active Admin cannot be deactivated."
        );
      }
    }

    await tx.user.update({
      where: { id: targetUserId },
      data: { status: UserStatus.DISABLED },
    });
    await tx.session.deleteMany({ where: { userId: targetUserId } });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "USER_DEACTIVATED",
      entityType: "User",
      entityId: targetUserId,
      ipAddress: actor.ipAddress,
      before: { status: target.status },
      after: { status: UserStatus.DISABLED },
    });
  });
}
