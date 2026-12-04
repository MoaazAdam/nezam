import { describe, expect, it } from "vitest";
import { validateEnv } from "@/env";

const validHex = "a".repeat(64);

const baseEnv = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  DEMO_MODE: "true",
  ALLOW_DEMO_IN_PRODUCTION: "false",
  STORAGE_MODE: "local",
  MAIL_MODE: "outbox",
  AUTH_GOOGLE_MODE: "mock",
  DATABASE_URL: "postgresql://nezam_owner:secret1@localhost:5432/nezam",
  DATABASE_URL_APP: "postgresql://nezam_app:secret2@localhost:5432/nezam",
  DATABASE_URL_WORKER: "postgresql://nezam_worker:secret3@localhost:5432/nezam",
  DATABASE_URL_BACKUP: "postgresql://nezam_backup:secret4@localhost:5432/nezam",
  BETTER_AUTH_SECRET: "x".repeat(40),
  FIELD_ENCRYPTION_KEY: validHex,
  BLIND_INDEX_KEY: validHex,
  BACKUP_ENCRYPTION_KEY: validHex,
};

describe("Environment & Demo Mode validation", () => {
  it("allows DEMO_MODE=true in development", () => {
    const parsed = validateEnv(baseEnv);
    expect(parsed.DEMO_MODE).toBe(true);
  });

  it("refuses DEMO_MODE=true in production unless ALLOW_DEMO_IN_PRODUCTION=true", () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: "production",
        DEMO_MODE: "true",
        ALLOW_DEMO_IN_PRODUCTION: "false",
      })
    ).toThrow(/ALLOW_DEMO_IN_PRODUCTION/);
  });

  it("allows DEMO_MODE=true in production when ALLOW_DEMO_IN_PRODUCTION=true", () => {
    const parsed = validateEnv({
      ...baseEnv,
      NODE_ENV: "production",
      DEMO_MODE: "true",
      ALLOW_DEMO_IN_PRODUCTION: "true",
    });
    expect(parsed.DEMO_MODE).toBe(true);
    expect(parsed.ALLOW_DEMO_IN_PRODUCTION).toBe(true);
  });

  it("refuses AUTH_GOOGLE_MODE=mock when DEMO_MODE=false", () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        DEMO_MODE: "false",
        AUTH_GOOGLE_MODE: "mock",
      })
    ).toThrow(/AUTH_GOOGLE_MODE=mock/);
  });

  it("always refuses placeholder secrets in production even with ALLOW_DEMO_IN_PRODUCTION=true", () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: "production",
        ALLOW_DEMO_IN_PRODUCTION: "true",
        BETTER_AUTH_SECRET: "CHANGE_ME_GENERATE_RANDOM_32_BYTE_HEX",
      })
    ).toThrow(/placeholder/i);
  });

  it("allows Vercel web-only env with only DATABASE_URL_APP set", () => {
    const { DATABASE_URL: _d, DATABASE_URL_WORKER: _w, DATABASE_URL_BACKUP: _b, BACKUP_ENCRYPTION_KEY: _k, ...webOnly } = baseEnv;
    void _d;
    void _w;
    void _b;
    void _k;
    const parsed = validateEnv({
      ...webOnly,
      NODE_ENV: "production",
      ALLOW_DEMO_IN_PRODUCTION: "true",
    });
    expect(parsed.DATABASE_URL_APP).toBe(baseEnv.DATABASE_URL_APP);
  });
});
