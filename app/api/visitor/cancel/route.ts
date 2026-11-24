import { NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { createMailTransport } from '@/lib/server/mailer';
import { escapeHtml } from '@/lib/shared/security-utils';
import { formatJst, hashCancelToken, isCancelToken, rpcErrorResponse } from '@/lib/server/visitor';
import { rejectIfMaintenance } from '@/lib/server/maintenance';

export const dynamic = 'force-dynamic';

// Visitor cancel link. The token travels in the POST body (the page reads it
// from the URL fragment, which browsers never send to the server).
//   { token, action: 'preview' } -> lesson details, no state change
//   { token, action: 'cancel' }  -> one-time cancellation (deadline in the DB)
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'visitor-cancel', 20, 15 * 60_000);
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const token = body?.token;
  const action = body?.action;
  if (!isCancelToken(token) || (action !== 'preview' && action !== 'cancel')) {
    return NextResponse.json({ error: 'キャンセル用リンクが無効です。', code: 'INVALID_TOKEN' }, { status: 404 });
  }
  const tokenHash = hashCancelToken(token);
  const admin = createSupabaseAdmin();

  if (action === 'preview') {
    const { data, error } = await admin.rpc('visitor_cancel_preview', { p_token_hash: tokenHash });
    if (error) return rpcErrorResponse(error) ?? NextResponse.json({ error: '確認に失敗しました。' }, { status: 500 });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  }

  const { data: reservationId, error } = await admin.rpc('visitor_cancel_with_token', { p_token_hash: tokenHash });
  if (error) {
    const mapped = rpcErrorResponse(error);
    if (mapped) return mapped;
    console.error('visitor_cancel_with_token failed', error.code);
    return NextResponse.json({ error: 'キャンセルに失敗しました。' }, { status: 500 });
  }

  const { data: reservation } = await admin
    .from('reservations')
    .select('lessons(title,start_time),profiles!reservations_user_id_fkey(full_name,email)')
    .eq('id', reservationId)
    .single();
  const lesson = Array.isArray(reservation?.lessons) ? reservation?.lessons[0] : reservation?.lessons;
  const profile = Array.isArray(reservation?.profiles) ? reservation?.profiles[0] : reservation?.profiles;
  if (lesson && profile?.email) {
    const details = `クラス: ${escapeHtml(lesson.title)}<br>日時: ${escapeHtml(formatJst(lesson.start_time))}`;
    try {
      const transport = createMailTransport();
      await transport.sendMail({
        from: `"Ananda Yoga" <${process.env.SMTP_USER}>`,
        to: profile.email,
        subject: '【Ananda Yoga】ご予約キャンセルの完了',
        html: `<p>${escapeHtml(profile.full_name || '')} 様</p><p>以下のご予約のキャンセルを承りました。</p><p>${details}</p>`,
      });
      if (process.env.ADMIN_EMAIL) {
        await transport.sendMail({
          from: `"Ananda Yoga System" <${process.env.SMTP_USER}>`,
          to: process.env.ADMIN_EMAIL,
          subject: `【キャンセル通知・ビジター】${profile.full_name || ''}様 - ${lesson.title}`,
          html: `<p>ビジターがメールリンクからキャンセルしました。</p><p>${escapeHtml(profile.full_name || '')} (${escapeHtml(profile.email)})<br>${details}</p>`,
        });
      }
    } catch (mailError) {
      console.error('visitor cancel mail failed', mailError instanceof Error ? mailError.message : 'unknown');
    }
  }
  return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
}
