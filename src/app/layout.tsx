import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Cartoon Reel Studio — Autonomous Instagram Production Platform",
  description:
    "Cloud-native AI cartoon storytelling, external FFmpeg/AI video rendering, human-in-the-loop email approval, and official Meta Graph API publishing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#07090f] text-slate-100 antialiased selection:bg-violet-500/30">
        {children}
      </body>
    </html>
  );
}
