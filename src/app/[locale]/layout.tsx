import "../globals.css";
import localFont from "next/font/local";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { notFound } from "next/navigation";
import { getEnv } from "@/env";
import { routing } from "@/i18n/routing";
import { DemoBanner } from "@/components/layout/demo-banner";

const ibmPlexSans = localFont({
  src: [
    { path: "../../../public/fonts/ibm-plex-sans-latin-400.woff2", weight: "400" },
    { path: "../../../public/fonts/ibm-plex-sans-latin-500.woff2", weight: "500" },
    { path: "../../../public/fonts/ibm-plex-sans-latin-600.woff2", weight: "600" },
    { path: "../../../public/fonts/ibm-plex-sans-latin-700.woff2", weight: "700" },
  ],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexArabic = localFont({
  src: [
    { path: "../../../public/fonts/ibm-plex-sans-arabic-400.woff2", weight: "400" },
    { path: "../../../public/fonts/ibm-plex-sans-arabic-500.woff2", weight: "500" },
    { path: "../../../public/fonts/ibm-plex-sans-arabic-600.woff2", weight: "600" },
    { path: "../../../public/fonts/ibm-plex-sans-arabic-700.woff2", weight: "700" },
  ],
  variable: "--font-ibm-plex-arabic",
  display: "swap",
});

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound();
  }

  const messages = await getMessages();
  const dir = locale === "ar" ? "rtl" : "ltr";
  const demoMode = getEnv().DEMO_MODE;

  return (
    <html
      lang={locale}
      dir={dir}
      className={`${ibmPlexSans.variable} ${ibmPlexArabic.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen antialiased">
        <NextIntlClientProvider messages={messages}>
          <DemoBanner enabled={demoMode} />
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
