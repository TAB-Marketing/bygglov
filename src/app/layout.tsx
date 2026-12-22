import type { Metadata } from "next";
import "@fontsource-variable/figtree";
import { Toaster } from "sonner";
import { config } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: config.appName, template: `%s | ${config.appName}` },
  description: "Mindre administration. Färre kompletteringar. Full kontroll över varje bygglovsärende.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="sv">
      <body>
        {children}
        <Toaster position="bottom-center" richColors closeButton containerAriaLabel="Meddelanden" />
      </body>
    </html>
  );
}
