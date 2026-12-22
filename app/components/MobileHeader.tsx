'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import { usePathname } from 'next/navigation';
import { authHeaders } from '@/lib/client/auth-fetch';
import { isAppRoute } from '@/lib/ui/routes';
import { useCurrentProfile } from '@/lib/client/current-profile';
import { MobileMenuButton } from './MobileMenuButton';
import { memberLabel } from '@/lib/shared/member-name';

const userIcon = (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
);

/**
 * Login state in the mobile header: a placeholder of the same size while the
 * session is being checked (no flicker between "ログイン" and the member chip),
 * then either the member chip (→ my page) or the login button. Updates at once
 * on sign-in / sign-out through useCurrentProfile's auth listener.
 */
function MobileAccountStatus({ status, signedIn, name }: { status: 'loading' | 'ready'; signedIn: boolean; name: string | null }) {
  if (status === 'loading') {
    return (
      <span className="flex h-9 w-[132px] max-w-[58vw] shrink items-center gap-2 rounded-full bg-stone-100 pl-1 pr-3" role="status">
        <span className="h-7 w-7 shrink-0 rounded-full bg-stone-200 motion-safe:animate-pulse" aria-hidden="true" />
        <span className="h-2.5 flex-1 rounded bg-stone-200 motion-safe:animate-pulse" aria-hidden="true" />
        <span className="sr-only">ログイン状態を確認しています</span>
      </span>
    );
  }
  if (signedIn) {
    const displayName = memberLabel(name);
    return (
      <Link
        href="/mypage"
        aria-label={`ログイン中：${displayName}さん（マイページへ）`}
        className="mh-chip flex h-9 min-w-0 max-w-[58vw] items-center gap-2 rounded-full border border-[#EEA51A]/50 bg-[#FFF8EA] pl-1 pr-3 text-left active:scale-[0.98] transition-transform"
      >
        <span className="mh-chip-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full">{userIcon}</span>
        <span className="flex min-w-0 flex-col leading-none">
          <span className="mh-chip-label text-[9px] font-bold tracking-wide">ログイン中</span>
          <span className="mh-chip-name mt-0.5 truncate text-[12px] font-bold">{displayName}さん</span>
        </span>
      </Link>
    );
  }
  return (
    <Link href="/login" className="mh-login flex h-9 shrink-0 items-center rounded-full px-4 text-[11px] font-bold shadow-sm">
      ログイン
    </Link>
  );
}

