import { NextResponse } from 'next/server';
import { cleanSingleLine, cleanText, enforceRateLimit, isEmail, isUuid, requireAdmin } from '@/lib/server/security';
import { createSupabaseAdmin } from '@/lib/server/supabase-admin';
import { rejectIfMaintenance } from '@/lib/server/maintenance';

type AdminClient = ReturnType<typeof createSupabaseAdmin>;

// Phase 1: staff notes live in member_admin_notes (admin-only), never in profiles.
// Only touched when the request carries a notes field, so saving the edit form
// without notes keeps the existing note.
async function saveAdminNotes(client: AdminClient, memberId: string, notes: string | null, actorId: string) {
  const { error } = notes
    ? await client.from('member_admin_notes').upsert({ member_id: memberId, notes, updated_at: new Date().toISOString(), updated_by: actorId }, { onConflict: 'member_id' })
    : await client.from('member_admin_notes').delete().eq('member_id', memberId);
  if (error) throw error;
}

// ユーザー作成 (POST)
export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  try {
    const limited = enforceRateLimit(request, 'admin-users-write', 30, 60_000);
    if (limited) return limited;
    const auth = await requireAdmin(request);
    if ('error' in auth) return auth.error;
    const supabaseAdmin = auth.admin;
    const body = await request.json();
    // ★追加: tags
    const full_name = cleanSingleLine(body.full_name, 100);
    const email = body.email ? cleanText(body.email, 254)?.toLowerCase() : null;
    const phone = body.phone ? cleanSingleLine(body.phone, 30) : null;
    const notes = body.notes ? cleanText(body.notes, 2000) : null;
    const training_status = cleanSingleLine(body.training_status, 30) || '未受講';
    const plan_id = body.plan_id || null;
    const tags = Array.isArray(body.tags) ? body.tags.map((tag: unknown) => cleanText(tag, 50)).filter(Boolean).slice(0, 20) : [];
    if (!full_name || (email && !isEmail(email)) || (plan_id && !isUuid(plan_id))) {
      return NextResponse.json({ error: 'Invalid user input' }, { status: 400 });
    }

    const registerEmail = email || `no-email-${Date.now()}-${Math.random().toString(36).slice(-4)}@dummy.local`;
    const tempPassword = Math.random().toString(36).slice(-8) + Math.random().toString(36).slice(-8);
    
    const { data: userData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: registerEmail,
      password: tempPassword,
      email_confirm: true,
      user_metadata: { full_name },
    });

    if (createError) throw createError;

    // プロフィール更新
    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .update({ 
        full_name,
        plan_id: plan_id || null,        training_status: training_status || '未受講',
        phone: phone || null,
        email: email || null,
        tags: tags || [] // ★追加: タグ配列
      })
      .eq('id', userData.user.id);

    if (profileError) throw profileError;
    if ('notes' in body) await saveAdminNotes(supabaseAdmin, userData.user.id, notes, auth.user.id);

    return NextResponse.json({ 
      success: true, 
      user: userData.user,
      tempPassword 
    });

  } catch (error: unknown) {
    console.error('Create Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Create failed' }, { status: 500 });
  }
}

// ユーザー削除 (DELETE)
export async function DELETE(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');

  if (!isUuid(id)) return NextResponse.json({ error: 'Valid ID is required' }, { status: 400 });

  try {
    const limited = enforceRateLimit(request, 'admin-users-write', 30, 60_000);
    if (limited) return limited;
    const auth = await requireAdmin(request);
    if ('error' in auth) return auth.error;
    const supabaseAdmin = auth.admin;
    if (auth.user.id === id) return NextResponse.json({ error: 'You cannot delete your own account' }, { status: 400 });
    await supabaseAdmin.from('reservations').delete().eq('user_id', id);
    await supabaseAdmin.from('user_tickets').delete().eq('user_id', id);
    await supabaseAdmin.from('profiles').delete().eq('id', id);
    
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('Delete Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Delete failed' }, { status: 500 });
  }
}

// ユーザー情報更新 (PUT)
export async function PUT(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  try {
    const limited = enforceRateLimit(request, 'admin-users-write', 30, 60_000);
    if (limited) return limited;
    const auth = await requireAdmin(request);
    if ('error' in auth) return auth.error;
    const supabaseAdmin = auth.admin;
    const body = await request.json();
    // ★追加: tags
    const id = body.id;
    const full_name = cleanSingleLine(body.full_name, 100);
    const email = body.email ? cleanText(body.email, 254)?.toLowerCase() : null;
    const phone = body.phone ? cleanSingleLine(body.phone, 30) : null;
    const notes = body.notes ? cleanText(body.notes, 2000) : null;
    const training_status = cleanSingleLine(body.training_status, 30) || '未受講';
    const plan_id = body.plan_id || null;
    const tags = Array.isArray(body.tags) ? body.tags.map((tag: unknown) => cleanText(tag, 50)).filter(Boolean).slice(0, 20) : [];
    if (!isUuid(id) || !full_name || (email && !isEmail(email)) || (plan_id && !isUuid(plan_id))) {
      return NextResponse.json({ error: 'Invalid user input' }, { status: 400 });
    }

    if (email && !email.includes('@dummy.local')) {
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(id, { email });
      if (authError) throw authError;
    }

    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .update({ 
        full_name,
        plan_id: plan_id || null,        training_status: training_status || '未受講',
        phone: phone || null,
        email: email || null,
        tags: tags || [] // ★追加
      })
      .eq('id', id);

    if (profileError) throw profileError;
    if ('notes' in body) await saveAdminNotes(supabaseAdmin, id, notes, auth.user.id);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('Update Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Update failed' }, { status: 500 });
  }
}
