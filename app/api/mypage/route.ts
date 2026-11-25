import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { rejectReadIfFullMaintenance } from '@/lib/server/maintenance';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204' || code === 'PGRST200';

/**
 * One authenticated, server-side read for the member dashboard. It avoids
 * three sequential browser-to-Supabase calls and remains compatible with the
 * pre-release production schema until the approved DB release is performed.
 */
export async function GET(request: Request) {
  const maintenance = rejectReadIfFullMaintenance();
  if (maintenance) return maintenance;
  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: noStore });

  const admin = createSupabaseAdmin();
  const reservationsPromise = (async () => {
    const current = await admin.from('reservations')
      .select('id,status,lessons(id,title,start_time,end_time,instructor_name,difficulty_level,type,cancel_deadline)')
      .eq('user_id', user.id).neq('status', 'cancelled');
    if (!current.error) return current.data ?? [];
    if (!missingColumn(current.error.code)) throw current.error;

    const legacy = await admin.from('reservations')
      .select('id,lessons(id,title,start_time,end_time,instructor_name,difficulty_level,type)')
      .eq('user_id', user.id);
    if (legacy.error) throw legacy.error;
    return (legacy.data ?? []).map((reservation) => ({ ...reservation, status: 'confirmed' }));
  })();

  try {
    const [reservations, ticketsResult, announcementsResult] = await Promise.all([
      reservationsPromise,
      admin.from('user_tickets').select('id,ticket_name,remaining_count,expires_at').eq('user_id', user.id)
        .eq('is_active', true).gt('remaining_count', 0).order('expires_at', { ascending: true }),
      admin.from('announcements').select('id,title,content,target_tags,priority,created_at,link_url')
        .order('priority', { ascending: false }).order('created_at', { ascending: false }),
    ]);
    if (ticketsResult.error) throw ticketsResult.error;
    if (announcementsResult.error) throw announcementsResult.error;
    return NextResponse.json({
      serverNow: new Date().toISOString(),
      reservations,
      tickets: ticketsResult.data ?? [],
      announcements: announcementsResult.data ?? [],
    }, { headers: noStore });
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : 'unknown';
    console.error('GET /api/mypage: dashboard lookup failed', code);
    return NextResponse.json({ error: 'Dashboard lookup failed' }, { status: 500, headers: noStore });
  }
}
