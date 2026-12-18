import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Interrogit — Defend Your Real Code",
  description:
    "AI project-defence and mock-interview platform grounded in your real GitHub repository code.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={dmSans.variable}>
      <body className="min-h-screen bg-[#FAF9F6] font-sans text-[#1F1F1D] antialiased">
        {children}
      </body>
    </html>
  );
}
