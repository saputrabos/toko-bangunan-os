import type { Metadata } from "next";
import "./globals.css";
import AuthGate from "./auth-gate";
export const metadata: Metadata = { title: "Toko Bangunan OS", description: "Sistem operasional toko bangunan" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body><AuthGate>{children}</AuthGate></body></html>;
}
