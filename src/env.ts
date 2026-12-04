import { z } from "zod";

const booleanString = (defaultVal: boolean) =>
  z
    .enum(["true", "false"])
    .default(defaultVal ? "true" : "false")
    .transform((v) => v === "true");

const hexKey64 = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "Must be a 64-character hex string (32 bytes)");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DEMO_MODE: booleanString(true),
  ALLOW_DEMO_IN_PRODUCTION: booleanString(false),
  STORAGE_MODE: z.enum(["local", "cloudinary"]).default("local"),
  MAIL_MODE: z.enum(["outbox", "smtp"]).default("outbox"),
  AUTH_GOOGLE_MODE: z.enum(["mock", "google"]).default("mock"),

  DATABASE_URL: z.string().default(""),
  DATABASE_URL_APP: z.string().default(""),
  DATABASE_URL_WORKER: z.string().default(""),
  DATABASE_URL_BACKUP: z.string().default(""),
  TEST_DATABASE_URL: z.string().optional(),
  TEST_DATABASE_URL_APP: z.string().optional(),

  BETTER_AUTH_SECRET: z.string().min(32),
  FIELD_ENCRYPTION_KEY: hexKey64,
  BLIND_INDEX_KEY: hexKey64,
  BACKUP_ENCRYPTION_KEY: z.union([hexKey64, z.literal("")]).default(""),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),

  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),

  CLOUDINARY_CLOUD_NAME: z.string().default(""),
  CLOUDINARY_API_KEY: z.string().default(""),
  CLOUDINARY_API_SECRET: z.string().default(""),
  LOCAL_STORAGE_DIR: z.string().default("./storage/private"),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(50).default(10),

  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: booleanString(false),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default("Nezam System <no-reply@example.com>"),

  DEFAULT_LOCALE: z.enum(["ar", "en"]).default("ar"),
  DEFAULT_CURRENCY: z.string().length(3).default("EGP"),
  DEFAULT_VAT_RATE: z.string().regex(/^\d+(\.\d{1,4})?$/).default("0.14"),
  DEFAULT_TIMEZONE: z.string().default("Africa/Cairo"),
  DEFAULT_WEEKEND_DAYS: z.string().default("5,6"),
  DEFAULT_RETIREMENT_AGE: z.coerce.number().int().min(45).max(80).default(60),

  BACKUP_DIR: z.string().default("./backups"),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  BACKUP_CRON: z.string().default("0 2 * * *"),
  PG_BIN_DIR: z.string().default(""),
});

export type AppEnv = z.infer<typeof envSchema>;

const PLACEHOLDER_PATTERNS = ["CHANGE_ME", "placeholder", "default_secret", "example_secret"];

function containsPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_PATTERNS.some((p) => lower.includes(p.toLowerCase()));
}

export function validateEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = envSchema.parse(raw);

  if (!parsed.DATABASE_URL && !parsed.DATABASE_URL_APP && !parsed.DATABASE_URL_WORKER) {
    throw new Error("At least one of DATABASE_URL_APP, DATABASE_URL_WORKER, or DATABASE_URL is required.");
  }

  if (parsed.NODE_ENV === "production") {
    if (parsed.DEMO_MODE && !parsed.ALLOW_DEMO_IN_PRODUCTION) {
      throw new Error(
        "Refusing to start in production with DEMO_MODE=true unless ALLOW_DEMO_IN_PRODUCTION=true."
      );
    }

    const secretFields = [
      ["BETTER_AUTH_SECRET", parsed.BETTER_AUTH_SECRET],
      ["FIELD_ENCRYPTION_KEY", parsed.FIELD_ENCRYPTION_KEY],
      ["BLIND_INDEX_KEY", parsed.BLIND_INDEX_KEY],
      ["BACKUP_ENCRYPTION_KEY", parsed.BACKUP_ENCRYPTION_KEY],
      ["DATABASE_URL", parsed.DATABASE_URL],
      ["DATABASE_URL_APP", parsed.DATABASE_URL_APP],
      ["DATABASE_URL_WORKER", parsed.DATABASE_URL_WORKER],
      ["DATABASE_URL_BACKUP", parsed.DATABASE_URL_BACKUP],
    ] as const;

    for (const [name, val] of secretFields) {
      if (val && containsPlaceholder(val)) {
        throw new Error(`Refusing to start in production with placeholder value in ${name}.`);
      }
    }
  }

  if (parsed.AUTH_GOOGLE_MODE === "mock" && !parsed.DEMO_MODE) {
    throw new Error("AUTH_GOOGLE_MODE=mock is only permitted when DEMO_MODE=true.");
  }

  if (parsed.AUTH_GOOGLE_MODE === "google" && (!parsed.GOOGLE_CLIENT_ID || !parsed.GOOGLE_CLIENT_SECRET)) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required when AUTH_GOOGLE_MODE=google.");
  }

  if (
    parsed.STORAGE_MODE === "cloudinary" &&
    (!parsed.CLOUDINARY_CLOUD_NAME || !parsed.CLOUDINARY_API_KEY || !parsed.CLOUDINARY_API_SECRET)
  ) {
    throw new Error("Cloudinary credentials are required when STORAGE_MODE=cloudinary.");
  }

  if (parsed.MAIL_MODE === "smtp" && (!parsed.SMTP_HOST || !parsed.SMTP_FROM)) {
    throw new Error("SMTP_HOST and SMTP_FROM are required when MAIL_MODE=smtp.");
  }

  return parsed;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = validateEnv(process.env);
  }
  return cachedEnv;
}
