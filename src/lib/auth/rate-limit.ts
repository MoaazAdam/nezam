import { withDbContext } from "@/lib/db/context";
import { AppError } from "@/lib/errors";

export interface RateLimitOptions {
  key: string;
  maxAttempts: number;
  windowSeconds: number;
  lockoutSeconds?: number;
}

export async function checkAndIncrementRateLimit(opts: RateLimitOptions): Promise<void> {
  const now = new Date();
  const windowCutoff = new Date(now.getTime() - opts.windowSeconds * 1000);

  await withDbContext({ systemJob: true }, async (tx) => {
    const existing = await tx.rateLimitEntry.findUnique({ where: { key: opts.key } });

    if (existing?.lockedUntil && existing.lockedUntil > now) {
      throw new AppError("RATE_LIMITED", "Too many attempts. Please try again later.", {
        retryAfterSeconds: Math.ceil((existing.lockedUntil.getTime() - now.getTime()) / 1000),
      });
    }

    if (!existing || existing.windowStart < windowCutoff) {
      await tx.rateLimitEntry.upsert({
        where: { key: opts.key },
        create: {
          key: opts.key,
          count: 1,
          windowStart: now,
          lockedUntil: null,
        },
        update: {
          count: 1,
          windowStart: now,
          lockedUntil: null,
        },
      });
      return;
    }

    const nextCount = existing.count + 1;
    const lockedUntil =
      nextCount >= opts.maxAttempts && opts.lockoutSeconds
        ? new Date(now.getTime() + opts.lockoutSeconds * 1000)
        : null;

    await tx.rateLimitEntry.update({
      where: { key: opts.key },
      data: {
        count: nextCount,
        lockedUntil,
      },
    });

    if (nextCount > opts.maxAttempts) {
      throw new AppError("RATE_LIMITED", "Too many attempts. Please try again later.", {
        retryAfterSeconds: opts.lockoutSeconds ?? opts.windowSeconds,
      });
    }
  });
}

export async function resetRateLimit(key: string): Promise<void> {
  await withDbContext({ systemJob: true }, async (tx) => {
    await tx.rateLimitEntry.deleteMany({ where: { key } });
  });
}
