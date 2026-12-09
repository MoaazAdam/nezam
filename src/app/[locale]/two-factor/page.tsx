import { redirect } from "next/navigation";
import { MfaStatus } from "@/generated/prisma/client";
import { getEnv } from "@/env";
import { requirePendingMfaContext } from "@/lib/auth/context";
import { generateTotpCode } from "@/lib/auth/totp";
import { TwoFactorClient } from "./two-factor-client";

const DEMO_TOTP_SECRETS: Record<string, string> = {
  "admin@example.com": "JBSWY3DPEHPK3PXP",
  "supervisor1@example.com": "KRSXG5CTMVRXEZLU",
  "supervisor2@example.com": "KRSXG5CTMVRXEZLU",
};

export default async function TwoFactorPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  let ctx;
  try {
    ctx = await requirePendingMfaContext();
  } catch {
    redirect(`/${locale}/login`);
  }

  if (ctx.mfaStatus === MfaStatus.VERIFIED) {
    redirect(`/${locale}/dashboard`);
  }

  const env = getEnv();
  const mode = ctx.mfaStatus === MfaStatus.PENDING_SETUP ? "setup" : "challenge";
  const demoSecret =
    env.DEMO_MODE && mode === "challenge" ? DEMO_TOTP_SECRETS[ctx.email] : undefined;
  const initialDemoCode = demoSecret ? generateTotpCode(demoSecret) : undefined;

  return (
    <TwoFactorClient
      mode={mode}
      demoSecret={demoSecret}
      demoAccountEmail={demoSecret ? ctx.email : undefined}
      initialDemoCode={initialDemoCode}
    />
  );
}
