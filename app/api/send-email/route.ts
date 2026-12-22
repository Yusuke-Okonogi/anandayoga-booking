import { after, NextResponse } from 'next/server';
import { cleanSingleLine, cleanText, enforceRateLimit, escapeHtml, isEmail, isUuid, requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport, mailFrom } from '@/lib/server/mailer';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { bookingWindowError, isWithinBookingWindow } from '@/lib/shared/booking-window';
import { personalRequestEmail } from '@/lib/server/personal-request-email';

type MailType = 'reservation' | 'cancellation' | 'contact';

export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'send-email', 8, 10 * 60_000);
  if (limited) return limited;

  try {
    const body = await request.json();
    const type: MailType | null = body.type === 'reservation' || body.type === 'cancellation' || body.type === 'contact'
      ? body.type
      : null;
    if (!type) return NextResponse.json({ error: 'Invalid mail type' }, { status: 400 });

    const user = await requireUser(request);
    const admin = createSupabaseAdmin();
    const adminEmail = type === 'contact' && body.personalRequest !== true ? 'info@ananda-yogaschool.com' : 'reserve@ananda-yogaschool.com';
    if (!adminEmail || !isEmail(adminEmail)) throw new Error('Mail server configuration is incomplete');

    let userEmail: string | null = null;
    let userName = 'ゲスト';
    let subject = '';
    let userHtml: string | null = null;
    let userText: string | undefined;
    let adminSubject = '';
    let adminHtml = '';
    const commonStyle = 'font-family: sans-serif; color: #333; line-height: 1.6;';

    if (type === 'reservation') {
      if (!user || !isUuid(body.reservationId)) return NextResponse.json({ error: 'Authentication and reservation ID are required' }, { status: 401 });
      const { data: reservation, error } = await admin
        .from('reservations')
        .select('id,user_id,lessons(title,start_time,instructor_name),profiles!reservations_user_id_fkey(full_name,email)')
        .eq('id', body.reservationId)
        .eq('user_id', user.id)
        .eq('status', 'confirmed')
        .single();
      if (error || !reservation) return NextResponse.json({ error: 'Reservation not found' }, { status: 404 });

      const profile = Array.isArray(reservation.profiles) ? reservation.profiles[0] : reservation.profiles;
      const lesson = Array.isArray(reservation.lessons) ? reservation.lessons[0] : reservation.lessons;
      if (!profile?.email || !isEmail(profile.email) || !lesson) return NextResponse.json({ error: 'Reservation mail data is incomplete' }, { status: 409 });
      userEmail = profile.email;
      userName = profile.full_name || 'ゲスト';
      const lessonTitle = escapeHtml(lesson.title);
      const lessonDate = escapeHtml(new Date(lesson.start_time).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }));
      const instructorName = escapeHtml(lesson.instructor_name || '未定');
      subject = '【Ananda Yoga】ご予約ありがとうございます';
      adminSubject = `【予約通知】${userName}様 - ${lesson.title}`;
      userHtml = `<div style="${commonStyle}"><h2>${escapeHtml(userName)} 様</h2><p>以下のレッスンでご予約を承りました。</p><p><strong>クラス名:</strong> ${lessonTitle}<br><strong>日時:</strong> ${lessonDate}<br><strong>担当:</strong> ${instructorName}</p></div>`;
      adminHtml = `<div style="${commonStyle}"><h2>新しい予約が入りました</h2><p><strong>会員名:</strong> ${escapeHtml(userName)} (${escapeHtml(userEmail)})<br><strong>クラス:</strong> ${lessonTitle}<br><strong>日時:</strong> ${lessonDate}<br><strong>担当:</strong> ${instructorName}</p></div>`;
    } else if (type === 'cancellation') {
      if (!user || !isUuid(body.reservationId)) return NextResponse.json({ error: 'Authentication and reservation ID are required' }, { status: 401 });
      // Phase 1: only for the caller's own reservation that is actually cancelled.
      const { data: cancelled } = await admin
        .from('reservations')
        .select('lessons(title,start_time,instructor_name)')
        .eq('id', body.reservationId)
        .eq('user_id', user.id)
        .eq('status', 'cancelled')
        .maybeSingle();
      if (!cancelled) return NextResponse.json({ error: 'Reservation not found' }, { status: 404 });
      const lesson = Array.isArray(cancelled.lessons) ? cancelled.lessons[0] : cancelled.lessons;
      const { data: profile } = await admin.from('profiles').select('full_name,email').eq('id', user.id).single();
      if (!profile?.email || !isEmail(profile.email) || !lesson) return NextResponse.json({ error: 'Cancellation mail data is incomplete' }, { status: 404 });
      userEmail = profile.email;
      userName = profile.full_name || 'ゲスト';
      subject = '【Ananda Yoga】ご予約キャンセルの完了';
      adminSubject = `【キャンセル通知】${userName}様 - ${lesson.title}`;
      const details = `<strong>クラス名:</strong> ${escapeHtml(lesson.title)}<br><strong>日時:</strong> ${escapeHtml(new Date(lesson.start_time).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }))}<br><strong>担当:</strong> ${escapeHtml(lesson.instructor_name || '未定')}`;
      userHtml = `<div style="${commonStyle}"><h2>${escapeHtml(userName)} 様</h2><p>以下のご予約のキャンセルを承りました。</p><p>${details}</p></div>`;
      adminHtml = `<div style="${commonStyle}"><h2>予約キャンセルがありました</h2><p><strong>会員名:</strong> ${escapeHtml(userName)} (${escapeHtml(userEmail)})<br>${details}</p></div>`;
    } else {
      const contactSubject = cleanSingleLine(body.contactSubject, 120);
      const contactBody = cleanText(body.contactBody, 5000);
      if (!contactSubject || !contactBody) return NextResponse.json({ error: 'Invalid contact input' }, { status: 400 });

      let personalDetails: Parameters<typeof personalRequestEmail>[0] | null = null;
      if (body.personalRequest === true) {
        if (!isUuid(body.lessonId)) return NextResponse.json({ error: '予約枠を確認できません。' }, { status: 400 });
        const { data: lesson } = await admin.from('lessons').select('start_time,type').eq('id', body.lessonId).maybeSingle();
        if (!lesson || lesson.type !== 'personal') return NextResponse.json({ error: 'パーソナル予約枠が見つかりません。' }, { status: 404 });
        if (!isWithinBookingWindow(lesson.start_time)) return NextResponse.json({ error: bookingWindowError() }, { status: 409 });
        const time1 = cleanSingleLine(body.personalInput?.time1, 100);
        const time2 = cleanSingleLine(body.personalInput?.time2, 100);
        const remarks = cleanText(body.personalInput?.remarks, 3000);
        if (!time1 || (body.personalInput?.time2 && !time2) || (body.personalInput?.remarks && !remarks)) {
          return NextResponse.json({ error: '希望時間・備考の入力内容をご確認ください。' }, { status: 400 });
        }
        personalDetails = { userName: '', lessonStart: lesson.start_time, time1, time2, remarks };
      }

      if (user) {
        const { data: profile } = await admin.from('profiles').select('full_name,email').eq('id', user.id).single();
        if (profile?.email && isEmail(profile.email)) {
          userEmail = profile.email;
          userName = profile.full_name || '会員';
        }
      } else {
        const suppliedName = cleanSingleLine(body.userName, 100);
        const suppliedEmail = cleanText(body.userEmail, 254)?.toLowerCase();
        if (!suppliedName || !suppliedEmail || !isEmail(suppliedEmail)) return NextResponse.json({ error: 'Valid contact details are required' }, { status: 400 });
        userName = suppliedName;
        // Only validated personal requests receive a visitor acknowledgement.
        // Ordinary anonymous contact messages still notify the studio only.
        userEmail = personalDetails ? suppliedEmail : null;
      }

      const replyAddress = userEmail || cleanText(body.userEmail, 254)?.toLowerCase() || '';
      subject = '【Ananda Yoga】お問い合わせを受け付けました';
      adminSubject = `【問い合わせ】${userName}様より: ${contactSubject}`;
      adminHtml = `<div style="${commonStyle}"><h2>お問い合わせ</h2><p><strong>お名前:</strong> ${escapeHtml(userName)}<br><strong>Email:</strong> ${escapeHtml(replyAddress)}</p><p><strong>${escapeHtml(contactSubject)}</strong></p><p style="white-space:pre-wrap">${escapeHtml(contactBody)}</p></div>`;
      if (userEmail) {
        userHtml = `<div style="${commonStyle}"><h2>${escapeHtml(userName)} 様</h2><p>お問い合わせありがとうございます。以下の内容で受け付けました。</p><p><strong>${escapeHtml(contactSubject)}</strong></p><p style="white-space:pre-wrap">${escapeHtml(contactBody)}</p></div>`;
      }
      if (personalDetails) {
        if (!userEmail) return NextResponse.json({ error: '受付メールの送信先を確認できません。登録メールアドレスをご確認ください。' }, { status: 409 });
        const acknowledgement = personalRequestEmail({ ...personalDetails, userName });
        subject = acknowledgement.subject;
        userHtml = acknowledgement.html;
        userText = acknowledgement.text;
      }
    }

    after(async () => {
      try {
        const transporter = createMailTransport();
        const deliveries = [
          transporter.sendMail({ from: mailFrom('Ananda Yoga System'), to: adminEmail, subject: adminSubject, html: adminHtml }),
        ];
        if (userEmail && userHtml) deliveries.push(
          transporter.sendMail({ from: mailFrom(), to: userEmail, subject, text: userText, html: userHtml }),
        );
        await Promise.all(deliveries);
      } catch (error) {
        console.error('Deferred email delivery failed', error instanceof Error ? error.message : 'Unknown error');
      }
    });
    return NextResponse.json({ success: true, queued: true }, { status: 202 });
  } catch (error) {
    console.error('Email delivery failed', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Failed to send email' }, { status: 502 });
  }
}
