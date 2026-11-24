'use client';

import Link from 'next/link';
import { useState } from 'react';
import { defaultBrand } from '@/lib/ui/brand';
import { Icon } from './Icons';

export type HeaderAccount = { name: string; isAdmin: boolean } | null;

type Props = {
  /** Path used to mark the active nav item. */
  current: string;
  account: HeaderAccount;
  onLogout?: () => void;
  /** Link targets; previews pass their own. */
  links?: { booking: string; mypage: string; admin: string; login: string };
};

const defaultLinks = { booking: '/booking', mypage: '/mypage', admin: '/admin', login: '/login' };

/** Header navigation for members / visitors: logo, lesson booking, my page, account. */
export function PublicHeader({ current, account, onLogout, links = defaultLinks }: Props) {
  const [open, setOpen] = useState(false);
  const nav = [
    { href: links.booking, label: 'レッスン予約' },
    { href: links.mypage, label: 'マイページ' },
  ];
  const isCurrent = (href: string) => current === href || current.startsWith(`${href}/`);
  const initial = account?.name?.trim().slice(0, 1) || '?';

  return (
    <>
      <header className="public-header">
        <div className="public-header-inner">
          <Link className="brand" href={links.booking} aria-label={`${defaultBrand.name} レッスン予約`}>
            <span className="brand-mark" aria-hidden="true">{defaultBrand.logoText}</span>
            <span className="brand-copy"><strong>{defaultBrand.name}</strong><span>レッスン予約</span></span>
          </Link>
          <nav className="public-nav" aria-label="メインナビゲーション">
            {nav.map((item) => (
              <Link key={item.href} className="nav-link" href={item.href} aria-current={isCurrent(item.href) ? 'page' : undefined}>{item.label}</Link>
            ))}
          </nav>
          <div className="header-actions">
            {account?.isAdmin && <Link className="button button-small" href={links.admin}>管理画面</Link>}
            {account ? (
              <>
                <span className="account-chip" title={account.name}><span className="avatar" aria-hidden="true">{initial}</span><span>{account.name}</span></span>
                {onLogout && <button type="button" className="button button-small button-ghost header-logout" onClick={onLogout}><Icon name="logout" size={16} /><span>ログアウト</span></button>}
              </>
            ) : (
              <>
                <Link className="button button-small button-ghost admin-login-link" href={links.login}>管理者ログイン</Link>
                <Link className="button button-small" href={links.login}>会員ログイン</Link>
              </>
            )}
            <button type="button" className="icon-button mobile-menu-button" aria-label="メニュー" aria-expanded={open} aria-controls="public-mobile-menu" onClick={() => setOpen((value) => !value)}>
              <Icon name={open ? 'close' : 'menu'} />
            </button>
          </div>
        </div>
      </header>
      {open && (
        <nav id="public-mobile-menu" className="mobile-menu" aria-label="モバイルナビゲーション">
          {nav.map((item) => (
            <Link key={item.href} href={item.href} aria-current={isCurrent(item.href) ? 'page' : undefined} onClick={() => setOpen(false)}>{item.label}</Link>
          ))}
          {account?.isAdmin && <Link href={links.admin} onClick={() => setOpen(false)}>管理画面</Link>}
          {account ? <button type="button" onClick={() => { setOpen(false); onLogout?.(); }}>ログアウト（{account.name}）</button> : <><Link href={links.login} onClick={() => setOpen(false)}>会員ログイン</Link><Link href={links.login} onClick={() => setOpen(false)}>管理者ログイン</Link></>}
        </nav>
      )}
    </>
  );
}
