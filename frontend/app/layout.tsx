import type { Metadata } from "next";
import { Space_Grotesk } from "next/font/google";

import NavBar from "@/components/NavBar";

import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Podcaste",
  description: "Create cinematic AI-generated podcast episodes.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${spaceGrotesk.className} bg-slate-950 text-zinc-50`}>
        <NavBar />
        <div className="min-h-screen pt-28 sm:pt-32">{children}</div>
      </body>
    </html>
  );
}
