import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { MfaStatus, RoleType } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";
import { AuthActor } from "./policy";

export const SESSION_COOKIE_NAME = "nezam.session_token";

export interface AuthenticatedContext extends AuthActor {
  sessionId: string;
  email: string;
  name: string;
  nameAr: string | null;
  locale: "ar" | "en";
  twoFactorEnabled: boolean;
  mfaStatus: MfaStatus;
  isAdmin: boolean;
  ipAddress: string | null;
}

export async function extractSessionToken(): Promise<string | null> {
  const cookieStore = await cookies();
  const customToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (customToken) return customToken;

  // Fallback to Better Auth's signed cookie format (token.sig) if present
  const baCookie =
    cookieStore.get("better-auth.session_token")?.value ??
    cookieStore.get("__Secure-better-auth.session_token")?.value;
  if (!baCookie) return null;
  const dotIdx = baCookie.indexOf(".");
  return dotIdx > 0 ? baCookie.slice(0, dotIdx) : baCookie;
}

export async function getRequestIp(): Promise<string | null> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
  return h.get("x-real-ip");
}

async function resolveSession(allowPendingMfa: boolean): Promise<AuthenticatedContext | null> {
  const token = await extractSessionToken();
  if (!token) return null;

  const env = getEnv();
  const now = new Date();
  const idleCutoff = new Date(now.getTime() - env.SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000);

  const session = await withDbContext({ systemJob: true }, async (tx) => {
    const foundSession = await tx.session.findUnique({
      where: { token },
    });
    if (!foundSession) return null;

    const user = await tx.user.findUnique({
      where: { id: foundSession.userId },
    });
    if (!user) return null;

    const userRoles = await tx.userRole.findMany({
      where: { userId: user.id },
    });
    const contractMemberships = await tx.contractMembership.findMany({
      where: { userId: user.id },
    });

    const found = {
      ...foundSession,
      user: {
        ...user,
        roles: userRoles,
        contractMemberships,
      },
    };

    if (!found) return null;

    if (found.expiresAt <= now || found.lastActivityAt < idleCutoff) {
      await tx.session.deleteMany({ where: { id: found.id } });
      return null;
    }

    if (found.user.status !== "ACTIVE" || found.user.archivedAt !== null) {
      return null;
    }

    // Touch lastActivityAt if older than 60s
    if (now.getTime() - found.lastActivityAt.getTime() > 60_000) {
      await tx.session.update({
        where: { id: found.id },
        data: { lastActivityAt: now },
      });
    }

    return found;
  });

  if (!session) return null;

  const roles = session.user.roles.map((r) => r.role);
  const requiresMandatoryMfa =
    roles.includes(RoleType.ADMIN) || roles.includes(RoleType.SUPERVISOR);

  // Fail-closed: if user has 2FA enabled or holds Admin/Supervisor, mfaStatus MUST be VERIFIED
  if (!allowPendingMfa) {
    if (session.mfaStatus !== MfaStatus.VERIFIED) {
      return null;
    }
    if ((session.user.twoFactorEnabled || requiresMandatoryMfa) && session.mfaStatus !== MfaStatus.VERIFIED) {
      return null;
    }
  }

  const isAdminFlag = roles.includes(RoleType.ADMIN);
  const contractIds = Array.from(
    new Set(session.user.contractMemberships.map((m) => m.contractId))
  );

  return {
    sessionId: session.id,
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    nameAr: session.user.nameAr,
    locale: session.user.locale,
    twoFactorEnabled: session.user.twoFactorEnabled,
    mfaStatus: session.mfaStatus,
    roles,
    contractIds,
    clientId: session.user.clientId,
    isAdmin: isAdminFlag,
    ipAddress: await getRequestIp(),
  };
}

/**
 * Returns authenticated context ONLY when session is valid AND MFA is VERIFIED.
 * Fails closed on any pending MFA state.
 */
export async function getAuthContext(): Promise<AuthenticatedContext | null> {
  return resolveSession(false);
}

export async function requireAuthContext(): Promise<AuthenticatedContext> {
  const token = await extractSessionToken();
  if (!token) {
    throw new AppError("UNAUTHORIZED", "Authentication required.");
  }

  const pending = await resolveSession(true);
  if (!pending) {
    throw new AppError("UNAUTHORIZED", "Session expired or invalid.");
  }

  if (pending.mfaStatus === MfaStatus.PENDING_SETUP) {
    throw new AppError("MFA_SETUP_REQUIRED", "Two-factor authentication setup is required.");
  }
  if (pending.mfaStatus === MfaStatus.PENDING_CHALLENGE) {
    throw new AppError("MFA_REQUIRED", "Two-factor authentication verification is required.");
  }

  return pending;
}

/**
 * Server-Component safe guard: redirects to login or two-factor instead of throwing AppError.
 */
export async function requirePageAuth(locale = "ar"): Promise<AuthenticatedContext> {
  const verified = await getAuthContext();
  if (verified) return verified;

  let pending: AuthenticatedContext | null = null;
  try {
    pending = await requirePendingMfaContext();
  } catch {
    redirect(`/${locale}/login`);
  }

  if (pending.mfaStatus !== MfaStatus.VERIFIED) {
    redirect(`/${locale}/two-factor`);
  }
  redirect(`/${locale}/login`);
}

export async function requirePendingMfaContext(): Promise<AuthenticatedContext> {
  const ctx = await resolveSession(true);
  if (!ctx) {
    throw new AppError("UNAUTHORIZED", "Authentication required.");
  }
  return ctx;
}

/**
 * Create a new DB session with fail-closed mfaStatus and set HTTP-only cookie.
 */
export async function createAppSession(params: {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
}): Promise<{ token: string; mfaStatus: MfaStatus; expiresAt: Date }> {
  const env = getEnv();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const mfaStatus = await withDbContext({ systemJob: true }, async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: params.userId },
      include: { roles: true },
    });

    if (!user || user.status !== "ACTIVE" || user.archivedAt !== null || !user.emailVerified) {
      throw new AppError("UNAUTHORIZED", "Account is not active.");
    }

    const requiresMandatoryMfa = user.roles.some(
      (r) => r.role === RoleType.ADMIN || r.role === RoleType.SUPERVISOR
    );

    let initialMfa: MfaStatus = MfaStatus.VERIFIED;
    if (user.twoFactorEnabled) {
      initialMfa = MfaStatus.PENDING_CHALLENGE;
    } else if (requiresMandatoryMfa) {
      initialMfa = MfaStatus.PENDING_SETUP;
    }

    await tx.session.create({
      data: {
        userId: user.id,
        token,
        expiresAt,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        mfaStatus: initialMfa,
        lastActivityAt: new Date(),
      },
    });

    return initialMfa;
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production" && env.APP_URL.startsWith("https://"),
    path: "/",
    expires: expiresAt,
  });

  return { token, mfaStatus, expiresAt };
}

/**
 * Rotate session token after 2FA verification/setup and upgrade mfaStatus to VERIFIED.
 */
export async function rotateSessionAsVerified(sessionId: string): Promise<string> {
  const env = getEnv();
  const newToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await withDbContext({ systemJob: true }, async (tx) => {
    await tx.session.update({
      where: { id: sessionId },
      data: {
        token: newToken,
        mfaStatus: MfaStatus.VERIFIED,
        lastActivityAt: new Date(),
        expiresAt,
      },
    });
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, newToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production" && env.APP_URL.startsWith("https://"),
    path: "/",
    expires: expiresAt,
  });

  return newToken;
}
