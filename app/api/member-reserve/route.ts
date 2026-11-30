import { NextResponse } from 'next/server';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { enforceRateLimit, isUuid, requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';

export const dynamic = 'force-dynamic';

// Compatibility booking path for production databases where reserve_lesson
// has not yet been installed. Authentication is still verified server-side.
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'member-reserve-compat', 15, 10 * 60_000);
  if (limited) return limited;
  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: '再ログインしてください。' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const lessonId = body?.lessonId;
  if (!isUuid(lessonId)) return NextResponse.json({ error: 'レッスンを確認できません。' }, { status: 400 });

  const admin = createSupabaseAdmin();
  const [{ data: profile }, { data: lesson, error: lessonError }] = await Promise.all([
    admin.from('profiles').select('id').eq('id', user.id).maybeSingle(),
    admin.from('lessons').select('id,start_time,capacity,type').eq('id', lessonId).single(),
  ]);
  if (!profile) return NextResponse.json({ error: '会員情報が見つかりません。' }, { status: 403 });
  if (lessonError || !lesson || lesson.type === 'personal') return NextResponse.json({ error: '予約対象のレッスンが見つかりません。' }, { status: 404 });
  if (new Date(lesson.start_time).getTime() - Date.now() <= 60 * 60_000) return NextResponse.json({ error: '予約受付時間を過ぎています。' }, { status: 409 });

  const [{ count }, { data: duplicate }] = await Promise.all([
    admin.from('reservations').select('id', { count: 'exact', head: true }).eq('lesson_id', lessonId).neq('status', 'cancelled'),
    admin.from('reservations').select('id').eq('lesson_id', lessonId).eq('user_id', user.id).neq('status', 'cancelled').maybeSingle(),
  ]);
  if (duplicate) return NextResponse.json({ error: 'すでにこのレッスンを予約済みです。' }, { status: 409 });
  if ((count ?? 0) >= (lesson.capacity ?? 5)) return NextResponse.json({ error: 'このレッスンは満席です。' }, { status: 409 });

  const { data: reservation, error } = await admin.from('reservations')
    .insert({ user_id: user.id, lesson_id: lessonId, status: 'confirmed' }).select('id').single();
  if (error || !reservation) {
    console.error('member compatibility reservation failed', error?.code);
    return NextResponse.json({ error: '予約処理に失敗しました。' }, { status: 500 });
  }
  return NextResponse.json({ success: true, reservationId: reservation.id }, { headers: { 'Cache-Control': 'no-store' } });
}
