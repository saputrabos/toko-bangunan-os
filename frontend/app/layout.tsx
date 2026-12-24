import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Toko Bangunan OS", description: "Sistem operasional toko bangunan" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}
