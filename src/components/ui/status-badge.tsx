import { cn } from "@/lib/utils";

type Tone = "emerald" | "amber" | "rose" | "sky" | "slate" | "teal";

const TONE_MAP: Record<string, Tone> = {
  // Positive / Active / Paid / Ready
  ACTIVE: "emerald",
  PAID: "emerald",
  APPROVED: "emerald",
  COMPLETED: "emerald",
  READY: "emerald",
  SUCCESS: "emerald",
  SENT: "emerald",
  APPLIED: "emerald",
  LOW: "slate",

  // In-progress / Partial / Pending / Warning
  PARTIALLY_PAID: "amber",
  PENDING: "amber",
  PENDING_APPROVAL: "amber",
  IN_REVIEW: "amber",
  IN_PROGRESS: "amber",
  RUNNING: "amber",
  QUEUED: "amber",
  NEEDS_INSPECTION: "amber",
  RESERVED: "amber",
  MAINTENANCE: "amber",
  MEDIUM: "amber",

  // Negative / Overdue / Critical
  OVERDUE: "rose",
  TERMINATED: "rose",
  REJECTED: "rose",
  CANCELLED: "rose",
  FAILED: "rose",
  NOT_READY: "rose",
  HIGH: "rose",
  URGENT: "rose",
  CRITICAL: "rose",

  // Informational / Occupied / Issued / Open
  ISSUED: "sky",
  OCCUPIED: "teal",
  OPEN: "sky",

  // Neutral / Draft / Vacant
  DRAFT: "slate",
  EXPIRED: "slate",
  SUSPENDED: "slate",
  VOID: "slate",
  CLOSED: "slate",
  VACANT: "slate",
  WAIVED: "slate",
};

const TONE_CLASSES: Record<Tone, string> = {
  emerald:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300",
  amber:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300",
  rose:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300",
  sky:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300",
  teal:
    "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300",
  slate:
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300",
};

const DOT_CLASSES: Record<Tone, string> = {
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  sky: "bg-sky-500",
  teal: "bg-teal-500",
  slate: "bg-slate-400",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const tone = TONE_MAP[status] ?? "slate";
  const text = label ?? status.replaceAll("_", " ");

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        TONE_CLASSES[tone],
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_CLASSES[tone])} aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
