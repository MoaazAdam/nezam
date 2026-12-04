import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { getEnv } from "@/env";
import { AppError } from "@/lib/errors";

export type AllowedMimeType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/webp";

/**
 * BR-27: Verify actual file magic bytes (never trust filename or Content-Type header alone).
 */
export function detectAllowedMimeType(buffer: Buffer): AllowedMimeType | null {
  if (buffer.length < 12) return null;

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return "application/pdf";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export function validateUploadBuffer(buffer: Buffer): {
  mimeType: AllowedMimeType;
  checksumSha256: string;
} {
  const maxBytes = getEnv().MAX_UPLOAD_MB * 1024 * 1024;
  if (buffer.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Uploaded file is empty.");
  }
  if (buffer.length > maxBytes) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      `BR-27: File exceeds maximum size of ${getEnv().MAX_UPLOAD_MB} MB.`
    );
  }

  const mimeType = detectAllowedMimeType(buffer);
  if (!mimeType) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "BR-27: Only PDF, JPEG, PNG, and WebP files are allowed."
    );
  }

  const checksumSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { mimeType, checksumSha256 };
}

export async function storePrivateFile(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: AllowedMimeType;
}): Promise<{ storageKey: string; storageMode: "local" | "cloudinary" }> {
  const env = getEnv();
  const safeId = crypto.randomUUID();
  const ext =
    params.mimeType === "application/pdf"
      ? "pdf"
      : params.mimeType === "image/jpeg"
        ? "jpg"
        : params.mimeType === "image/png"
          ? "png"
          : "webp";
  const storageKey = `${safeId}.${ext}`;

  if (env.STORAGE_MODE === "cloudinary") {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });

    await new Promise<void>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: `nezam/private/${storageKey}`,
          type: "authenticated",
          resource_type: params.mimeType === "application/pdf" ? "raw" : "image",
        },
        (err) => {
          if (err) reject(err);
          else resolve();
        }
      );
      stream.end(params.buffer);
    });

    return { storageKey: `nezam/private/${storageKey}`, storageMode: "cloudinary" };
  }

  const dir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.LOCAL_STORAGE_DIR);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, storageKey), params.buffer);
  return { storageKey, storageMode: "local" };
}

export async function readPrivateFile(params: {
  storageKey: string;
  storageMode: string;
}): Promise<Buffer> {
  const env = getEnv();

  if (params.storageMode === "cloudinary") {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    const signedUrl = cloudinary.url(params.storageKey, {
      type: "authenticated",
      resource_type: params.storageKey.endsWith(".pdf") ? "raw" : "image",
      sign_url: true,
      expires_at: Math.floor(Date.now() / 1000) + 60,
    });
    const res = await fetch(signedUrl);
    if (!res.ok) throw new AppError("NOT_FOUND", "File not found.");
    return Buffer.from(await res.arrayBuffer());
  }

  const dir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.LOCAL_STORAGE_DIR);
  const fullPath = path.resolve(/*turbopackIgnore: true*/ dir, path.basename(params.storageKey));
  if (!fullPath.startsWith(dir)) {
    throw new AppError("NOT_FOUND", "File not found.");
  }
  try {
    return await fs.readFile(fullPath);
  } catch {
    throw new AppError("NOT_FOUND", "File not found.");
  }
}
