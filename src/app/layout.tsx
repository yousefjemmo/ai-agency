import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Agency",
  description: "Your AI digital agency: owner dashboard",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
