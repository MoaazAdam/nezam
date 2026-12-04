import crypto from "node:crypto";
import { getEnv } from "@/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function getKey(hex: string): Buffer {
  return Buffer.from(hex, "hex");
}

export function encryptField(plaintext: string): string {
  const key = getKey(getEnv().FIELD_ENCRYPTION_KEY);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptField(ciphertext: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted field format.");
  }
  const [ivHex, tagHex, dataHex] = parts as [string, string, string];
  const key = getKey(getEnv().FIELD_ENCRYPTION_KEY);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function computeBlindIndex(value: string): string {
  const key = getKey(getEnv().BLIND_INDEX_KEY);
  return crypto.createHmac("sha256", key).update(value.trim().toLowerCase()).digest("hex");
}

export function maskSensitiveValue(value: string, visibleEnd = 4): string {
  const trimmed = value.trim();
  if (trimmed.length <= visibleEnd) {
    return "*".repeat(trimmed.length);
  }
  return `${"*".repeat(trimmed.length - visibleEnd)}${trimmed.slice(-visibleEnd)}`;
}
