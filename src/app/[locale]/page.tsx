import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/context";

export default async function LocaleRootPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await getAuthContext();
  if (ctx) {
    redirect(`/${locale}/dashboard`);
  }
  redirect(`/${locale}/login`);
}
