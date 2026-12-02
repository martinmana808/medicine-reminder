import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ClientBoot } from "@/components/ClientBoot";
import { Footer } from "@/components/Footer";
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
          {children}
        </main>
        {user && (
          <Footer
            labels={{
              today: t(lang, "nav.today"),
              history: t(lang, "nav.history"),
              settings: t(lang, "nav.settings"),
            }}
          />
        )}
        <Toaster />
      </body>
    </html>
  );
}
