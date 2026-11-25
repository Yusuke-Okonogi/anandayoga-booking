import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/server/security';
import { rejectReadIfFullMaintenance } from '@/lib/server/maintenance';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const missingSchema = (code?: string) => code === '42703' || code === 'PGRST200' || code === 'PGRST204';

// Lessons deleted in Google Calendar stay listed only while someone is still
// booked, so staff can see whom to contact.
const showInAdmin = (lesson: { type?: string | null; reservations?: { status?: string }[] | null }) =>
  lesson.type !== 'cancelled' || (lesson.reservations ?? []).some((reservation) => reservation.status !== 'cancelled');

export async function GET(request: Request) {
  const maintenance = rejectReadIfFullMaintenance();
  if (maintenance) return maintenance;
  const auth = await requireAdmin(request);
  if ('error' in auth) return auth.error;

  const resource = new URL(request.url).searchParams.get('resource');
  try {
    if (resource === 'lessons') {
      const start = new URL(request.url).searchParams.get('start');
      let currentQuery = auth.admin.from('lessons')
        .select('*, reservations(id,status,user_id,profiles(full_name,email,member_number,tags))');
      if (start) currentQuery = currentQuery.gte('start_time', start);
      const current = await currentQuery.order('start_time', { ascending: true });
      if (!current.error) return NextResponse.json({ lessons: (current.data ?? []).filter(showInAdmin) }, { headers: noStore });
      if (!missingSchema(current.error.code)) throw current.error;

      let legacyQuery = auth.admin.from('lessons')
        .select('*, reservations(id,user_id,profiles(full_name,email,member_number,tags))');
      if (start) legacyQuery = legacyQuery.gte('start_time', start);
      const legacy = await legacyQuery.order('start_time', { ascending: true });
      if (legacy.error) throw legacy.error;
      const lessons = (legacy.data ?? []).map((lesson) => ({
        ...lesson,
        reservations: (lesson.reservations ?? []).map((reservation: { id: string; user_id: string; profiles?: unknown }) => ({
          ...reservation, status: 'confirmed',
        })),
      }));
      return NextResponse.json({ lessons: lessons.filter(showInAdmin) }, { headers: noStore });
    }

    if (resource === 'users') {
      const result = await auth.admin.from('profiles').select('*').order('member_number', { ascending: true });
      if (result.error) throw result.error;
      return NextResponse.json({ users: result.data ?? [] }, { headers: noStore });
    }
    if (resource === 'plans') {
      const result = await auth.admin.from('plans').select('id,name').order('name');
      if (result.error) throw result.error;
      return NextResponse.json({ plans: result.data ?? [] }, { headers: noStore });
    }
    if (resource === 'announcements') {
      const result = await auth.admin.from('announcements').select('*').order('created_at', { ascending: false });
      if (result.error) throw result.error;
      return NextResponse.json({ announcements: result.data ?? [] }, { headers: noStore });
    }
    return NextResponse.json({ error: 'Unknown resource' }, { status: 400, headers: noStore });
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : 'unknown';
    console.error('GET /api/admin/dashboard failed', resource, code);
    return NextResponse.json({ error: 'Failed to load admin data' }, { status: 502, headers: noStore });
  }
}
