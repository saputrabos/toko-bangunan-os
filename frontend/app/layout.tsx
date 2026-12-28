import type { Metadata } from "next";
import "./globals.css";
import AuthGate from "./auth-gate";
export const metadata: Metadata = {
  title: "Bangun Jaya Abadi",
  description: "Sistem operasional toko bangunan",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/brand-logo.png", apple: "/brand-logo.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "BJA" }
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body><AuthGate>{children}</AuthGate></body></html>;
}
