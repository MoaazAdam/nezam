"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

interface ExportActionsProps {
  locale: string;
}

type ExportState =
  | { status: "idle" }
  | { status: "pending"; jobId: string }
  | { status: "ready"; downloadUrl: string }
  | { status: "failed"; message: string };

export function ExportActions({ locale }: ExportActionsProps) {
  const tApp = useTranslations("app");
  const [state, setState] = useState<ExportState>({ status: "idle" });

  useEffect(() => {
    if (state.status !== "pending") return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/v1/exports/${state.jobId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = await res.json();
        const data = json?.data;
        if (!data || cancelled) return;

        if (data.status === "COMPLETED" && data.downloadUrl) {
          setState({ status: "ready", downloadUrl: data.downloadUrl });
        } else if (data.status === "FAILED") {
          setState({
            status: "failed",
            message: data.error || tApp("exportPdfFailed"),
          });
        }
      } catch {
        // Keep polling on transient network errors
      }
    };

    const timer = setInterval(poll, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [state, tApp]);

  async function handlePdfRequest() {
    setState({ status: "pending", jobId: "" });
    try {
      const res = await fetch("/api/v1/exports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportType: "invoices",
          format: "pdf",
          locale: locale === "en" ? "en" : "ar",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.data?.id) {
        setState({
          status: "failed",
          message: json?.error?.message ?? tApp("exportPdfFailed"),
        });
        return;
      }
      setState({ status: "pending", jobId: json.data.id });
    } catch {
      setState({ status: "failed", message: tApp("exportPdfFailed") });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {state.status === "ready" ? (
        <a
          href={state.downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{tApp("exportPdfReady")}</span>
        </a>
      ) : (
        <button
          type="button"
          onClick={handlePdfRequest}
          disabled={state.status === "pending"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-2xs transition-colors hover:bg-[var(--bg-muted)] disabled:opacity-60"
        >
          {state.status === "pending" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-600 dark:text-rose-400" aria-hidden="true" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          )}
          <span>
            {state.status === "pending" ? tApp("exportPdfPending") : tApp("exportPdf")}
          </span>
        </button>
      )}

      <a
        href={`/api/v1/exports?report=invoices&format=xlsx&locale=${locale}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-2xs transition-colors hover:bg-[var(--bg-muted)]"
      >
        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <span>{tApp("exportExcel")}</span>
      </a>

      {state.status === "failed" && (
        <span className="text-xs text-rose-600 dark:text-rose-400">
          {state.message}
        </span>
      )}
    </div>
  );
}
