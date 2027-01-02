import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { gym } from "@/config/gym";
import "./globals.css";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: gym.name, template: `%s | ${gym.name}` },
  description: gym.website.intro,
  // The name, prices and address are still placeholders. Take this out when the real ones are in.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#17191c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${archivo.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        {children}
      </body>
    </html>
  );
}
