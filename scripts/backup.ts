import "dotenv/config";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { JobStatus } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { disconnectDbClients, withDbContext } from "@/lib/db/context";

const execFileAsync = promisify(execFile);

function resolvePgBin(binary: string): string {
  const dir = process.env.PG_BIN_DIR;
  if (dir) {
    return path.join(dir, process.platform === "win32" ? `${binary}.exe` : binary);
  }
  return binary;
}

export async function runEncryptedBackup(): Promise<{
  filePath: string;
  sizeBytes: number;
  checksum: string;
}> {
  const env = getEnv();
  if (!env.DATABASE_URL_BACKUP || !env.BACKUP_ENCRYPTION_KEY) {
    throw new Error("DATABASE_URL_BACKUP and BACKUP_ENCRYPTION_KEY are required for backups.");
  }
  const backupDir = path.resolve(process.cwd(), env.BACKUP_DIR);
  await fs.mkdir(backupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const rawDumpPath = path.join(backupDir, `nezam-${stamp}.dump`);
  const encPath = `${rawDumpPath}.enc`;

  const run = await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
    return tx.backupRun.create({ data: { status: JobStatus.PROCESSING } });
  });

  try {
    const pgDump = resolvePgBin("pg_dump");
    await execFileAsync(pgDump, [
      "--format=custom",
      "--no-owner",
      "--file",
      rawDumpPath,
      env.DATABASE_URL_BACKUP,
    ]);

    const plain = await fs.readFile(rawDumpPath);
    const key = Buffer.from(env.BACKUP_ENCRYPTION_KEY, "hex");
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, tag, encrypted]);

    await fs.writeFile(encPath, payload);
    await fs.unlink(rawDumpPath);

    const checksum = crypto.createHash("sha256").update(payload).digest("hex");

    // Enforce retention
    const cutoff = Date.now() - env.BACKUP_RETENTION_DAYS * 86_400_000;
    const files = await fs.readdir(backupDir);
    for (const f of files) {
      if (!f.endsWith(".enc")) continue;
      const fp = path.join(backupDir, f);
      const stat = await fs.stat(fp);
      if (stat.mtimeMs < cutoff) {
        await fs.unlink(fp);
      }
    }

    await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
      await tx.backupRun.update({
        where: { id: run.id },
        data: {
          status: JobStatus.COMPLETED,
          filePath: encPath,
          sizeBytes: payload.length,
          checksum,
          completedAt: new Date(),
        },
      });
    });

    return { filePath: encPath, sizeBytes: payload.length, checksum };
  } catch (err) {
    await fs.rm(rawDumpPath, { force: true }).catch(() => {});
    await withDbContext({ role: "worker", systemJob: true }, async (tx) => {
      await tx.backupRun.update({
        where: { id: run.id },
        data: {
          status: JobStatus.FAILED,
          error: err instanceof Error ? err.message : "Backup failed",
          completedAt: new Date(),
        },
      });
    });
    throw err;
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` || process.argv[1]?.endsWith("backup.ts")) {
  runEncryptedBackup()
    .then(async (res) => {
      console.log("Encrypted backup created:", res);
      await disconnectDbClients();
    })
    .catch(async (err) => {
      console.error("Backup failed:", err);
      await disconnectDbClients();
      process.exit(1);
    });
}