export default function MobileHeader({ force = false }: { force?: boolean }) {
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  // Shared, server-verified profile (one /api/me request for all nav components).
  const { userId: user, profile, sessionEmail, status } = useCurrentProfile();
  
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', email: '', subject: '', body: '' });
  const [sendingContact, setSendingContact] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  // メニュー開閉時のスクロール制御
  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? 'hidden' : '';
    if (!isMenuOpen) return;
    drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = '';
    };
  }, [isMenuOpen]);

  // ★ ページ遷移時にメニューを閉じる処理（これのみ pathname を監視）
  useEffect(() => {
    setIsMenuOpen(false);
  }, [pathname]);

  if (pathname === '/login') return null;

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/';
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingContact(true);
    try {
      const res = await fetch('/api/send-email', {
        method: 'POST',
        headers: user ? await authHeaders(true) : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'contact',
          userEmail: user ? (profile?.email || sessionEmail || '') : contactForm.email,
          userName: user ? (profile?.display_name || '') : contactForm.name,
          contactSubject: contactForm.subject,
          contactBody: contactForm.body
        }),
      });
      if (!res.ok) throw new Error();
      alert('送信しました。');
      setContactModalOpen(false);
    } catch {
      alert('送信に失敗しました。');
    }
    setSendingContact(false);
  };

  const menuItems: { href: string; label: string }[] = [
    { href: "/", label: "ホーム" },
    { href: "/#class", label: "クラス" },
    { href: "/#trial", label: "体験レッスン" },
    { href: "/#price", label: "料金" },
    { href: "/#instructor", label: "講師紹介" },
    { href: "/#access", label: "アクセス" },
    { href: "/#news", label: "お知らせ" },
  ];

  if (!force && isAppRoute(pathname)) return null;

  return (
    <>
      {/* トップヘッダー（スマホ・タブレットで画面上部に追従。PCでは非表示） */}
      <header data-global-mobile-header data-account-state={status === 'loading' ? 'loading' : user ? 'signed-in' : 'signed-out'} className="mobile-sticky-header lg:hidden flex items-center justify-between gap-3">
        <Link href="/" className="shrink-0" aria-label="Ananda Yoga ホーム">
          <Image src="/img/logo.png" alt="Ananda Yoga" width={154} height={24} className="h-6 w-auto" />
        </Link>
        <MobileAccountStatus status={status} signedIn={Boolean(user)} name={profile?.display_name ?? null} />
      </header>

      {/* メニューオーバーレイ */}
      <div ref={drawerRef} id="public-mobile-drawer" className={`lg:hidden fixed inset-0 z-[90] bg-[#faf9f7] transition-all duration-200 ${isMenuOpen ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'}`} aria-hidden={!isMenuOpen}>
        <div className="h-full w-full max-w-md mx-auto flex flex-col px-7 pt-14 pb-28 overflow-y-auto">
          
          <p className="mb-3 text-center text-[10px] font-bold tracking-[0.14em] text-[#a99e94]">MAIN MENU</p>
          <div className="grid grid-cols-2 gap-2 mb-7">
            {menuItems.map((item) => (
              <Link 
                key={item.href}
                href={item.href}
                onClick={(event) => {
                  setIsMenuOpen(false);
                  if (item.href === '/' && pathname === '/') {
                    event.preventDefault();
                    window.history.replaceState(window.history.state, '', '/');
                    window.scrollTo({ top: 0, behavior: 'instant' });
                  }
                }}
                className="flex min-h-14 items-center justify-center rounded-xl border border-stone-200 bg-white px-3 text-center text-[13px] font-bold text-stone-700 shadow-sm"
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="space-y-2.5">
            <Link href="/booking" onClick={() => setIsMenuOpen(false)} className="block w-full rounded-xl bg-[#f5a712] py-4 text-center text-sm font-bold text-white shadow-sm">
              予約カレンダー
            </Link>
            <button onClick={() => { setIsMenuOpen(false); setContactModalOpen(true); }} className="block w-full rounded-xl border border-stone-200 bg-white py-3.5 text-center text-sm font-bold text-stone-700 shadow-sm">お問合せ</button>
            {user ? (
              <div className="flex gap-2 pt-2">
                <Link href="/mypage" onClick={() => setIsMenuOpen(false)} className="flex-1 flex flex-col items-center justify-center py-3 bg-white border border-stone-200 text-stone-600 rounded-xl shadow-sm">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                  <span className="text-[8px] font-bold uppercase mt-0.5">Mypage</span>
                </Link>
                <button onClick={handleLogout} className="flex-1 flex flex-col items-center justify-center py-3 bg-stone-200 text-stone-600 rounded-xl shadow-sm">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                  <span className="text-[8px] font-bold uppercase mt-0.5">Logout</span>
                </button>
              </div>
            ) : (
              <Link href="/login" onClick={() => setIsMenuOpen(false)} className="block w-full rounded-xl border border-stone-300 bg-white py-3 text-center text-sm font-bold text-stone-800 shadow-sm mt-2">
                ログイン / 会員登録
              </Link>
            )}
          </div>

          <div className="mt-auto pt-12 flex justify-center gap-4 opacity-30 grayscale scale-90">
            <Image src="/img/rys200.png" alt="" width={24} height={24} className="h-6 w-auto" />
            <Image src="/img/yoga_alliance.png" alt="" width={52} height={24} className="h-6 w-auto" />
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-stone-500">
            <Link href="/terms" onClick={() => setIsMenuOpen(false)} className="underline-offset-4 hover:underline">利用規約</Link>
            <Link href="/privacy" onClick={() => setIsMenuOpen(false)} className="underline-offset-4 hover:underline">プライバシーポリシー</Link>
            <Link href="/tokushoho" onClick={() => setIsMenuOpen(false)} className="underline-offset-4 hover:underline">特定商取引法に基づく表記</Link>
          </div>
          <p className="text-center text-[9px] text-stone-400 mt-4 tracking-[0.2em] font-medium uppercase">© 2026 ANANDA YOGA</p>
        </div>
      </div>

      {/* Mobile bottom bar on every page with this header (public pages, booking, my page, visitor):
          体験レッスン | MENU | WEB予約. Styles: .program-mobile-cta in app/globals.css. */}
      <nav className={`program-mobile-cta lg:hidden${isMenuOpen ? ' is-menu-open' : ''}`} aria-label="固定メニュー（体験レッスン・WEB予約）">
        <Link href="/#trial" className="program-mobile-cta__link" onClick={() => setIsMenuOpen(false)}>
          {/* sprout: the first step */}
          <svg className="program-mobile-cta__icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20v-8" /><path d="M12 12c0-3.6-2.6-6-6.5-6 0 3.6 2.6 6 6.5 6Z" /><path d="M12 14c0-3 2.2-5 5.5-5 0 3-2.2 5-5.5 5Z" /><path d="M8 20h8" /></svg>
          <span>体験レッスン</span>
        </Link>
        <span className="program-mobile-cta__menu-slot" aria-hidden="true" />
        <Link href="/booking" className="program-mobile-cta__link" onClick={() => setIsMenuOpen(false)}>
          {/* calendar with a check */}
          <svg className="program-mobile-cta__icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16" /><path d="M8.5 3.5v4M15.5 3.5v4" /><path d="m9.5 15 1.8 1.8 3.4-3.6" /></svg>
          <span>WEB予約</span>
        </Link>
        <MobileMenuButton placement="program-bar" open={isMenuOpen} onToggle={() => setIsMenuOpen((open) => !open)} controls="public-mobile-drawer" buttonRef={menuButtonRef} />
      </nav>

      {/* お問合せモーダル */}
      {contactModalOpen && (
        <div className="fixed inset-0 z-[10002] bg-black/60 backdrop-blur-sm flex items-end justify-center pointer-events-auto" onClick={() => setContactModalOpen(false)}>
          <div className="bg-white w-full max-w-md rounded-t-[32px] p-8 pb-12 shadow-2xl relative" onClick={e => e.stopPropagation()}>
            <button onClick={() => setContactModalOpen(false)} className="absolute top-6 right-6 text-stone-400 text-xl">✕</button>
            <h3 className="text-xl font-black text-stone-800 mb-6 flex items-center gap-2">✉️ お問い合わせ</h3>
            <form onSubmit={handleContactSubmit} className="space-y-4">
              <input required placeholder="お名前" className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#EEA51A] outline-none" value={contactForm.name} onChange={e => setContactForm({...contactForm, name: e.target.value})} />
              <input type="email" required placeholder="メールアドレス" className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#EEA51A] outline-none" value={contactForm.email} onChange={e => setContactForm({...contactForm, email: e.target.value})} />
              <textarea required rows={4} placeholder="お問い合わせ内容" className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#EEA51A] outline-none" value={contactForm.body} onChange={e => setContactForm({...contactForm, body: e.target.value})} />
              <button type="submit" disabled={sendingContact} className="w-full py-4 bg-[#EEA51A] text-white font-black rounded-2xl shadow-lg active:scale-95 transition-transform">{sendingContact ? '送信中...' : '送信する'}</button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
