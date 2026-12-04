import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const rootDir = process.cwd();
const envPath = path.join(rootDir, ".env");
const examplePath = path.join(rootDir, ".env.example");

function generateHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

function parseEnvLines(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    map.set(key, val);
  }
  return map;
}

const secretKeys = [
  "BETTER_AUTH_SECRET",
  "FIELD_ENCRYPTION_KEY",
  "BLIND_INDEX_KEY",
  "BACKUP_ENCRYPTION_KEY",
] as const;

function main(): void {
  if (!fs.existsSync(examplePath)) {
    throw new Error(".env.example not found");
  }

  if (!fs.existsSync(envPath)) {
    let content = fs.readFileSync(examplePath, "utf8");
    for (const key of secretKeys) {
      const regex = new RegExp(`^${key}=.*$`, "m");
      content = content.replace(regex, `${key}="${generateHex(32)}"`);
    }
    fs.writeFileSync(envPath, content, "utf8");
    console.log("Created .env from .env.example with generated random secrets.");
    return;
  }

  const existingContent = fs.readFileSync(envPath, "utf8");
  const existingMap = parseEnvLines(existingContent);
  const exampleMap = parseEnvLines(fs.readFileSync(examplePath, "utf8"));

  const additions: string[] = [];
  for (const [key, defaultVal] of exampleMap.entries()) {
    const current = existingMap.get(key);
    if (current === undefined) {
      if ((secretKeys as readonly string[]).includes(key)) {
        additions.push(`${key}="${generateHex(32)}"`);
      } else {
        additions.push(`${key}=${defaultVal}`);
      }
    }
  }

  let updated = existingContent;
  for (const key of secretKeys) {
    const current = existingMap.get(key);
    if (current && current.includes("CHANGE_ME")) {
      const regex = new RegExp(`^${key}=.*$`, "m");
      updated = updated.replace(regex, `${key}="${generateHex(32)}"`);
    }
  }

  if (additions.length > 0) {
    const suffix = updated.endsWith("\n") ? "" : "\n";
    updated = `${updated}${suffix}\n# Added by setup:env\n${additions.join("\n")}\n`;
  }

  if (updated !== existingContent) {
    fs.writeFileSync(envPath, updated, "utf8");
    console.log("Updated .env with missing defaults/secrets without overwriting existing values.");
  } else {
    console.log(".env already has all keys and non-placeholder secrets.");
  }
}

main();
