import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { connection } from "next/server";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

import { Toaster } from "@/components/ui/sonner";
import { isMerchantPath } from "@/i18n/detect";
import { isVisitorLocale, LOCALE_TAG, type VisitorLocale } from "@/i18n/locales";
import { CLIENT_VISITOR_NAMESPACES, loadMessages } from "@/i18n/messages";
import { siteUrl } from "@/lib/site";

import "./globals.css";

// Tulisan "marky" di logo (src/components/brand/marky-mark.tsx) selalu General
// Sans. preload: false supaya halaman tanpa logo (halaman merchant) tidak
// mengunduhnya; browser baru mengambil font saat tulisan itu digambar.
const wordmarkFont = localFont({
  src: "../assets/fonts/general-sans/GeneralSans-Variable.woff2",
  variable: "--font-wordmark",
  weight: "200 700",
  display: "swap",
  preload: false,
});

const geistSans = Geist({
  // Nama variabel mengikuti token `--font-sans` yang dipakai preset shadcn
  // di globals.css.
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const generateMetadata = async (): Promise<Metadata> => ({
  // Wajib untuk gambar OG: tanpa ini Next memakai localhost dan pratinjau
  // tautan di WhatsApp/Instagram tidak pernah muncul.
  metadataBase: siteUrl(),
  openGraph: {
    siteName: "Marky",
    locale: (await getLocale()) === "en" ? "en_US" : "id_ID",
    type: "website",
  },
  title: {
    default: "Marky: Booking & Invoicing untuk usaha kecil",
    template: "%s | Marky",
  },
  description:
    "Terima booking dan DP lewat satu tautan. Dana masuk langsung ke rekening Anda.",
});

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // CSP ber-nonce (src/proxy.ts) menuntut setiap halaman dirender per request:
  // HTML statis hasil build tidak punya nonce, sehingga skripnya diblokir.
  await connection();
  // Wilayah merchant mengikuti bahasa akun, halaman pengunjung bahasa pengunjung (src/i18n/request.ts).
  const [locale, h] = await Promise.all([getLocale(), headers()]);
  // Root layout tidak dirender ulang saat navigasi klien, jadi katalog pengunjung dikirim juga di
  // wilayah merchant (redirect aksi ke landing, tautan ke halaman publik). Di sana bahasanya bahasa
  // pengunjung dari proxy; layout dashboard dan onboarding memasang provider sendiri yang menimpanya.
  const headerLocale = h.get("x-visitor-locale");
  const visitorLocale: VisitorLocale =
    !isMerchantPath(h.get("x-pathname") ?? "") && isVisitorLocale(locale)
      ? locale
      : isVisitorLocale(headerLocale) ? headerLocale : "id";
  const visitorMessages = await loadMessages(visitorLocale, CLIENT_VISITOR_NAMESPACES);
  return (
    <html
      lang={LOCALE_TAG[locale]}
      className={`${geistSans.variable} ${geistMono.variable} ${wordmarkFont.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider locale={visitorLocale} messages={visitorMessages}>
          {children}
        </NextIntlClientProvider>
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
