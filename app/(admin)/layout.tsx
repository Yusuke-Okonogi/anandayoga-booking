import { Suspense, type ReactNode } from 'react';
import { AdminSidebar, MobileAdminBar } from '@/app/components/ui/AdminNav';
import { brandStyle } from '@/lib/ui/brand';
import { privatePageMetadata } from '@/lib/seo/metadata';

export const metadata = privatePageMetadata('管理画面');
import '@/app/ui/app-ui.css';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-ui admin-shell" style={brandStyle()}>
      <a className="skip-link" href="#admin-main">本文へ移動</a>
      <Suspense fallback={<aside className="admin-sidebar" aria-label="管理ナビゲーション" />}>
        <AdminSidebar mode="application" />
      </Suspense>
      <div className="admin-content">
        <Suspense fallback={null}><MobileAdminBar mode="application" /></Suspense>
        <div id="admin-main">{children}</div>
      </div>
    </div>
  );
}
