import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { enforceRateLimit, isUuid, requireAdmin } from '@/lib/server/security';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { RESERVATION_ERROR_MESSAGES } from '@/lib/shared/reservation-errors';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const fail = (code: string, status = 409) => NextResponse.json({
  code, error: RESERVATION_ERROR_MESSAGES[code] || '処理に失敗しました。画面を更新して再度お試しください。',
}, { status, headers });

// Keep the transactional RPC on migrated databases. Only a missing function
// permits the compatibility path; permission and business errors never do.
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'admin-reservations', 60, 60_000);
  if (limited) return limited;
  const auth = await requireAdmin(request);
  if ('error' in auth) return auth.error;
  const body = await request.json().catch(() => null);
  const { action, lessonId, userId, reservationId, override = false, attended } = body || {};
  if (typeof override !== 'boolean') return fail('INVALID_INPUT', 400);
  if (action === 'reserve' ? !isUuid(lessonId) || !isUuid(userId)
    : action === 'deleteLesson' ? !isUuid(lessonId)
      : action === 'cancel' || action === 'attendance' ? !isUuid(reservationId)
        : true) return fail('INVALID_INPUT', 400);
  if (action === 'attendance' && typeof attended !== 'boolean') return fail('INVALID_INPUT', 400);

  try {
    // Enforce cancellation/type restrictions even on older RPC definitions.
    if (action === 'reserve') {
      const current = await auth.admin.from('lessons').select('type').eq('id', lessonId).maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) return fail('LESSON_NOT_FOUND', 404);
      if (current.data.type === 'cancelled' || current.data.type === 'training') return fail('NOT_RESERVABLE');
    }
    const client = createClient(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: request.headers.get('authorization')! } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const rpc = action === 'reserve'
      ? { name: 'admin_reserve_lesson', args: { p_lesson_id: lessonId, p_user_id: userId, p_override: override } }
      : action === 'cancel'
        ? { name: 'admin_cancel_reservation', args: { p_reservation_id: reservationId, p_reason: override ? '管理者による例外キャンセル' : null, p_override: override } }
        : action === 'attendance'
          ? { name: 'admin_set_attendance', args: { p_reservation_id: reservationId, p_attended: attended } }
          : { name: 'admin_delete_lesson', args: { p_lesson_id: lessonId } };
    const result = await client.rpc(rpc.name, rpc.args);
    if (!result.error) return NextResponse.json({ success: true }, { headers });
    if (result.error.code !== 'PGRST202') {
      if (result.error.message in RESERVATION_ERROR_MESSAGES) return fail(result.error.message);
      console.error('admin reservation RPC failed', result.error.code);
      return fail('OPERATION_FAILED', 502);
    }

    const db = auth.admin;
    let changedId = reservationId || lessonId;
    if (action === 'reserve' || action === 'deleteLesson') {
      const { data: lesson, error } = await db.from('lessons')
        .select('id,type,start_time,capacity,reservations(id,user_id,status)').eq('id', lessonId).maybeSingle();
      if (error) throw error;
      if (!lesson) return fail('LESSON_NOT_FOUND', 404);
      const reservations = lesson.reservations || [];
      const active = reservations.filter((r) => r.status !== 'cancelled');
      if (action === 'deleteLesson') {
        if (active.length) return fail('LESSON_HAS_RESERVATIONS');
        // Soft-delete: preserve reservation history. Calendar-managed lessons
        // may be restored by the next sync, as with the existing deletion flow.
        const { data: changed, error: updateError } = await db.from('lessons')
          .update({ type: 'cancelled' }).eq('id', lessonId).select('id').maybeSingle();
        if (updateError) throw updateError;
        if (!changed) return fail('LESSON_NOT_FOUND', 404);
      } else {
        if (lesson.type === 'cancelled' || lesson.type === 'training') return fail('NOT_RESERVABLE');
        if (!Number.isFinite(Date.parse(lesson.start_time))) return fail('INVALID_INPUT');
        if (active.some((r) => r.user_id === userId)) return fail('ALREADY_RESERVED');
        if (!override && Date.parse(lesson.start_time) - Date.now() <= 3_600_000) return fail('DEADLINE_PASSED');
        if (!override && active.length >= (lesson.capacity ?? 5)) return fail('LESSON_FULL');
        const profile = await db.from('profiles').select('id').eq('id', userId).maybeSingle();
        if (profile.error) throw profile.error;
        if (!profile.data) return fail('MEMBER_NOT_FOUND', 404);
        // Concurrent admin retries for the same member/lesson use one PK.
        // Including cancelled IDs allows rebooking without deleting history.
        const cancelled = reservations.filter((r) => r.user_id === userId && r.status === 'cancelled').map((r) => r.id).sort();
        const hex = createHash('sha256').update(JSON.stringify(['admin-reservation', lessonId, userId, cancelled])).digest('hex');
        changedId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
        const inserted = await db.from('reservations').insert({ id: changedId, lesson_id: lessonId, user_id: userId, status: 'confirmed' }).select('id').single();
        if (inserted.error?.code === '23505') return fail('ALREADY_RESERVED');
        if (inserted.error) throw inserted.error;
      }
    } else {
      const { data: reservation, error } = await db.from('reservations')
        .select('id,status,used_ticket_id,lessons(start_time)').eq('id', reservationId).maybeSingle();
      if (error) throw error;
      if (!reservation) return fail('RESERVATION_NOT_FOUND', 404);
      if (reservation.status === 'cancelled') return fail(action === 'cancel' ? 'ALREADY_CANCELLED' : 'RESERVATION_CANCELLED');
      const lesson = Array.isArray(reservation.lessons) ? reservation.lessons[0] : reservation.lessons;
      if (!lesson) return fail('LESSON_NOT_FOUND', 404);
      if (!Number.isFinite(Date.parse(lesson.start_time))) return fail('INVALID_INPUT');
      if (action === 'cancel') {
        if (!override && reservation.status === 'attended') return fail('ALREADY_ATTENDED');
        if (!override && Date.parse(lesson.start_time) - Date.now() <= 3_600_000) return fail('CANCEL_DEADLINE_PASSED');
        // Ticket refunds require the transactional RPC. Never silently lose a
        // consumed ticket on a legacy database.
        if (reservation.used_ticket_id) return NextResponse.json({ error: '回数券を使用した予約です。回数券の返却を伴う取消はスタジオで確認してください。' }, { status: 409, headers });
      }
      const status = action === 'cancel' ? 'cancelled' : attended ? 'attended' : 'confirmed';
      let update = db.from('reservations').update({ status }).eq('id', reservationId);
      update = reservation.status === null ? update.is('status', null) : update.eq('status', reservation.status);
      const changed = await update.select('id').maybeSingle();
      if (changed.error) throw changed.error;
      if (!changed.data) return fail('CONCURRENT_UPDATE');
    }
    // Legacy schema has no reservation_events table. Retain an operational
    // audit in server logs, without names, email addresses or auth tokens.
    console.info('admin_reservation_adjustment', JSON.stringify({ actorId: auth.user.id, action, targetId: changedId, override, attended, at: new Date().toISOString() }));
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error('admin reservation adjustment failed', typeof error === 'object' && error && 'code' in error ? error.code : 'unknown');
    return fail('OPERATION_FAILED', 502);
  }
}
