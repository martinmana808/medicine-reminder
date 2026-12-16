import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ClientBoot } from "@/components/ClientBoot";
import { Footer } from "@/components/Footer";
import { PageTransition } from "@/components/PageTransition";
import { Toaster } from "@/components/Toaster";
import { getUser, guestLang } from "@/lib/session";
import { t } from "@/lib/i18n";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Meds",
  description: "Medicine reminders and log",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Meds" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#d9fed2",
  width: "device-width",
  initialScale: 1,
  // No pinch or double-tap zoom (app standards): the layout is built for the
  // phone. The phone's own accessibility zoom still works.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getUser().catch(() => null);
  const lang = user?.language ?? (await guestLang());
  return (
    <html lang={lang} className={`${inter.variable} h-full`}>
      <body className="min-h-full">
        <ClientBoot />
        <main className="mx-auto w-full max-w-[720px] px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-32">
          <PageTransition>{children}</PageTransition>
        </main>
        {user && (
          <Footer
            labels={{
              today: t(lang, "nav.today"),
              history: t(lang, "nav.history"),
              medicines: t(lang, "nav.medicines"),
              settings: t(lang, "nav.settings"),
            }}
          />
        )}
        <Toaster />
      </body>
    </html>
  );
}
