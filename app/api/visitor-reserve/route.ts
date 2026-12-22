import { randomBytes } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { cleanSingleLine, cleanText, enforceRateLimit, isEmail, isUuid } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport, mailFrom } from '@/lib/server/mailer';
import { escapeHtml } from '@/lib/shared/security-utils';
import { formatJst, isPhone } from '@/lib/server/visitor';
import { bookingWindowError, isWithinBookingWindow } from '@/lib/shared/booking-window';

export const dynamic = 'force-dynamic';

// Compatibility path for the production schema that predates the verification RPCs.
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'visitor-reserve-compat', 5, 15 * 60_000);
  if (limited) return limited;
  const body = await request.json().catch(() => null);
  const fullName = cleanSingleLine(body?.fullName, 100);
  const email = cleanText(body?.email, 254)?.toLowerCase() ?? null;
  const phoneRaw = typeof body?.phone === 'string' ? body.phone.trim() : '';
  const phone = phoneRaw ? cleanSingleLine(phoneRaw, 30) : null;
  const lessonId = body?.lessonId;
  if (!fullName || !email || !isEmail(email) || !isUuid(lessonId) || (phoneRaw && (!phone || !isPhone(phone)))) {
    return NextResponse.json({ error: '入力内容を確認してください。' }, { status: 400 });
  }

  const admin = createSupabaseAdmin();
  const { data: lesson, error: lessonError } = await admin.from('lessons')
    .select('id,title,start_time,instructor_name,capacity,type').eq('id', lessonId).single();
  if (lessonError || !lesson || lesson.type === 'personal') return NextResponse.json({ error: '予約対象のレッスンが見つかりません。' }, { status: 404 });
  if (!isWithinBookingWindow(lesson.start_time)) return NextResponse.json({ error: bookingWindowError() }, { status: 409 });
  if (new Date(lesson.start_time).getTime() - Date.now() <= 60 * 60_000) return NextResponse.json({ error: '予約受付時間を過ぎています。' }, { status: 409 });
  const { count } = await admin.from('reservations').select('id', { count: 'exact', head: true })
    .eq('lesson_id', lessonId).neq('status', 'cancelled');
  if ((count ?? 0) >= (lesson.capacity ?? 5)) return NextResponse.json({ error: 'このレッスンは満席です。' }, { status: 409 });

  const { data: existing } = await admin.from('profiles').select('id,tags').eq('email', email).maybeSingle();
  const tags = Array.isArray(existing?.tags) ? existing.tags : [];
  if (existing && !tags.includes('ビジター')) return NextResponse.json({ error: '会員登録済みのメールアドレスです。ログインして予約してください。', action: 'login' }, { status: 409 });

  let userId = existing?.id ?? null;
  let createdNow = false;
  if (!userId) {
    const { data: created, error } = await admin.auth.admin.createUser({
      email, password: randomBytes(24).toString('base64url'), email_confirm: true, user_metadata: { full_name: fullName },
    });
    if (error || !created.user) return NextResponse.json({ error: '予約者情報を作成できませんでした。' }, { status: 500 });
    userId = created.user.id;
    createdNow = true;
    const { error: profileError } = await admin.from('profiles').update({ full_name: fullName, phone, tags: ['ビジター'], training_status: '未受講' }).eq('id', userId);
    if (profileError) { await admin.auth.admin.deleteUser(userId); return NextResponse.json({ error: '予約者情報を作成できませんでした。' }, { status: 500 }); }
  }

  const { data: duplicate } = await admin.from('reservations').select('id').eq('lesson_id', lessonId).eq('user_id', userId).neq('status', 'cancelled').maybeSingle();
  if (duplicate) return NextResponse.json({ error: 'すでにこのレッスンを予約済みです。' }, { status: 409 });
  const { data: reservation, error: reserveError } = await admin.from('reservations')
    .insert({ user_id: userId, lesson_id: lessonId, status: 'confirmed' }).select('id').single();
  if (reserveError || !reservation) {
    if (createdNow) await admin.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: '予約処理に失敗しました。' }, { status: 500 });
  }

  after(async () => {
    try {
      const transport = createMailTransport();
    const detail = `<p>クラス: ${escapeHtml(lesson.title)}<br>日時: ${escapeHtml(formatJst(lesson.start_time))}<br>担当: ${escapeHtml(lesson.instructor_name || '未定')}</p>`;
    const deliveries = [transport.sendMail({ from: mailFrom(), to: email, subject: '【Ananda Yoga】レッスン予約完了のお知らせ', html: `<h2>${escapeHtml(fullName)} 様</h2><p>ご予約ありがとうございます。以下の内容で承りました。</p>${detail}<p>キャンセルはスタジオへご連絡ください。</p>` })];
    deliveries.push(transport.sendMail({ from: mailFrom('Ananda Yoga System'), to: 'reserve@ananda-yogaschool.com', subject: `【ビジター予約】${fullName}様 - ${lesson.title}`, html: `<p>ビジター予約が入りました。</p><p>お名前: ${escapeHtml(fullName)}<br>Email: ${escapeHtml(email)}<br>電話: ${escapeHtml(phone || 'なし')}</p>${detail}` }));
      await Promise.all(deliveries);
    } catch (error) {
      console.error('Deferred visitor reservation email failed', error instanceof Error ? error.message : 'Unknown error');
    }
  });
  return NextResponse.json({ success: true, reservationId: reservation.id, mailQueued: true }, { headers: { 'Cache-Control': 'no-store' } });
}
