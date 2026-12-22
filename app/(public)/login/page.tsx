'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { loadCurrentProfile } from '@/lib/client/current-profile';
import { blockedByMaintenance } from '@/lib/client/maintenance';

type Mode = 'login' | 'signup' | 'reset';

const TITLES: Record<Mode, [string, string]> = {
  login: ['ログイン', 'レッスンの予約・キャンセルにはログインが必要です。'],
  signup: ['会員登録', 'メールアドレスでアカウントを作成します。'],
  reset: ['パスワードの設定', 'ビジター利用の方・パスワードをお忘れの方'],
};

function toJapaneseError(message: string) {
  if (message.includes('Invalid login credentials')) return 'メールアドレスまたはパスワードが正しくありません。';
  if (message.includes('already registered')) return 'このメールアドレスは既に登録されています。';
  if (message.includes('Email not confirmed')) return 'メールアドレスの確認が完了していません。登録時にお送りした確認メールのリンクを開いてください（同じメールアドレスで新規登録をやり直すと、確認メールを再送できます）。';
  if (message.includes('User not found')) return 'ユーザーが見つかりませんでした。';
  return `エラー: ${message}`;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [mode, setMode] = useState<Mode>('login');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [devAdminLoading, setDevAdminLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const showMessage = (text: string, error: boolean) => { setMessage(text); setIsError(error); };
  const switchMode = (next: Mode) => { setMode(next); setMessage(''); };

  // Member login / sign-up / password reset (behaviour unchanged).
  const handleAuth = async (event: React.FormEvent) => {
    event.preventDefault();
    // Sign-up creates a profile row (auth trigger), so it pauses during maintenance.
    if (mode === 'signup' && blockedByMaintenance((m) => showMessage(m, true))) return;
    if (mode === 'signup' && !agreed) { showMessage('利用規約とプライバシーポリシーへの同意が必要です。', true); return; }
    setLoading(true);
    setMessage('');
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        // Role is resolved server-side (/api/me); the admin screen re-checks it anyway.
        const me = await loadCurrentProfile({ force: true });
        window.location.href = me.isAdmin ? '/admin' : '/booking';
        return;
      }
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName }, emailRedirectTo: `${window.location.origin}/mypage` },
        });
        if (error) throw error;
        if (!data.session) {
          // "Confirm email" is on: the account becomes usable only after the link in the e-mail is opened.
          // (Supabase answers the same way for an already registered address, so nothing is revealed.)
          showMessage('確認メールを送信しました。\nメール内のリンクを開いて登録を完了してください。\n届かない場合は迷惑メールフォルダもご確認ください。', false);
          return;
        }
        showMessage('登録が完了しました。', false);
        setTimeout(() => { router.push('/'); router.refresh(); }, 1000);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/update-password` });
        if (error) throw error;
        showMessage('パスワード設定メールを送信しました。\nメール内のリンクから設定を行ってください。', false);
      }
    } catch (error) {
      showMessage(toJapaneseError(error instanceof Error ? error.message : String(error)), true);
    } finally {
      setLoading(false);
    }
  };

  // Development-only admin sign-in (Phase 1.6). Both fields empty -> the server
  // uses DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD (localhost + local Supabase only).
  const handleDevAdminLogin = async () => {
    setDevAdminLoading(true);
    setMessage('');
    try {
      const response = await fetch('/api/dev/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(email || password ? { email, password } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.accessToken || !payload.refreshToken) throw new Error(payload.error || '開発用管理者ログインに失敗しました。');
      const { error } = await supabase.auth.setSession({ access_token: payload.accessToken, refresh_token: payload.refreshToken });
      if (error) throw error;
      window.location.href = '/admin';
    } catch (error) {
      showMessage(error instanceof Error ? error.message : '開発用管理者ログインに失敗しました。', true);
    } finally {
      setDevAdminLoading(false);
    }
  };

  const [title, subtitle] = TITLES[mode];

  return (
    <main className="auth-wrap">
      <section className="panel auth-card" aria-labelledby="auth-title">
        <div className="form-grid">
          <div>
            <h1 id="auth-title">{title}</h1>
            <p className="muted" style={{ marginTop: 4 }}>{subtitle}</p>
          </div>

          {mode !== 'reset' && (
            <>
              <button type="button" className="button button-large button-block" disabled title="LINE連携は一時停止中です">LINEでログイン（一時停止中）</button>
              <div className="auth-divider">またはメールアドレスで</div>
            </>
          )}

          <form className="form-grid" onSubmit={handleAuth}>
            {mode === 'signup' && (
              <label className="field"><span>お名前</span><input className="input" type="text" required placeholder="山田 花子" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></label>
            )}
            <label className="field"><span>メールアドレス</span><input className="input" type="email" required placeholder="example@email.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
            {mode !== 'reset' && (
              <label className="field"><span>パスワード</span><input className="input" type="password" required placeholder="6文字以上" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
            )}
            {mode === 'signup' && (
              <label className="checkbox"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span><a className="link-button" href="/terms" target="_blank" rel="noopener">利用規約</a> と <a className="link-button" href="/privacy" target="_blank" rel="noopener">プライバシーポリシー</a> に同意します</span></label>
            )}
            {message && <div className={`form-message${isError ? ' is-error' : ''}`} role={isError ? 'alert' : 'status'}>{message}</div>}
            <button type="submit" className="button button-dark button-large button-block" disabled={loading || (mode === 'signup' && !agreed)}>
              {loading ? '処理中…' : mode === 'login' ? 'ログイン' : mode === 'signup' ? '登録してはじめる' : '設定メールを送信'}
            </button>
          </form>

          {process.env.NODE_ENV === 'development' && mode === 'login' && (
            <div className="dev-box">
              <button type="button" className="button button-block" onClick={handleDevAdminLogin} disabled={loading || devAdminLoading}>
                {devAdminLoading ? '管理者としてログイン中…' : '管理者としてログイン'}
              </button>
              <small className="muted">開発環境のみ。入力欄が空なら .env.local の開発用管理者でログインします。</small>
            </div>
          )}

          <div className="auth-divider" />
          <div style={{ display: 'grid', gap: 8, justifyItems: 'center', fontSize: 13 }}>
            {mode === 'login' && (
              <>
                <button type="button" className="link-button" onClick={() => switchMode('signup')}>新規会員登録はこちら</button>
                <button type="button" className="link-button" style={{ color: 'var(--ui-text-muted)' }} onClick={() => switchMode('reset')}>パスワードを忘れた方 / ビジター利用の方</button>
              </>
            )}
            {mode !== 'login' && <button type="button" className="link-button" onClick={() => switchMode('login')}>ログイン画面へ戻る</button>}
            <Link className="muted" href="/booking" style={{ fontSize: 12 }}>ログインせずにレッスンを見る</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
