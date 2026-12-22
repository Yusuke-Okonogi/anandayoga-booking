import { NextResponse } from 'next/server';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { cleanSingleLine, cleanText, enforceRateLimit, isEmail, isUuid } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport, mailFrom } from '@/lib/server/mailer';
import {
  codeMailHtml, hashVerificationCode, isPhone, memberNoticeMailHtml, newVerificationCode, newVerificationId, padResponse,
  rpcErrorResponse, visitorSecret,
} from '@/lib/server/visitor';
import { bookingWindowError, isWithinBookingWindow } from '@/lib/shared/booking-window';

export const dynamic = 'force-dynamic';

// Step 1 of visitor booking: validate input, record a hashed one-time code and
// email it. No auth account is created here.
// Phase 1.6: the response never reveals whether the address is registered.
// Registered addresses get a login notice by mail instead of a code; the API
// answer, status code, limits and (padded) timing are the same either way.
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const startedAt = Date.now();
  const respond = (body: object, status = 200) =>
    padResponse(startedAt, NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } }));

  const limited = enforceRateLimit(request, 'visitor-verification-start', 5, 15 * 60_000);
  if (limited) return padResponse(startedAt, limited);
  const secret = visitorSecret();
  if (!secret) return respond({ error: 'ビジター予約は現在利用できません。' }, 503);

  const body = await request.json().catch(() => null);
  const fullName = cleanSingleLine(body?.fullName, 100);
  const email = cleanText(body?.email, 254)?.toLowerCase() ?? null;
  const phoneRaw = typeof body?.phone === 'string' ? body.phone.trim() : '';
  const phone = phoneRaw ? cleanSingleLine(phoneRaw, 30) : null;
  const lessonId = body?.lessonId;
  if (!fullName || !email || !isEmail(email) || !isUuid(lessonId) || (phoneRaw && (!phone || !isPhone(phone)))) {
    return respond({ error: '入力内容を確認してください。' }, 400);
  }

  const admin = createSupabaseAdmin();
  const { data: lessonForWindow } = await admin.from('lessons').select('start_time,type').eq('id', lessonId).maybeSingle();
  // Only the 45-day window is checked here; lesson existence/type stay with the RPC (NOT_RESERVABLE etc.).
  if (lessonForWindow && lessonForWindow.type !== 'personal' && !isWithinBookingWindow(lessonForWindow.start_time)) return respond({ error: bookingWindowError() }, 409);
  const verificationId = newVerificationId();
  const code = newVerificationCode();
  const { data, error } = await admin.rpc('visitor_verification_start', {
    p_id: verificationId, p_email: email, p_full_name: fullName, p_phone: phone,
    p_lesson_id: lessonId, p_code_hash: hashVerificationCode(secret, verificationId, code),
  });
  if (error) {
    const mapped = rpcErrorResponse(error);
    if (mapped) return padResponse(startedAt, mapped);
    console.error('visitor_verification_start failed', error.code);
    return respond({ error: '確認コードを発行できませんでした。' }, 500);
  }
  const result = data as { expires_at: string; purpose: 'booking' | 'member_notice' };

  const { data: lesson } = await admin.from('lessons').select('title,start_time').eq('id', lessonId).single();
  const lessonTitle = lesson?.title || '';
  const lessonStart = lesson?.start_time || new Date().toISOString();
  try {
    await createMailTransport().sendMail(result.purpose === 'member_notice'
      ? { from: mailFrom(), to: email, subject: '【Ananda Yoga】ご予約について（ログインのご案内）', html: memberNoticeMailHtml(lessonTitle, lessonStart) }
      : { from: mailFrom(), to: email, subject: '【Ananda Yoga】ビジター予約の確認コード', html: codeMailHtml(fullName, code, lessonTitle, lessonStart) });
  } catch (mailError) {
    console.error('verification mail failed', mailError instanceof Error ? mailError.message : 'unknown');
    return respond({ error: '確認メールを送信できませんでした。再送をお試しください。', verificationId }, 502);
  }

  return respond({ verificationId, expiresAt: result.expires_at });
}
