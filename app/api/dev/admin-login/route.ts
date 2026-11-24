import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { isApprovedDevelopmentSupabaseUrl, isLoopbackHostHeader, isLoopbackSupabaseUrl, sameOrigin } from '@/lib/shared/dev-auth';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { enforceRateLimit } from '@/lib/server/security';

export const dynamic = 'force-dynamic';

const notFound = () => new NextResponse('Not Found', { status: 404 });
const json = (body: object, status: number) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

const AUTH_FAILED =
  '開発用管理者の認証に失敗しました。メールアドレスとパスワードを確認してください。' +
  '入力欄を空のまま押すと、.env.local の DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD でログインします。';

// Development-only admin sign-in through the regular Supabase Auth password
// grant. Two modes:
//   * credentials typed on the login page  -> { email, password }
//   * one-click (both fields left empty)    -> {} : uses DEV_ADMIN_EMAIL /
//     DEV_ADMIN_PASSWORD from the server env; loopback Supabase + loopback
//     Host + same-origin only, so it cannot be used from the LAN or another site.
// The returned session is the admin user's own session: RLS and is_admin()
// apply unchanged. Passwords and keys are never logged or returned.
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== 'development') return notFound();

  const limited = enforceRateLimit(request, 'dev-admin-login', 5, 60_000);
  if (limited) return limited;

  const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serverUrl = process.env.SUPABASE_URL || publicUrl;
  const approvedDevelopmentUrl = process.env.DEV_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!publicUrl || !serverUrl || !sameOrigin(publicUrl, serverUrl)) {
    return json({ error: 'Supabase接続設定が一致していません。' }, 403);
  }
  if (!isApprovedDevelopmentSupabaseUrl(publicUrl, approvedDevelopmentUrl)) {
    return json({ error: 'このSupabase接続先は開発用として許可されていません。' }, 403);
  }
  if (!anonKey || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: '開発用管理者ログインが設定されていません。' }, 503);
  }

  const body = await request.json().catch(() => null);
  let email = typeof body?.email === 'string' ? body.email.trim() : '';
  let password = typeof body?.password === 'string' ? body.password : '';

  if (!email && !password) {
    const host = request.headers.get('host');
    const origin = request.headers.get('origin');
    if (!isLoopbackSupabaseUrl(publicUrl) || !isLoopbackHostHeader(host)) {
      return json({ error: 'ワンクリック開発ログインは localhost からローカルSupabaseに接続している場合のみ使えます。' }, 403);
    }
    if (origin && !isLoopbackHostHeader(new URL(origin).host)) {
      return json({ error: '別サイトからのリクエストは受け付けません。' }, 403);
    }
    email = process.env.DEV_ADMIN_EMAIL?.trim() || '';
    password = process.env.DEV_ADMIN_PASSWORD || '';
    if (!email || !password) {
      return json({ error: '.env.local に DEV_ADMIN_EMAIL と DEV_ADMIN_PASSWORD が設定されていません。' }, 503);
    }
  } else if (!email || !password) {
    return json({ error: 'メールアドレスとパスワードを両方入力するか、両方空のまま押してください。' }, 400);
  }
  if (email.length > 254 || password.length > 1024) return json({ error: AUTH_FAILED }, 400);

  const authClient = createClient(serverUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error || !data.user || !data.session) return json({ error: AUTH_FAILED }, 401);

  const admin = createSupabaseAdmin();
  const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', data.user.id).single();
  if (profileError || profile?.role !== 'admin') {
    await authClient.auth.signOut();
    return json({ error: '管理者権限がありません。' }, 403);
  }

  return json({ accessToken: data.session.access_token, refreshToken: data.session.refresh_token }, 200);
}
