"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { LanguageToggle } from "@/components/layout/language-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const DEMO_QUICK_USERS = [
  { email: "admin@example.com", roleKey: "ADMIN" },
  { email: "supervisor1@example.com", roleKey: "SUPERVISOR" },
  { email: "employee1@example.com", roleKey: "EMPLOYEE" },
  { email: "client1@example.com", roleKey: "CLIENT" },
  { email: "resident1@example.com", roleKey: "RESIDENT" },
] as const;

export function LoginForm({
  demoGoogleEnabled,
  realGoogleEnabled,
}: {
  demoGoogleEnabled: boolean;
  realGoogleEnabled: boolean;
}) {
  const t = useTranslations("auth");
  const tApp = useTranslations("app");
  const tRoles = useTranslations("roles");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        const code = json?.error?.code ?? "INTERNAL_ERROR";
        setError(tErr.has(code) ? tErr(code) : json?.error?.message ?? tApp("errorGeneric"));
        return;
      }

      if (json.data.mfaStatus === "VERIFIED") {
        router.push(`/${locale}/dashboard`);
      } else {
        router.push(`/${locale}/two-factor`);
      }
      router.refresh();
    } catch {
      setError(tApp("errorGeneric"));
    } finally {
      setLoading(false);
    }
  }

  async function handleMockGoogle(targetEmail: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/mock-google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      });
      const json = await res.json();
      if (!res.ok) {
        const code = json?.error?.code ?? "INTERNAL_ERROR";
        setError(tErr.has(code) ? tErr(code) : json?.error?.message ?? tApp("errorGeneric"));
        return;
      }
      if (json.data.mfaStatus === "VERIFIED") {
        router.push(`/${locale}/dashboard`);
      } else {
        router.push(`/${locale}/two-factor`);
      }
      router.refresh();
    } catch {
      setError(tApp("errorGeneric"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-2rem)] flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-teal)] text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[var(--text-primary)]">{tApp("name")}</h1>
              <p className="text-xs text-[var(--text-secondary)]">{t("loginTitle")}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>

        <p className="mb-5 text-sm text-[var(--text-secondary)]">{t("loginSubtitle")}</p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("email")}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              dir="ltr"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
              placeholder="name@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("password")}
            </label>
            <input
              id="password"
              name="password"
              type="password"
              dir="ltr"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-[var(--accent-teal)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-teal-hover)] disabled:opacity-60"
          >
            {loading ? t("signingIn") : t("signIn")}
          </button>
        </form>

        {realGoogleEnabled && (
          <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => {
                window.location.href = "/api/auth/sign-in/social?provider=google";
              }}
              className="flex w-full items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              {t("googleButton")}
            </button>
          </div>
        )}

        {demoGoogleEnabled && (
          <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              {t("mockGoogleTitle")}
            </p>
            <p className="mb-2.5 text-xs text-[var(--text-secondary)]">
              {t("demoClickHint")}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_QUICK_USERS.map((u) => (
                <button
                  key={u.email}
                  type="button"
                  disabled={loading}
                  onClick={() => handleMockGoogle(u.email)}
                  className="flex flex-col items-start rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-start text-xs hover:border-[var(--accent-teal)]"
                >
                  <span className="font-semibold text-[var(--text-primary)]">
                    {tRoles(u.roleKey)}
                  </span>
                  <span dir="ltr" className="text-[11px] text-[var(--text-secondary)]">
                    {u.email}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
          <Link href="/privacy" className="hover:text-[var(--accent-teal)] hover:underline">
            {tApp("privacy")}
          </Link>
          <span>Nezam v1.0</span>
        </div>
      </div>
    </main>
  );
}
