import './globals.css'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import Script from 'next/script'
import Sidebar from './components/Sidebar'
import MobileHeader from './components/MobileHeader'
import AdminStatusBanner from './components/AdminStatusBanner' // ★追加
import { PublicRouteFrame } from './components/PublicRouteFrame'
import MaintenanceBanner from './components/MaintenanceBanner'
import { OG_IMAGE_HOME, SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_TITLE, SITE_URL } from '@/lib/seo/site'

const inter = Inter({ subsets: ['latin'] })

// Site-wide defaults (values from the current official site, lib/seo/site.ts).
// Pages set their own title / canonical; non-public screens add noindex in
// their layouts (see docs/seo-metadata.md).
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s | ${SITE_TITLE}` },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  applicationName: SITE_NAME,
  formatDetection: { telephone: false },
  // static files in public/ (same paths as the old site); favicon.ico is the old site's file
  icons: {
    icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/icon.png', type: 'image/png', sizes: '512x512' }],
    apple: [{ url: '/apple-touch-icon.png', type: 'image/png', sizes: '180x180' }],
  },
  openGraph: {
    type: 'website',
    locale: 'ja_JP',
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE_HOME],
  },
  twitter: { card: 'summary_large_image', title: SITE_TITLE, description: SITE_DESCRIPTION, images: [OG_IMAGE_HOME.url] },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" suppressHydrationWarning className="bg-[#F7F5F0]">
      <body className={`${inter.className} bg-[#F7F5F0] min-h-screen w-full m-0 p-0`}>
        
        <Script src="https://www.googletagmanager.com/gtag/js?id=G-1PEJ0CZ8JH" strategy="afterInteractive" />
        <Script id="google-analytics" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', 'G-1PEJ0CZ8JH');`}
        </Script>
        <MaintenanceBanner />
        <AdminStatusBanner />
        
        {/* ★ AdminBar表示時、全体を下に押し下げるコンテナ */}
        <div className="flex flex-col min-h-screen">
          <Sidebar />

          <MobileHeader />

          <PublicRouteFrame>
            {children}
          </PublicRouteFrame>
        </div>

      </body>
    </html>
  )
}
