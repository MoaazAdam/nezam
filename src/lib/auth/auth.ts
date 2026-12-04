/* eslint-disable no-restricted-imports */
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, RoleType } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { checkAndIncrementRateLimit } from "./rate-limit";

const globalForAuth = globalThis as unknown as { __nezamAuthPrisma?: PrismaClient };

function getAuthPrisma(): PrismaClient {
  if (!globalForAuth.__nezamAuthPrisma) {
    const url = process.env.DATABASE_URL_APP ?? process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL_APP is required for Better Auth.");
    globalForAuth.__nezamAuthPrisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    });
  }
  return globalForAuth.__nezamAuthPrisma;
}

export const authPrisma = getAuthPrisma();

export function createBetterAuth() {
  const env = getEnv();

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_URL,
    trustedOrigins: [env.APP_URL],
    database: prismaAdapter(authPrisma, {
      provider: "postgresql",
    }),
    advanced: {
      database: {
        generateId: false,
      },
      useSecureCookies: env.NODE_ENV === "production",
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days max, idle timeout checked in getAuthContext()
      cookieCache: {
        enabled: false, // Always validate against DB for immediate revocation & MFA rotation
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // Invitation-only
    },
    ...(env.AUTH_GOOGLE_MODE === "google"
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              disableSignUp: true, // Only existing invited users
            },
          },
        }
      : {}),
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            throw new APIError("BAD_REQUEST", {
              message: "Public sign-up is disabled. Accounts are created by invitation only.",
            });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const user = await authPrisma.user.findUnique({
              where: { id: session.userId },
              include: { roles: true },
            });

            if (!user || user.status !== "ACTIVE" || user.archivedAt !== null) {
              throw new APIError("FORBIDDEN", {
                message: "Account is inactive or disabled.",
              });
            }

            if (!user.emailVerified) {
              throw new APIError("FORBIDDEN", {
                message: "Email must be verified before signing in.",
              });
            }

            await checkAndIncrementRateLimit({
              key: `login:user:${user.id}`,
              maxAttempts: 20,
              windowSeconds: 300,
              lockoutSeconds: 300,
            });

            const requiresMandatoryMfa = user.roles.some(
              (r) => r.role === RoleType.ADMIN || r.role === RoleType.SUPERVISOR
            );

            let mfaStatus: "VERIFIED" | "PENDING_CHALLENGE" | "PENDING_SETUP" = "VERIFIED";
            if (user.twoFactorEnabled) {
              mfaStatus = "PENDING_CHALLENGE";
            } else if (requiresMandatoryMfa) {
              mfaStatus = "PENDING_SETUP";
            }

            return {
              data: {
                ...session,
                mfaStatus,
                lastActivityAt: new Date(),
              },
            };
          },
        },
      },
    },
  });
}

let cachedAuth: ReturnType<typeof createBetterAuth> | null = null;

export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = createBetterAuth();
  }
  return cachedAuth;
}
