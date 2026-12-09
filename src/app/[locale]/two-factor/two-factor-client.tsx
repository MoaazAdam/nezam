"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32Browser(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return new Uint8Array(bytes);
}

async function generateTotpCodeBrowser(secret: string, timeMs = Date.now()): Promise<string> {
  const counter = Math.floor(timeMs / 1000 / 30);
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x1_0000_0000), false);
  view.setUint32(4, counter >>> 0, false);

  const keyBytes = decodeBase32Browser(secret);
  const key = await window.crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(await window.crypto.subtle.sign("HMAC", key, counterBuf));
  const offset = (sig[sig.length - 1] ?? 0) & 0x0f;
  const code =
    (((sig[offset] ?? 0) & 0x7f) << 24) |
    (((sig[offset + 1] ?? 0) & 0xff) << 16) |
    (((sig[offset + 2] ?? 0) & 0xff) << 8) |
    ((sig[offset + 3] ?? 0) & 0xff);

  return (code % 1_000_000).toString().padStart(6, "0");
}

export function TwoFactorClient({
  mode,
  demoSecret,
  demoAccountEmail,
  initialDemoCode,
}: {
  mode: "setup" | "challenge";
  demoSecret?: string;
  demoAccountEmail?: string;
  initialDemoCode?: string;
}) {
  const t = useTranslations("auth");
  const tApp = useTranslations("app");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();

  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState(initialDemoCode ?? "");
  const [secondsLeft, setSecondsLeft] = useState(() => 30 - (Math.floor(Date.now() / 1000) % 30));
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    backupCodes: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (mode !== "challenge" || !demoSecret) return;

    let cancelled = false;
    const refreshDemoCode = async () => {
      const now = Date.now();
      setSecondsLeft(30 - (Math.floor(now / 1000) % 30));
      try {
        const nextCode = await generateTotpCodeBrowser(demoSecret, now);
        if (!cancelled) setDemoCode(nextCode);
      } catch {
        // Ignore if Web Crypto is unavailable
      }
    };

    void refreshDemoCode();
    const timer = setInterval(() => {
      void refreshDemoCode();
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [mode, demoSecret]);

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
            {demoCode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {t("demoTwoFactorLiveCode")}:
                  </span>
                  <code dir="ltr" className="select-all font-mono text-sm font-bold text-[var(--accent-teal)]">
                    {demoCode}
                  </code>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    ({secondsLeft}
                    {t("demoTwoFactorSecondsSuffix")})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCode(demoCode)}
                  className="rounded border border-[var(--accent-teal)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-teal)] transition-colors hover:bg-[var(--accent-teal)] hover:text-white"
                >
                  {t("demoTwoFactorAutoFill")}
                </button>
              </div>
            )}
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
