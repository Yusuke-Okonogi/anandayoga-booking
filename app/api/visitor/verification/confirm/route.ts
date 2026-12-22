import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { enforceRateLimit, isUuid } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport, mailFrom } from '@/lib/server/mailer';
import { RESERVATION_ERROR_MESSAGES } from '@/lib/shared/reservation-errors';
import { escapeHtml } from '@/lib/shared/security-utils';
import {
  appUrl, formatJst, hashVerificationCode, isVerificationCode, newCancelToken, reservedMailHtml, rpcErrorResponse, visitorSecret,
} from '@/lib/server/visitor';
import { bookingWindowError, isWithinBookingWindow } from '@/lib/shared/booking-window';

export const dynamic = 'force-dynamic';

type CheckResult = {
  status: 'verified' | 'invalid' | 'locked' | 'expired' | 'already_used' | 'not_found' | 'member_exists';
  remaining?: number;
  email?: string; full_name?: string; phone?: string | null; lesson_id?: string; account?: 'none' | 'visitor';
};

const CHECK_RESPONSES: Record<Exclude<CheckResult['status'], 'verified' | 'invalid'>, [string, number]> = {
  locked: [RESERVATION_ERROR_MESSAGES.TOO_MANY_ATTEMPTS, 429],
  expired: [RESERVATION_ERROR_MESSAGES.CODE_EXPIRED, 410],
  already_used: [RESERVATION_ERROR_MESSAGES.VERIFICATION_ALREADY_USED, 409],
  not_found: [RESERVATION_ERROR_MESSAGES.VERIFICATION_NOT_FOUND, 404],
  member_exists: [RESERVATION_ERROR_MESSAGES.MEMBER_EXISTS, 409],
};

// Step 2: verify the code, then (only now) find or create the visitor account
// and book through visitor_reserve_verified. Name / email / phone come from the
// verification row stored at step 1, never from this request.
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'visitor-verification-confirm', 20, 15 * 60_000);
  if (limited) return limited;
  const secret = visitorSecret();
  if (!secret) return NextResponse.json({ error: 'ビジター予約は現在利用できません。' }, { status: 503 });

  const body = await request.json().catch(() => null);
  const verificationId = body?.verificationId;
  const code = body?.code;
  if (!isUuid(verificationId) || !isVerificationCode(code)) {
    return NextResponse.json({ error: '6桁の確認コードを入力してください。' }, { status: 400 });
  }

  const admin = createSupabaseAdmin();
  const { data: checkData, error: checkError } = await admin.rpc('visitor_verification_check', {
    p_id: verificationId, p_code_hash: hashVerificationCode(secret, verificationId, code),
  });
  if (checkError) {
    console.error('visitor_verification_check failed', checkError.code);
    return NextResponse.json({ error: '確認に失敗しました。' }, { status: 500 });
  }
  const check = checkData as CheckResult;
  if (check.status === 'invalid') {
    return NextResponse.json({ error: `確認コードが正しくありません（残り${check.remaining}回）。`, code: 'INVALID_CODE', remaining: check.remaining }, { status: 400 });
  }
  if (check.status !== 'verified') {
    const [message, status] = CHECK_RESPONSES[check.status];
    return NextResponse.json({ error: message, code: check.status.toUpperCase(), ...(check.status === 'member_exists' ? { action: 'login' } : {}) }, { status });
  }

  const email = check.email!;
  const fullName = check.full_name!;

  const { data: lessonForWindow } = await admin.from('lessons').select('start_time,type').eq('id', check.lesson_id!).maybeSingle();
  // Only the 45-day window is checked here; lesson existence/type stay with the RPC.
  if (lessonForWindow && lessonForWindow.type !== 'personal' && !isWithinBookingWindow(lessonForWindow.start_time)) return NextResponse.json({ error: bookingWindowError() }, { status: 409 });

  // Account: reuse a visitor-only account, or create one now that the address is proven.
  let userId: string | null = null;
  let createdNow = false;
  if (check.account === 'visitor') {
    const { data: existing } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    userId = existing?.id ?? null;
  } else {
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password: randomBytes(24).toString('base64url'), email_confirm: true, user_metadata: { full_name: fullName },
    });
    if (createError || !created.user) {
      console.error('visitor account creation failed', createError?.code);
      return NextResponse.json({ error: '予約処理に失敗しました。' }, { status: 500 });
    }
    userId = created.user.id;
    createdNow = true;
    const { error: profileError } = await admin.from('profiles')
      .update({ full_name: fullName, phone: check.phone ?? null, tags: ['ビジター'], training_status: '未受講' })
      .eq('id', userId);
    if (profileError) {
      await removeAccount(admin, userId);
      return NextResponse.json({ error: '予約処理に失敗しました。' }, { status: 500 });
    }
  }
  if (!userId) return NextResponse.json({ error: '予約処理に失敗しました。' }, { status: 500 });

  const cancel = newCancelToken();
  const { data: reservationId, error: reserveError } = await admin.rpc('visitor_reserve_verified', {
    p_id: verificationId, p_user_id: userId, p_cancel_token_hash: cancel.hash,
  });
  if (reserveError) {
    if (createdNow) await removeAccount(admin, userId);
    const mapped = rpcErrorResponse(reserveError);
    if (mapped) return mapped;
    console.error('visitor_reserve_verified failed', reserveError.code);
    return NextResponse.json({ error: '予約処理に失敗しました。' }, { status: 500 });
  }

  const { data: lesson } = await admin.from('lessons')
    .select('title,start_time,instructor_name,cancel_deadline')
    .eq('id', check.lesson_id!)
    .single();
  const cancelUrl = `${appUrl()}/visitor/cancel#token=${cancel.token}`;
  let mailSent = true;
  try {
    const transport = createMailTransport();
    await transport.sendMail({
      from: mailFrom(),
      to: email,
      subject: '【Ananda Yoga】レッスン予約完了のお知らせ',
      html: reservedMailHtml(fullName, lesson!.title, lesson!.start_time, lesson!.instructor_name, lesson!.cancel_deadline, cancelUrl),
    });
    const adminEmail = 'reserve@ananda-yogaschool.com';
    if (adminEmail) {
      await transport.sendMail({
        from: mailFrom('Ananda Yoga System'),
        to: adminEmail,
        subject: `【ビジター予約】${fullName}様 - ${lesson!.title}`,
        html: `<p>ビジター予約（メール確認済み）</p><p>お名前: ${escapeHtml(fullName)}<br>Email: ${escapeHtml(email)}<br>電話: ${escapeHtml(check.phone || 'なし')}<br>クラス: ${escapeHtml(lesson!.title)}<br>日時: ${escapeHtml(formatJst(lesson!.start_time))}</p>`,
      });
    }
  } catch (mailError) {
    // The booking stands; the visitor is told to contact the studio to cancel.
    mailSent = false;
    console.error('visitor reservation mail failed', mailError instanceof Error ? mailError.message : 'unknown');
  }

  return NextResponse.json(
    { success: true, reservationId, mailSent, lesson: { title: lesson!.title, startTime: lesson!.start_time, cancelDeadline: lesson!.cancel_deadline } },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

async function removeAccount(admin: ReturnType<typeof createSupabaseAdmin>, userId: string) {
  await admin.from('profiles').delete().eq('id', userId);
  await admin.auth.admin.deleteUser(userId);
}
