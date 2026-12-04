"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileSignature,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { LanguageToggle } from "./language-toggle";
import { ThemeToggle } from "./theme-toggle";
import type { RoleType } from "@/generated/prisma/client";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  key: string;
  group: "overview" | "operations" | "financeCompliance" | "administration";
  icon: LucideIcon;
  roles: RoleType[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    key: "dashboard",
    group: "overview",
    icon: LayoutDashboard,
    roles: ["ADMIN", "SUPERVISOR", "EMPLOYEE", "CLIENT", "RESIDENT"],
  },
  {
    href: "/clients",
    key: "clients",
    group: "operations",
    icon: Building2,
    roles: ["ADMIN", "SUPERVISOR", "CLIENT"],
  },
  {
    href: "/contracts",
    key: "contracts",
    group: "operations",
    icon: FileSignature,
    roles: ["ADMIN", "SUPERVISOR", "CLIENT"],
  },
  {
    href: "/hr",
    key: "hr",
    group: "operations",
    icon: Users,
    roles: ["ADMIN", "SUPERVISOR", "EMPLOYEE", "CLIENT"],
  },
  {
    href: "/units",
    key: "units",
    group: "operations",
    icon: Home,
    roles: ["ADMIN", "SUPERVISOR", "EMPLOYEE", "CLIENT", "RESIDENT"],
  },
  {
    href: "/requests",
    key: "requests",
    group: "operations",
    icon: ClipboardCheck,
    roles: ["ADMIN", "SUPERVISOR", "EMPLOYEE", "RESIDENT"],
  },
  {
    href: "/tasks",
    key: "tasks",
    group: "operations",
    icon: Wrench,
    roles: ["ADMIN", "SUPERVISOR", "EMPLOYEE", "CLIENT", "RESIDENT"],
  },
  {
    href: "/compliance",
    key: "compliance",
    group: "financeCompliance",
    icon: ShieldAlert,
    roles: ["ADMIN", "SUPERVISOR", "CLIENT"],
  },
  {
    href: "/invoices",
    key: "invoices",
    group: "financeCompliance",
    icon: Receipt,
    roles: ["ADMIN", "SUPERVISOR", "CLIENT"],
  },
  {
    href: "/deadlines",
    key: "deadlines",
    group: "financeCompliance",
    icon: CalendarClock,
    roles: ["ADMIN", "SUPERVISOR", "EMPLOYEE", "CLIENT", "RESIDENT"],
  },
  {
    href: "/audit",
    key: "audit",
    group: "administration",
    icon: History,
    roles: ["ADMIN"],
  },
  {
    href: "/settings",
    key: "settings",
    group: "administration",
    icon: Settings,
    roles: ["ADMIN"],
  },
];

const GROUP_ORDER: NavItem["group"][] = [
  "overview",
  "operations",
  "financeCompliance",
  "administration",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first) return "N";
  const second = parts[1];
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ""}${second[0] ?? ""}`.toUpperCase();
}

export function AppShell({
  userName,
  roles,
  children,
}: {
  userName: string;
  roles: RoleType[];
  children: React.ReactNode;
}) {
  const tNav = useTranslations("nav");
  const tApp = useTranslations("app");
  const tRoles = useTranslations("roles");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) =>
    item.roles.some((r) => roles.includes(r))
  );

  async function handleSignOut() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push(`/${locale}/login`);
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--accent-teal)] focus:px-3 focus:py-2 focus:text-white"
      >
        {tApp("skipToContent")}
      </a>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-[var(--bg-surface)]/85">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle navigation"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] lg:hidden"
          >
            {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-teal)] text-white shadow-xs">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-tight text-[var(--text-primary)]">
              {tApp("name")}
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2.5 pe-2 sm:flex">
            <div className="text-end text-xs leading-tight">
              <div className="font-semibold text-[var(--text-primary)]">{userName}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {roles.map((r) => tRoles(r)).join(" · ")}
              </div>
            </div>
            <div
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--accent-teal-soft)] text-xs font-bold text-[var(--accent-teal)]"
            >
              {getInitials(userName)}
            </div>
          </div>
          <LanguageToggle />
          <ThemeToggle />
          <button
            type="button"
            onClick={handleSignOut}
            aria-label={tApp("signOut")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-muted)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{tApp("signOut")}</span>
          </button>
        </div>
      </header>

      <div className="relative flex">
        {sidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 top-14 z-20 bg-slate-950/40 backdrop-blur-[1px] lg:hidden"
          />
        )}

        <aside
          className={cn(
            "w-64 shrink-0 border-e border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 lg:sticky lg:top-14 lg:block lg:h-[calc(100vh-3.5rem)] lg:overflow-y-auto",
            sidebarOpen
              ? "fixed inset-y-14 start-0 z-30 block overflow-y-auto shadow-xl"
              : "hidden"
          )}
        >
          <nav aria-label="Primary" className="space-y-5 py-1">
            {GROUP_ORDER.map((group) => {
              const items = visibleNav.filter((i) => i.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="space-y-1">
                  <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    {tNav(group)}
                  </div>
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active =
                      pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setSidebarOpen(false)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] font-semibold"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            active ? "text-[var(--accent-teal)]" : "text-[var(--text-muted)]"
                          )}
                          aria-hidden="true"
                        />
                        <span className="truncate">{tNav(item.key)}</span>
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </aside>

        <main id="main-content" className="min-w-0 flex-1 p-4 md:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
