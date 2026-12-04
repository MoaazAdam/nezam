import { requirePageAuth } from "@/lib/auth/context";
import { AppShell } from "@/components/layout/app-shell";

export default async function ProtectedAppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const verifiedCtx = await requirePageAuth(locale);

  const displayName =
    locale === "ar" && verifiedCtx.nameAr ? verifiedCtx.nameAr : verifiedCtx.name;

  return (
    <AppShell userName={displayName} roles={verifiedCtx.roles}>
      {children}
    </AppShell>
  );
}
