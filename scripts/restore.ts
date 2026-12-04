import "dotenv/config";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { getEnv } from "@/env";

const execFileAsync = promisify(execFile);

function resolvePgBin(binary: string): string {
  const dir = process.env.PG_BIN_DIR;
  if (dir) {
    return path.join(dir, process.platform === "win32" ? `${binary}.exe` : binary);
  }
  return binary;
}

export async function restoreEncryptedBackup(params: {
  encryptedFilePath: string;
  targetDatabaseUrl: string;
}): Promise<void> {
  const env = getEnv();
  const payload = await fs.readFile(params.encryptedFilePath);
  if (payload.length < 28) {
    throw new Error("Invalid encrypted backup file.");
  }

  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);

  const key = Buffer.from(env.BACKUP_ENCRYPTION_KEY, "hex");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  const tmpDump = `${params.encryptedFilePath}.tmp.dump`;
  await fs.writeFile(tmpDump, plain);

  const pool = new pg.Pool({ connectionString: params.targetDatabaseUrl });
  try {
    // Ensure btree_gist and required roles exist before restoring tables/grants
    await pool.query(`CREATE EXTENSION IF NOT EXISTS btree_gist;`);
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_app') THEN
          CREATE ROLE nezam_app NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_worker') THEN
          CREATE ROLE nezam_worker NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nezam_backup') THEN
          CREATE ROLE nezam_backup NOLOGIN BYPASSRLS;
        END IF;
      END $$;
    `);

    const pgRestore = resolvePgBin("pg_restore");
    const tocListPath = `${tmpDump}.toc`;
    const { stdout: toc } = await execFileAsync(pgRestore, ["--list", tmpDump]);
    const filteredToc = toc
      .split(/\r?\n/)
      .filter((line) => !/\bEXTENSION\b/.test(line))
      .join("\n");
    await fs.writeFile(tocListPath, filteredToc, "utf8");

    try {
      await execFileAsync(pgRestore, [
        "--no-owner",
        "--clean",
        "--if-exists",
        `--use-list=${tocListPath}`,
        "--dbname",
        params.targetDatabaseUrl,
        tmpDump,
      ]);
      // Re-enforce append-only audit_logs privileges after restore
      await pool.query(`
        REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM nezam_app, nezam_worker;
        GRANT SELECT, INSERT ON TABLE "audit_logs" TO nezam_app, nezam_worker;
      `);
    } finally {
      await fs.rm(tocListPath, { force: true }).catch(() => {});
    }
  } finally {
    await pool.end();
    await fs.rm(tmpDump, { force: true }).catch(() => {});
  }
}

if (process.argv[1]?.endsWith("restore.ts")) {
  const file = process.argv[2];
  const targetUrl = process.argv[3] ?? process.env.DATABASE_URL;
  if (!file || !targetUrl) {
    console.error("Usage: tsx scripts/restore.ts <backup.dump.enc> [targetDatabaseUrl]");
    process.exit(1);
  }
  restoreEncryptedBackup({ encryptedFilePath: file, targetDatabaseUrl: targetUrl })
    .then(() => console.log("Restore completed successfully."))
    .catch((err) => {
      console.error("Restore failed:", err);
      process.exit(1);
    });
}
