import type { Metadata } from "next";
import { fraunces, outfit } from "@/lib/fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tiny AUH",
  description:
    "A small live model of Zayed International Airport in Abu Dhabi. Real aircraft, no air traffic control audio.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${outfit.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="h-dvh overflow-hidden">{children}</body>
    </html>
  );
}
