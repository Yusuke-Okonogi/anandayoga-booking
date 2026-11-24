'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAdminSession } from './useAdminSession';
import { AdminSessionIndicator } from './AdminSessionIndicator';

export default function AdminSessionFloatingBar() {
  const pathname = usePathname();
  const excluded = pathname?.startsWith('/ui-preview') || pathname === '/login';
  const isAdmin = useAdminSession(!excluded);
  const onAdminScreen = pathname?.startsWith('/admin');

  useEffect(() => {
    const root = document.documentElement;
    if (!isAdmin || excluded) {
      root.classList.remove('admin-session-active');
      return;
    }

    root.classList.add('admin-session-active');
    return () => {
      root.classList.remove('admin-session-active');
    };
  }, [excluded, isAdmin, pathname]);

  if (!isAdmin || excluded) return null;

  return (
    <div className="admin-session-floating-bar fixed left-0 right-0 z-[60] flex justify-center pointer-events-none">
      <AdminSessionIndicator
        actionLabel={onAdminScreen ? '利用者画面へ' : '管理画面へ'}
        actionHref={onAdminScreen ? '/booking' : '/admin'}
        className="pointer-events-auto"
      />
    </div>
  );
}
