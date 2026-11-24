import { NextResponse } from 'next/server';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { enforceRateLimit, isUuid } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport } from '@/lib/server/mailer';
import {
  codeMailHtml, hashVerificationCode, memberNoticeMailHtml, newVerificationCode, padResponse, rpcErrorResponse, visitorSecret,
} from '@/lib/server/visitor';

export const dynamic = 'force-dynamic';

// Issues a new code for an open verification. Limits (max sends, cooldown,
// attempts) are enforced by visitor_verification_resend in the DB. The
// address is the one stored at step 1; the client cannot change it.
// Registered addresses receive the login notice again (same response).
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const startedAt = Date.now();
  const respond = (body: object, status = 200) =>
    padResponse(startedAt, NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } }));

  const limited = enforceRateLimit(request, 'visitor-verification-resend', 10, 15 * 60_000);
  if (limited) return padResponse(startedAt, limited);
  const secret = visitorSecret();
  if (!secret) return respond({ error: 'ビジター予約は現在利用できません。' }, 503);

  const body = await request.json().catch(() => null);
  const verificationId = body?.verificationId;
  if (!isUuid(verificationId)) return respond({ error: '入力内容を確認してください。' }, 400);

  const admin = createSupabaseAdmin();
  const code = newVerificationCode();
  const { data, error } = await admin.rpc('visitor_verification_resend', {
    p_id: verificationId, p_code_hash: hashVerificationCode(secret, verificationId, code),
  });
  if (error) {
    const mapped = rpcErrorResponse(error);
    if (mapped) return padResponse(startedAt, mapped);
    console.error('visitor_verification_resend failed', error.code);
    return respond({ error: '確認コードを再送できませんでした。' }, 500);
  }
  const result = data as { expires_at: string; purpose: 'booking' | 'member_notice' };

  const { data: verification } = await admin
    .from('visitor_verifications')
    .select('email,full_name,lessons(title,start_time)')
    .eq('id', verificationId)
    .single();
  if (!verification) return respond({ error: '確認手続きが見つかりません。' }, 404);
  const lesson = Array.isArray(verification.lessons) ? verification.lessons[0] : verification.lessons;
  const lessonTitle = lesson?.title || '';
  const lessonStart = lesson?.start_time || new Date().toISOString();
  try {
    await createMailTransport().sendMail(result.purpose === 'member_notice'
      ? { from: `"Ananda Yoga" <${process.env.SMTP_USER}>`, to: verification.email, subject: '【Ananda Yoga】ご予約について（ログインのご案内）', html: memberNoticeMailHtml(lessonTitle, lessonStart) }
      : { from: `"Ananda Yoga" <${process.env.SMTP_USER}>`, to: verification.email, subject: '【Ananda Yoga】ビジター予約の確認コード（再送）', html: codeMailHtml(verification.full_name, code, lessonTitle, lessonStart) });
  } catch {
    return respond({ error: '確認メールを送信できませんでした。' }, 502);
  }
  return respond({ expiresAt: result.expires_at });
}
