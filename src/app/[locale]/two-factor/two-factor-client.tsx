"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";

export function TwoFactorClient({
  mode,
  demoSecret,
  demoAccountEmail,
}: {
  mode: "setup" | "challenge";
  demoSecret?: string;
  demoAccountEmail?: string;
}) {
  const t = useTranslations("auth");
  const tApp = useTranslations("app");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();

  const [code, setCode] = useState("");
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    backupCodes: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (mode === "setup") {
      fetch("/api/v1/auth/mfa/setup", { method: "POST" })
        .then((r) => r.json())
        .then((j) => {
          if (j?.data) setSetupData(j.data);
        })
        .catch(() => setError(tApp("errorGeneric")));
    }
  }, [mode, tApp]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint =
        mode === "setup" ? "/api/v1/auth/mfa/setup" : "/api/v1/auth/mfa/verify";
      const method = mode === "setup" ? "PUT" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const json = await res.json();
      if (!res.ok) {
        const errCode = json?.error?.code ?? "INTERNAL_ERROR";
        setError(tErr.has(errCode) ? tErr(errCode) : json?.error?.message ?? tApp("errorGeneric"));
        return;
      }
      router.push(`/${locale}/dashboard`);
      router.refresh();
    } catch {
      setError(tApp("errorGeneric"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-2rem)] items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm">
        <h1 className="mb-2 text-lg font-bold text-[var(--text-primary)]">{t("twoFactorTitle")}</h1>
        <p className="mb-4 text-sm text-[var(--text-secondary)]">
          {mode === "setup" ? t("twoFactorSetupDesc") : t("twoFactorChallengeDesc")}
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
          >
            {error}
          </div>
        )}

        {mode === "setup" && setupData && (
          <div className="mb-4 space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 text-xs">
            <div>
              <span className="font-semibold">{t("totpSecret")}: </span>
              <code dir="ltr" className="select-all font-mono text-[var(--accent-teal)]">
                {setupData.secret}
              </code>
            </div>
            <div>
              <p className="mb-1 font-semibold">{t("backupCodesTitle")}</p>
              <div dir="ltr" className="grid grid-cols-2 gap-1 font-mono">
                {setupData.backupCodes.map((b) => (
                  <span key={b} className="rounded bg-[var(--bg-surface)] px-2 py-0.5 text-center">
                    {b}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === "challenge" && demoSecret && (
          <div className="mb-4 space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 text-xs text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text-primary)]">{t("demoTwoFactorTitle")}</p>
            {demoAccountEmail && (
              <p>
                <span className="font-medium text-[var(--text-primary)]">{t("demoTwoFactorAccount")}: </span>
                <span dir="ltr" className="font-mono">
                  {demoAccountEmail}
                </span>
              </p>
            )}
            <p>{t("demoTwoFactorStep1")}</p>
            <p>{t("demoTwoFactorStep2")}</p>
            <div className="rounded bg-[var(--bg-surface)] px-2.5 py-1.5">
              <span className="font-semibold text-[var(--text-primary)]">{t("totpSecret")}: </span>
              <code dir="ltr" className="select-all font-mono text-[var(--accent-teal)]">
                {demoSecret}
              </code>
            </div>
            <p>{t("demoTwoFactorStep3")}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="totp-code"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("totpCode")}
            </label>
            <input
              id="totp-code"
              name="code"
              type="text"
              dir="ltr"
              required
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-center font-mono text-base tracking-widest text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
              placeholder="123456"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-[var(--accent-teal)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-teal-hover)] disabled:opacity-60"
          >
            {loading ? tApp("loading") : mode === "setup" ? t("enableTwoFactor") : t("verifyAndContinue")}
          </button>
        </form>
      </div>
    </main>
  );
}
