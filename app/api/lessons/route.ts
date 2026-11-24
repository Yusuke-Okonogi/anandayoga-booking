import { NextResponse } from 'next/server';
import { enforceRateLimit, requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { rejectReadIfFullMaintenance } from '@/lib/server/maintenance';

export async function GET(request: Request) {
  const maintenance = rejectReadIfFullMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'public-lessons', 120, 60_000);
  if (limited) return limited;
  const { searchParams } = new URL(request.url);
  const start = searchParams.get('start');
  const end = searchParams.get('end');
  if (!start || !end || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end))) {
    return NextResponse.json({ error: 'Valid start and end are required' }, { status: 400 });
  }

  const user = await requireUser(request);
  const admin = createSupabaseAdmin();
  const { data, error } = await admin
    .from('lessons')
    .select('id,title,description,instructor_name,start_time,end_time,capacity,difficulty_level,zoom_url,image_url,type,booking_deadline,cancel_deadline,reservations(id,user_id,status)')
    .gte('start_time', start)
    .lt('start_time', end)
    .order('start_time', { ascending: true });
  if (error) {
    console.error('Lesson list query failed', error.code, error.message);
    return NextResponse.json({ error: 'Failed to load lessons' }, { status: 502 });
  }

  const lessons = (data || []).map((lesson) => {
    // Phase 1: cancelled reservations do not occupy a seat or mark "reserved".
    const active = (lesson.reservations || []).filter((reservation) => reservation.status !== 'cancelled');
    return {
      ...lesson,
      reservation_count: active.length,
      reservations: user ? active.filter((reservation) => reservation.user_id === user.id).map(({ id, user_id }) => ({ id, user_id })) : [],
    };
  });
  // Phase 1.5: the DB clock decides deadlines; the UI aligns to it.
  const { data: serverNow } = await admin.rpc('server_now');
  return NextResponse.json({ lessons, server_now: serverNow ?? new Date().toISOString() }, { headers: { 'Cache-Control': 'private, no-store' } });
}
