import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { rejectReadIfFullMaintenance } from '@/lib/server/maintenance';
import { resolveMemberName } from '@/lib/shared/member-name';

export const dynamic = 'force-dynamic';

// Per-user response: never cache in shared caches / CDN.
const noStore = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };

/**
 * The signed-in user's own profile for UI display (name, plan, admin badge).
 * The user id comes only from the verified access token, so another member's
 * row can never be requested. Only display fields are returned; admin
 * authorization itself stays in requireAdmin() / RLS on each operation.
 */
export async function GET(request: Request) {
  const maintenance = rejectReadIfFullMaintenance();
  if (maintenance) return maintenance;
  const user = await requireUser(request);
  if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: noStore });

  const admin = createSupabaseAdmin();
  const { data, error } = await admin
    .from('profiles')
    .select('id, email, full_name, role, tags, training_status, line_user_id, plans(name)')
    .eq('id', user.id)
    .maybeSingle();
  if (error) {
    console.error('GET /api/me: profile lookup failed', error.code);
    return NextResponse.json({ error: 'Profile lookup failed' }, { status: 500, headers: noStore });
  }
  if (!data) return NextResponse.json({ profile: null }, { headers: noStore });

  const plan = Array.isArray(data.plans) ? data.plans[0] : data.plans;
  // profiles.full_name first; the user's OWN auth metadata (from the verified token) only as fallback
  const { name: displayName, source: displayNameSource } = resolveMemberName(data.full_name, user.user_metadata);
  return NextResponse.json({
    profile: {
      id: data.id,
      email: data.email ?? user.email ?? null,
      full_name: data.full_name ?? null,
      display_name: displayName,
      display_name_source: displayNameSource,
      tags: data.tags ?? [],
      training_status: data.training_status ?? null,
      plan_name: (plan as { name?: string } | null)?.name ?? null,
      line_linked: Boolean(data.line_user_id),
      is_admin: data.role === 'admin',
    },
  }, { headers: noStore });
}
