import type { Metadata } from "next";
import CookieConsentBanner from "@/components/CookieConsentBanner";
import CmsForms from "@/components/CmsForms";
import TrackBeacon from "@/components/TrackBeacon";
import { CMS_BASE_URL } from "@/lib/api";
import "./globals.css";

export const metadata: Metadata = {
  title: "Homepage - Sanfreight",
  description:
    "In this regard, Sanfreight structures, develops, and supports the growth of logistics investment vehicles. Professional investors can access through these vehicles top-tier management and strategies that would typically be beyond their reach.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/images/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/images/favicon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/images/favicon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/images/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  alternates: {
    canonical: "https://sanfreightnew.vercel.app/",
  },
  openGraph: {
    locale: "en_US",
    type: "website",
    title: "Homepage - Sanfreight",
    description:
      "In this regard, Sanfreight structures, develops, and supports the growth of logistics investment vehicles. Professional investors can access through these vehicles top-tier management and strategies that would typically be beyond their reach.",
    url: "https://sanfreightnew.vercel.app/",
    siteName: "Sanfreight",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-US">
      <body className="wp-theme-mimco">
        {children}
        <CookieConsentBanner />
        <CmsForms cmsBase={CMS_BASE_URL} />
        <TrackBeacon cmsBase={CMS_BASE_URL} />
      </body>
    </html>
  );
}
