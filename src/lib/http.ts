import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getEnv } from "@/env";
import { AppError, formatErrorResponse } from "@/lib/errors";

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data }, { status });
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof z.ZodError) {
    const formatted = formatErrorResponse(
      new AppError("VALIDATION_ERROR", "Validation failed.", {
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      })
    );
    return NextResponse.json(formatted.body, { status: formatted.status });
  }

  const formatted = formatErrorResponse(err);
  return NextResponse.json(formatted.body, { status: formatted.status });
}

/**
 * Basic CSRF origin check for state-changing requests.
 */
export function assertSameOrigin(req: NextRequest): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;

  const origin = req.headers.get("origin");
  if (!origin) return; // Non-browser API clients or same-origin curl without Origin header

  const appOrigin = new URL(getEnv().APP_URL).origin;
  const reqOrigin = req.nextUrl.origin;
  if (origin !== appOrigin && origin !== reqOrigin) {
    throw new AppError("UNAUTHORIZED", "Cross-origin request blocked.");
  }
}

export async function parseJsonBody<T extends z.ZodTypeAny>(
  req: NextRequest,
  schema: T
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Invalid JSON request body.");
  }
  return schema.parse(raw);
}
