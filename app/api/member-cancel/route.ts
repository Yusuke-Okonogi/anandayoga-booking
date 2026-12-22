import { NextResponse } from 'next/server';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { enforceRateLimit, escapeHtml, isEmail, isUuid, requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport, mailFrom } from '@/lib/server/mailer';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'member-cancel-compat', 15, 10 * 60_000);
  if (limited) return limited;
  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: '再ログインしてください。' }, { status: 401 });

  const body = await request.json().catch(() => null);
  const reservationId = body?.reservationId;
  if (!isUuid(reservationId)) return NextResponse.json({ error: '予約を確認できません。' }, { status: 400 });

  const admin = createSupabaseAdmin();
  const { data: reservation, error: lookupError } = await admin.from('reservations')
    .select('id,status,user_id,lessons(title,start_time,instructor_name)')
    .eq('id', reservationId).eq('user_id', user.id).maybeSingle();
  if (lookupError || !reservation) return NextResponse.json({ error: '予約が見つかりません。' }, { status: 404 });
  if (reservation.status === 'cancelled') return NextResponse.json({ error: 'この予約はすでにキャンセルされています。' }, { status: 409 });
  if (reservation.status === 'attended') return NextResponse.json({ error: '受付済みの予約はキャンセルできません。' }, { status: 409 });

  const lesson = Array.isArray(reservation.lessons) ? reservation.lessons[0] : reservation.lessons;
  if (!lesson?.start_time) return NextResponse.json({ error: 'レッスンを確認できません。' }, { status: 404 });
  if (new Date(lesson.start_time).getTime() - Date.now() <= 60 * 60_000) {
    return NextResponse.json({ error: 'キャンセル受付時間を過ぎています（開始1時間前まで）。スタジオへご連絡ください。' }, { status: 409 });
  }

  const { data: cancelled, error } = await admin.from('reservations')
    .update({ status: 'cancelled' })
    .eq('id', reservationId).eq('user_id', user.id).eq('status', 'confirmed')
    .select('id').maybeSingle();
  if (error || !cancelled) {
    console.error('member compatibility cancellation failed', error?.code);
    return NextResponse.json({ error: 'キャンセル処理に失敗しました。' }, { status: 500 });
  }

  const { data: profile } = await admin.from('profiles').select('full_name,email').eq('id', user.id).maybeSingle();
  const userEmail = profile?.email && isEmail(profile.email) ? profile.email : user.email;
  const adminEmail = 'reserve@ananda-yogaschool.com';
  let mailSent = false;

  if (userEmail && isEmail(userEmail) && lesson) {
    const userName = profile?.full_name || '会員';
    const details = `<strong>クラス名:</strong> ${escapeHtml(lesson.title)}<br><strong>日時:</strong> ${escapeHtml(new Date(lesson.start_time).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }))}<br><strong>担当:</strong> ${escapeHtml(lesson.instructor_name || '未定')}`;
    const commonStyle = 'font-family: sans-serif; color: #333; line-height: 1.6;';
    try {
      const transporter = createMailTransport();
      const userDelivery = transporter.sendMail({
        from: mailFrom(),
        to: userEmail,
        subject: '【Ananda Yoga】ご予約キャンセルの完了',
        html: `<div style="${commonStyle}"><h2>${escapeHtml(userName)} 様</h2><p>以下のご予約のキャンセルを承りました。</p><p>${details}</p></div>`,
      });
      const deliveries: Promise<unknown>[] = [userDelivery];
      if (adminEmail && isEmail(adminEmail)) deliveries.push(transporter.sendMail({
        from: mailFrom('Ananda Yoga System'),
        to: adminEmail,
        subject: `【キャンセル通知】${userName}様 - ${lesson.title}`,
        html: `<div style="${commonStyle}"><h2>予約キャンセルがありました</h2><p><strong>会員名:</strong> ${escapeHtml(userName)} (${escapeHtml(userEmail)})<br>${details}</p></div>`,
      }));
      const results = await Promise.allSettled(deliveries);
      const userResult = results[0];
      mailSent = userResult.status === 'fulfilled';
      if (userResult.status === 'rejected') {
        console.error('member cancellation user mail failed', userResult.reason instanceof Error ? userResult.reason.message : 'unknown');
      }
    } catch (mailError) {
      console.error('member cancellation mail failed', mailError instanceof Error ? mailError.message : 'unknown');
    }
  } else {
    console.error('member cancellation mail data is incomplete', { hasEmail: Boolean(userEmail), hasLesson: Boolean(lesson) });
  }

  return NextResponse.json({ success: true, reservationId, mailSent }, { headers: { 'Cache-Control': 'no-store' } });
}
