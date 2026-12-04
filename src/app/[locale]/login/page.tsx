import { redirect } from "next/navigation";
import { getEnv } from "@/env";
import { getAuthContext } from "@/lib/auth/context";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const ctx = await getAuthContext();
  if (ctx) {
    redirect(`/${locale}/dashboard`);
  }

  const env = getEnv();
  return (
    <LoginForm
      demoGoogleEnabled={env.DEMO_MODE && env.AUTH_GOOGLE_MODE === "mock"}
      realGoogleEnabled={env.AUTH_GOOGLE_MODE === "google"}
    />
  );
}
