import 'server-only';
import { NextResponse } from 'next/server';
import { createSupabaseAdmin } from './supabase-admin';
export { cleanSingleLine, cleanText, escapeHtml, isEmail, isUuid } from '@/lib/shared/security-utils';

type RateEntry = { count: number; resetAt: number };
const rateStore = new Map<string, RateEntry>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip') || 'unknown';
}

export function enforceRateLimit(request: Request, scope: string, limit: number, windowMs: number): NextResponse | null {
  const now = Date.now();
  const key = `${scope}:${clientKey(request)}`;
  const current = rateStore.get(key);
  if (!current || current.resetAt <= now) {
    rateStore.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  if (current.count >= limit) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil((current.resetAt - now) / 1000)) } },
    );
  }
  current.count += 1;
  return null;
}

export async function requireUser(request: Request) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice(7).trim();
  if (!token) return null;
  const admin = createSupabaseAdmin();
  const { data, error } = await admin.auth.getUser(token);
  return error || !data.user ? null : data.user;
}

export async function requireAdmin(request: Request) {
  const user = await requireUser(request);
  if (!user) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };

  const admin = createSupabaseAdmin();
  const { data: profile, error } = await admin.from('profiles').select('role').eq('id', user.id).single();
  if (error || profile?.role !== 'admin') {
    return { error: NextResponse.json({ error: 'Administrator permission required' }, { status: 403 }) };
  }
  return { user, admin };
}
