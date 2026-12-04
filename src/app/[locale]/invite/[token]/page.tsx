"use client";

import { use, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";

export default function AcceptInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const t = useTranslations("auth");
  const tApp = useTranslations("app");
  const tErr = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name: name || undefined, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        const code = json?.error?.code ?? "INTERNAL_ERROR";
        setError(tErr.has(code) ? tErr(code) : json?.error?.message ?? tApp("errorGeneric"));
        return;
      }
      router.push(`/${locale}/login`);
    } catch {
      setError(tApp("errorGeneric"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-2rem)] items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm">
        <h1 className="mb-4 text-lg font-bold text-[var(--text-primary)]">{t("inviteTitle")}</h1>
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="invite-name" className="mb-1.5 block text-sm font-medium">
              {t("fullName")}
            </label>
            <input
              id="invite-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="invite-password" className="mb-1.5 block text-sm font-medium">
              {t("newPassword")}
            </label>
            <input
              id="invite-password"
              type="password"
              dir="ltr"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-[var(--accent-teal)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-teal-hover)] disabled:opacity-60"
          >
            {loading ? tApp("loading") : t("acceptInvite")}
          </button>
        </form>
      </div>
    </main>
  );
}
