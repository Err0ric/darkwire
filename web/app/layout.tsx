// Root layout: fonts, theme script, nav and the page frame shared by every route.
import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import { headers } from "next/headers"

import { AutoUpdate } from "@/components/AutoUpdate"
import { Kiosk } from "@/components/Kiosk"
import { Nav } from "@/components/nav"
import { PrefsProvider } from "@/lib/prefs"
import { pageMeta, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/meta"
import { SITE_URL } from "@/lib/site"
import { THEME_CHOICES, THEME_SCRIPT } from "@/lib/stack"

import "./globals.css"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

// Link previews (Discord, Slack, X, iMessage, Teams). The images are static files made by
// scripts/make-og.py (npm run og) writes og.<hash>.gif (the typing lockup) and og.<hash>.png (the
// still, for X); lib/og-images.json has the current names, so each change is a new URL.
// These are the defaults: every page sets its own title, description and preview (lib/meta.ts).
// A main page's tab says "darkwire"; on the others the template adds " · darkwire" to the title.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMeta({ title: SITE_TITLE, description: SITE_DESCRIPTION, path: "/" }),
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  alternates: {},
}

// theme-color: Discord's embed side bar.
export const viewport: Viewport = {
  themeColor: "#b91c1c",
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The CSP nonce from proxy.ts, for the one inline script of our own.
  const nonce = (await headers()).get("x-nonce") ?? undefined
  return (
    // data-theme is set by the head script before paint, so the server markup never has it.
    <html lang="en" data-themes={THEME_CHOICES} className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <PrefsProvider>
          <Kiosk />
          <AutoUpdate />
          <Nav />
          {children}
        </PrefsProvider>
      </body>
    </html>
  )
}
