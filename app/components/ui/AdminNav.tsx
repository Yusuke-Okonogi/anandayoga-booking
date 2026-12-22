'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { defaultBrand } from '@/lib/ui/brand';
import { Icon, type IconName } from './Icons';
import { MobileMenuButton } from '@/app/components/MobileMenuButton';

export type AdminSection = 'admin' | 'lessons' | 'members' | 'checkin' | 'notices' | 'settings';
type Mode = 'application' | 'preview';
type Item = { section: AdminSection; label: string; icon: IconName; href: string };

const applicationItems: Item[] = [
  { section: 'admin', label: 'ダッシュボード', icon: 'home', href: '/admin' },
  { section: 'lessons', label: 'レッスン管理', icon: 'calendar', href: '/admin?tab=lessons' },
  { section: 'members', label: '会員管理', icon: 'users', href: '/admin?tab=users' },
  ...(defaultBrand.features.enableQrCheckin
    ? [{ section: 'checkin' as const, label: 'チェックイン', icon: 'check' as const, href: '/admin/checkin' }]
    : []),
  { section: 'notices', label: 'お知らせ管理', icon: 'notice', href: '/admin?tab=announcements' },
  { section: 'settings', label: '設定・同期', icon: 'settings', href: '/admin?tab=settings' },
];

const previewItems: Item[] = [
  { section: 'admin', label: 'ダッシュボード', icon: 'home', href: '/ui-preview/admin' },
  { section: 'lessons', label: '予約・レッスン', icon: 'calendar', href: '/ui-preview/booking' },
  { section: 'members', label: '会員', icon: 'users', href: '/ui-preview/members' },
];

export function useAdminSection(mode: Mode, current?: AdminSection): AdminSection {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (mode === 'preview') return current || 'admin';
  if (pathname === '/admin/checkin') return 'checkin';
  const tab = searchParams.get('tab');
  if (tab === 'lessons') return 'lessons';
  if (tab === 'users') return 'members';
  if (tab === 'announcements') return 'notices';
  if (tab === 'settings') return 'settings';
  return 'admin';
}

async function logout() {
  await supabase.auth.signOut();
  window.location.href = '/login';
}

/** Stitchを参照したテキスト付き管理サイドバー。 */
export function AdminSidebar({ mode = 'application', current }: { mode?: Mode; current?: AdminSection }) {
  const active = useAdminSection(mode, current);
  const items = mode === 'application' ? applicationItems : previewItems;
  return (
    <aside className="admin-sidebar" aria-label="管理ナビゲーション">
      <div>
      <div className="admin-sidebar-header">
        <Link href={items[0].href} aria-label={`${defaultBrand.name} 管理ダッシュボード`}><strong>{defaultBrand.shortName} Yoga</strong></Link>
      </div>
      <nav className="admin-nav">
        {items.map((item) => (
          <Link key={item.section} className="admin-nav-link" aria-label={item.label} aria-current={active === item.section ? 'page' : undefined} href={item.href}>
            <Icon name={item.icon} size={18} /><span>{item.label}</span>
          </Link>
        ))}
      </nav>
      </div>
      <div className="admin-nav-bottom">
        <div className="admin-user-actions">
        {mode === 'application' && (
          <button type="button" className="admin-user-logout" aria-label="ログアウト" onClick={logout}>
            <Icon name="logout" size={19} /><span>ログアウト</span>
          </button>
        )}
        </div>
      </div>
    </aside>
  );
}

export function MobileAdminBar({ mode = 'application', current }: { mode?: Mode; current?: AdminSection }) {
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const active = useAdminSection(mode, current);
  const items = mode === 'application' ? applicationItems : previewItems;

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      <div data-global-mobile-header className="mobile-admin-bar">
        <div className="mobile-admin-identity"><strong>{defaultBrand.shortName} Yoga</strong></div>
      </div>
      <nav ref={menuRef} id="mobile-admin-menu" className={`mobile-admin-menu ${open ? 'is-open' : ''}`} aria-label="管理メニュー" aria-hidden={!open}>
        <div className="mobile-admin-menu-inner">
          <p className="mobile-admin-menu-label">ADMIN MENU</p>
          <div className="mobile-admin-menu-grid">
            {items.map((item) => (
              <Link key={item.section} href={item.href} aria-current={active === item.section ? 'page' : undefined} onClick={() => setOpen(false)}>
                <Icon name={item.icon} size={18} /><span>{item.label}</span>
              </Link>
            ))}
          </div>
          {mode === 'application' && (
            <div className="mobile-admin-account-actions">
              <Link href="/booking" onClick={() => setOpen(false)}><Icon name="account" /><span>利用者画面へ</span></Link>
              <button type="button" onClick={logout}><Icon name="logout" /><span>ログアウト</span></button>
            </div>
          )}
        </div>
      </nav>
      <div className="mobile-admin-menu-trigger">
        <MobileMenuButton open={open} onToggle={() => setOpen((value) => !value)} controls="mobile-admin-menu" buttonRef={menuButtonRef} />
      </div>
    </>
  );
}

/** Sticky page bar inside the admin content area. */
export function AdminTopbar({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="admin-topbar">
      <div className="crumb">{defaultBrand.shortName} 管理 / <strong>{title}</strong></div>
      <div className="row">{children}</div>
    </header>
  );
}
