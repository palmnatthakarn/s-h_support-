import type { Metadata, Viewport } from "next";
import { Inter, Manrope } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-headline",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LINE KPI Admin",
  description: "LINE OA Customer Support KPI Dashboard",
  applicationName: "S@H Support",
  appleWebApp: { capable: true, title: "S@H Support", statusBarStyle: "default" },
  icons: { icon: "/pwa-icon/192.png", apple: "/pwa-icon/180.png" },
};

export const viewport: Viewport = {
  themeColor: "#285ab9",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={`${inter.variable} ${manrope.variable}`} suppressHydrationWarning>
      <body className="antialiased">
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
