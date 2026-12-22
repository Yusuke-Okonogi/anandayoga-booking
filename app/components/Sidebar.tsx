'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { authHeaders } from '@/lib/client/auth-fetch';
import { isAppRoute } from '@/lib/ui/routes';
import { Icon, type IconName } from '@/app/components/ui/Icons';
import { useCurrentProfile } from '@/lib/client/current-profile';
import { memberLabel } from '@/lib/shared/member-name';

export default function Sidebar({ force = false }: { force?: boolean }) {
  const pathname = usePathname();
  // Shared, server-verified profile (one /api/me request for all nav components).
  const { userId: user, profile, sessionEmail } = useCurrentProfile();
  const [activeSection, setActiveSection] = useState('');

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', email: '', subject: '', body: '' });
  const [sendingContact, setSendingContact] = useState(false);

  useEffect(() => {
    if (pathname === '/') {
      const observerOptions = { root: null, rootMargin: '-40% 0px -50% 0px', threshold: 0 };
      const observerCallback = (entries: IntersectionObserverEntry[]) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        });
      };
      const observer = new IntersectionObserver(observerCallback, observerOptions);
      ['news', 'class', 'price', 'trial', 'access', 'instructor'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) observer.observe(el);
      });
      return () => observer.disconnect();
    } else {
      setActiveSection('');
    }

    return undefined;
  }, [pathname]);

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
      if (!res.ok) throw new Error('送信失敗');
      alert('お問い合わせを送信しました。');
      setContactModalOpen(false);
      setContactForm(prev => ({ ...prev, subject: '', body: '' }));
    } catch {
      alert('送信に失敗しました。');
    }
    setSendingContact(false);
  };

  // 通常メニュー（管理画面を除外）
  const menuItems: { href: string; label: string; id?: string; icon: IconName }[] = [
    { href: "/", label: "ホーム", icon: "home" },
    { href: "/program", label: "RYT200養成講座", icon: "users" },
    { href: "/#news", label: "お知らせ", id: "news", icon: "info" },
    { href: "/#class", label: "クラス・スケジュール", id: "class", icon: "calendar" },
    { href: "/#price", label: "料金", id: "price", icon: "notice" },
    { href: "/#trial", label: "体験レッスン", id: "trial", icon: "check" },
    { href: "/#access", label: "アクセス", id: "access", icon: "map" },
    { href: "/#instructor", label: "講師紹介", id: "instructor", icon: "users" },
  ];

  if (!force && isAppRoute(pathname)) return null;

  return (
    <div className="hidden lg:flex flex-col fixed top-0 left-0 h-screen w-[302px] p-4 z-50 pointer-events-none">
      <aside className="w-[270px] h-full bg-white rounded-[24px] shadow-[0_12px_32px_rgba(28,25,20,0.14)] flex flex-col pointer-events-auto overflow-hidden border border-stone-200 relative">
        
        {/* ヘッダーセクション（ロゴ＋管理者ステータス） */}
        <div className="px-[14px] pt-[18px] bg-white">
          <Link href="/" className="block hover:opacity-80 transition shrink-0" onClick={(event) => {
            setActiveSection('');
            if (pathname === '/') {
              event.preventDefault();
              window.history.replaceState(null, '', '/');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}>
            <div className="grid grid-cols-[3fr_1fr_1fr] items-center gap-2 w-full">
              <Image src="/img/logo.png" alt="Ananda Yoga" width={218} height={34} sizes="218px" className="w-full h-[34px] object-contain object-left" />
              <Image src="/img/rys200.png" alt="RYS200" width={34} height={34} className="w-full h-[34px] object-contain" />
              <Image src="/img/yoga_alliance.png" alt="Yoga Alliance" width={74} height={34} className="w-full h-[34px] object-contain" />
            </div>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-[14px] pt-[26px] pb-5 [&::-webkit-scrollbar]:hidden">
          <div className="grid grid-cols-1 gap-1">
            {menuItems.map((item) => (
              <NavItem 
                key={item.label}
                href={item.href} 
                label={item.label} 
                active={item.id ? (pathname === '/' && activeSection === item.id) : (item.href === '/' ? pathname === '/' && !activeSection : pathname === item.href)}
                icon={item.icon}
                onClick={(event) => {
                  if (item.href === '/' && pathname === '/') {
                    event.preventDefault();
                    setActiveSection('');
                    window.history.replaceState(null, '', '/');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else if (item.id) {
                    setActiveSection(item.id);
                  }
                }}
              />
            ))}
          </div>
        </nav>

        {/* フッター（予約・問合せ・ログイン） */}
        <div className="p-4 bg-white border-t border-stone-200 mt-auto space-y-2.5">
          <Link href="/booking" className="block w-full py-3 rounded-[6px] transition-colors text-sm font-bold text-center bg-[#EEA51A] text-stone-950 hover:bg-[#D99000]">
            レッスン予約
          </Link>
          {user && (
            <Link href="/mypage" data-sidebar-account className="sidebar-account flex min-w-0 items-center gap-2 rounded-[6px] bg-[#FFF8EA] px-2.5 py-2" aria-label={`ログイン中：${memberLabel(profile?.display_name)}さん（マイページへ）`}>
              <span className="sidebar-account-label shrink-0 text-[10px] font-bold">ログイン中</span>
              <span className="sidebar-account-name min-w-0 truncate text-xs font-bold" title={`${memberLabel(profile?.display_name)}さん`}>{memberLabel(profile?.display_name)}さん</span>
            </Link>
          )}
          {user ? (
            <div className="flex gap-2 w-full">
              <Link
                href="/mypage"
                className={`sidebar-mypage-link flex-1 flex items-center justify-center gap-2 py-2.5 rounded-[6px] border transition-colors text-xs font-bold ${pathname === '/mypage' ? 'is-active bg-[#1d1d1b] border-[#1d1d1b]' : 'bg-white border-stone-300 text-stone-600 hover:bg-stone-50'}`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                <span>マイページ</span>
              </Link>
              <button onClick={async () => { await supabase.auth.signOut(); window.location.href = '/'; }} className="w-11 flex items-center justify-center rounded-[6px] border border-stone-300 bg-white text-stone-500 hover:bg-stone-50 transition" aria-label="ログアウト">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              </button>
            </div>
          ) : (
            <Link href="/login" className="block w-full py-2.5 rounded-[6px] bg-white border border-stone-300 text-stone-800 text-center font-bold text-xs hover:bg-stone-50 transition">
              ログイン
            </Link>
          )}
          <button onClick={() => setContactModalOpen(true)} className="block w-full py-1.5 text-xs text-stone-500 hover:text-stone-900 underline underline-offset-4">
            お問い合わせ
          </button>
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-0.5 pt-1 text-[10px] leading-relaxed text-stone-400">
            <Link href="/terms" className="hover:text-stone-700 hover:underline">利用規約</Link>
            <Link href="/privacy" className="hover:text-stone-700 hover:underline">プライバシーポリシー</Link>
            <Link href="/tokushoho" className="hover:text-stone-700 hover:underline">特定商取引法に基づく表記</Link>
          </div>
        </div>

        {/* お問い合わせモーダル */}
        {contactModalOpen && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4 backdrop-blur-md pointer-events-auto" onClick={() => setContactModalOpen(false)}>
            <div className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl relative border border-stone-100" onClick={e => e.stopPropagation()}>
              <button onClick={() => setContactModalOpen(false)} className="absolute top-5 right-5 text-stone-400 hover:text-stone-950 transition-colors text-xl">✕</button>
              <h3 className="text-xl font-black text-stone-800 mb-6 flex items-center gap-2">✉️ お問い合わせ</h3>
              <form onSubmit={handleContactSubmit} className="space-y-4">
                {!user && (
                  <>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-stone-400 ml-1">お名前</p>
                      <input required placeholder="例：山田 太郎" className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl focus:border-[#EEA51A] focus:ring-1 focus:ring-[#EEA51A] focus:outline-none text-sm text-stone-900 font-medium placeholder:text-stone-300"
                        value={contactForm.name} onChange={e => setContactForm({...contactForm, name: e.target.value})} />
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-stone-400 ml-1">メールアドレス</p>
                      <input type="email" required placeholder="example@mail.com" className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl focus:border-[#EEA51A] focus:ring-1 focus:ring-[#EEA51A] focus:outline-none text-sm text-stone-900 font-medium placeholder:text-stone-300"
                        value={contactForm.email} onChange={e => setContactForm({...contactForm, email: e.target.value})} />
                    </div>
                  </>
                )}
                <div className="space-y-1">
                  <p className="text-[10px] font-bold text-stone-400 ml-1">件名</p>
                  <input required placeholder="ご用件を入力してください" className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl focus:border-[#EEA51A] focus:ring-1 focus:ring-[#EEA51A] focus:outline-none text-sm text-stone-900 font-medium placeholder:text-stone-300"
                    value={contactForm.subject} onChange={e => setContactForm({...contactForm, subject: e.target.value})} />
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] font-bold text-stone-400 ml-1">内容</p>
                  <textarea required rows={5} placeholder="こちらにお問い合わせ内容をご記入ください" className="w-full p-3 bg-stone-50 border border-stone-200 rounded-xl focus:border-[#EEA51A] focus:ring-1 focus:ring-[#EEA51A] focus:outline-none text-sm text-stone-900 font-medium placeholder:text-stone-300 leading-relaxed"
                    value={contactForm.body} onChange={e => setContactForm({...contactForm, body: e.target.value})} />
                </div>
                <div className="pt-4 flex gap-3">
                  <button type="button" onClick={() => setContactModalOpen(false)} className="flex-1 bg-stone-100 text-stone-500 font-bold py-3.5 rounded-xl hover:bg-stone-200 text-sm transition-colors">閉じる</button>
                  <button type="submit" disabled={sendingContact} className="flex-1 bg-[#EEA51A] text-white font-bold py-3.5 rounded-xl hover:bg-[#D99000] shadow-lg shadow-orange-200 disabled:opacity-50 transition-all text-sm transform active:scale-95">
                    {sendingContact ? '送信中...' : '送信する'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function NavItem({ href, label, active, icon, onClick }: { href: string; label: string; active: boolean; icon: IconName; onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <Link href={href || '#'} onClick={onClick} className="w-full h-full block">
      <div className={`flex items-center gap-3 min-h-10 px-3 rounded-[4px] transition-colors w-full
        ${active ? 'bg-[#1d1d1b] text-white font-bold' : 'text-stone-600 hover:bg-stone-50 hover:text-stone-900'}`}>
        <Icon name={icon} size={19} />
        <span className="text-[13px] leading-tight">{label}</span>
      </div>
    </Link>
  );
}
