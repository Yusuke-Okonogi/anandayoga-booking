import { NextResponse } from 'next/server';
import { enforceRateLimit, requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { publicDescription } from '@/lib/shared/calendar-description';
import { rejectReadIfFullMaintenance } from '@/lib/server/maintenance';
import { bookingWindow } from '@/lib/shared/booking-window';

type ReservationResult = { id: string; user_id: string; status?: string };
type LessonResult = Record<string, unknown> & { reservations?: ReservationResult[] };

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
  const windowEnd = bookingWindow().endExclusive;
  const effectiveEnd = new Date(Math.min(Date.parse(end), windowEnd.getTime()));
  if (Date.parse(start) >= effectiveEnd.getTime()) {
    return NextResponse.json({ lessons: [], server_now: new Date().toISOString(), window_end: windowEnd.toISOString() }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  const admin = createSupabaseAdmin();
  // Use fields shared by both the legacy production schema and the hardened
  // schema. The UI derives the documented one-hour deadline when explicit
  // deadline columns are absent. This avoids a guaranteed failed query,
  // fallback query and missing server_now RPC on the legacy schema.
  const result = await admin
    .from('lessons')
    .select('id,title,description,instructor_name,start_time,end_time,capacity,difficulty_level,zoom_url,image_url,type,reservations(id,user_id,status)')
    .gte('start_time', start)
    .lt('start_time', effectiveEnd.toISOString())
    .or('type.is.null,type.neq.cancelled')
    .order('start_time', { ascending: true });
  if (result.error) {
    console.error('Lesson list query failed', result.error.code, result.error.message);
    return NextResponse.json({ error: 'Failed to load lessons' }, { status: 502 });
  }
  const data = result.data as unknown as LessonResult[];

  const lessons = data.map((lesson) => {
    // Phase 1: cancelled reservations do not occupy a seat or mark "reserved".
    const active = (lesson.reservations || []).filter((reservation: ReservationResult) => reservation.status !== 'cancelled');
    return {
      ...lesson,
      description: publicDescription(lesson.description as string | null),
      reservation_count: active.length,
      reservations: user ? active.filter((reservation: ReservationResult) => reservation.user_id === user.id)
        .map(({ id, user_id }: ReservationResult) => ({ id, user_id })) : [],
    };
  });
  return NextResponse.json({ lessons, server_now: new Date().toISOString(), window_end: windowEnd.toISOString() }, { headers: { 'Cache-Control': 'private, no-store' } });
}
