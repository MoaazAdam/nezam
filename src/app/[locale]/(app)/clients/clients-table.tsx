"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Building2, Plus, Search, X } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { LtrText } from "@/components/ui/bidi";

interface ClientRow {
  id: string;
  nameEn: string;
  nameAr: string;
  registrationNumber: string;
  taxNumber: string;
  email: string | null;
  _count: { contracts: number; contacts: number };
}

export function ClientsTableClient({
  initialItems,
  total,
  page,
  pageSize,
  canWrite,
}: {
  initialItems: ClientRow[];
  total: number;
  page: number;
  pageSize: number;
  canWrite: boolean;
}) {
  const tApp = useTranslations("app");
  const tErr = useTranslations("errors");
  const tPages = useTranslations("pages.clients");
  const locale = useLocale();
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setWarning(null);
    const res = await fetch("/api/v1/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nameEn,
        nameAr,
        registrationNumber,
        taxNumber,
        email: email || null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      const code = json?.error?.code ?? "INTERNAL_ERROR";
      setError(tErr.has(code) ? tErr(code) : json?.error?.message ?? tApp("errorGeneric"));
      return;
    }
    if (json.data.similarNameWarning) {
      setWarning(json.data.similarNameWarning);
    }
    setShowCreate(false);
    setNameEn("");
    setNameAr("");
    setRegistrationNumber("");
    setTaxNumber("");
    setEmail("");
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            router.push(`/${locale}/clients?search=${encodeURIComponent(search)}`);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tApp("search")}
              className="w-60 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 ps-9 pe-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none sm:w-72"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-muted)]"
          >
            {tApp("filter")}
          </button>
        </form>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-teal)] px-3.5 py-2 text-sm font-medium text-white shadow-2xs transition-colors hover:bg-[var(--accent-teal-hover)]"
          >
            {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{showCreate ? tApp("cancel") : tPages("newClient")}</span>
          </button>
        )}
      </div>

      {warning && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          {warning}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="nezam-card grid grid-cols-1 gap-4 p-5 sm:grid-cols-2"
        >
          {error && (
            <div
              role="alert"
              className="col-span-full rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {error}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {tPages("nameEn")}
            </label>
            <input
              required
              dir="ltr"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {tPages("nameAr")}
            </label>
            <input
              required
              dir="rtl"
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {tPages("regNumber")}
            </label>
            <input
              required
              dir="ltr"
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {tPages("taxNumber")}
            </label>
            <input
              required
              dir="ltr"
              value={taxNumber}
              onChange={(e) => setTaxNumber(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {tPages("email")}
            </label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-teal)] focus:outline-none"
            />
          </div>
          <div className="col-span-full flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              {tApp("cancel")}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent-teal)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--accent-teal-hover)]"
            >
              {tApp("save")}
            </button>
          </div>
        </form>
      )}

      <div className="nezam-table-wrap">
        <table className="nezam-table">
          <thead>
            <tr>
              <th>{tPages("name")}</th>
              <th>{tPages("regNumber")}</th>
              <th>{tPages("taxNumber")}</th>
              <th>{tPages("contractsCount")}</th>
            </tr>
          </thead>
          <tbody>
            {initialItems.length === 0 ? (
              <tr>
                <td colSpan={4}>
                  <EmptyState
                    icon={Building2}
                    title={tApp("noData")}
                    hint={tApp("noDataHint")}
                  />
                </td>
              </tr>
            ) : (
              initialItems.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium text-[var(--text-primary)]">
                    {locale === "ar" ? c.nameAr : c.nameEn}
                  </td>
                  <td className="text-xs text-[var(--text-secondary)]">
                    <LtrText>{c.registrationNumber}</LtrText>
                  </td>
                  <td className="text-xs text-[var(--text-secondary)]">
                    <LtrText>{c.taxNumber}</LtrText>
                  </td>
                  <td className="text-xs font-semibold text-[var(--text-primary)]">
                    <span className="inline-flex items-center rounded-md bg-[var(--bg-muted)] px-2 py-0.5 tabular-nums">
                      {c._count.contracts}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span>
          {tApp("total")}: <strong className="text-[var(--text-primary)] tabular-nums">{total}</strong>{" "}
          · {tApp("pageOf", { page, totalPages })}
        </span>
        <div className="flex gap-2">
          {page > 1 && (
            <button
              type="button"
              onClick={() => router.push(`/${locale}/clients?page=${page - 1}`)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              {tApp("previous")}
            </button>
          )}
          {page * pageSize < total && (
            <button
              type="button"
              onClick={() => router.push(`/${locale}/clients?page=${page + 1}`)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              {tApp("next")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
