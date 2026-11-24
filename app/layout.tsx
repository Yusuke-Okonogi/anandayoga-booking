import './globals.css'
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import Sidebar from './components/Sidebar'
import MobileHeader from './components/MobileHeader'
import AdminStatusBanner from './components/AdminStatusBanner' // ★追加
import { PublicRouteFrame } from './components/PublicRouteFrame'
import MaintenanceBanner from './components/MaintenanceBanner'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Ananda Yoga',
  description: '全米ヨガアライアンス認定校 アナンダヨガ',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" suppressHydrationWarning className="bg-[#F7F5F0]">
      <body className={`${inter.className} bg-[#F7F5F0] min-h-screen w-full m-0 p-0`}>
        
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
