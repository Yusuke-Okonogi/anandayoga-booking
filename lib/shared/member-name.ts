// Member display name, resolved in ONE place (GET /api/me) and shown the same
// way on my page, the mobile header and the PC sidebar.
//
//   1. public.profiles.full_name    - the app's source of truth (admin edits it,
//                                     sign-up / admin-create fill it)
//   2. auth user_metadata           - full_name / display_name / name, e.g. the
//                                     "Display name" edited in the Supabase
//                                     dashboard, which never reaches profiles
//                                     (the auth trigger copies full_name only
//                                     once, when the user is created)
//   3. none                         - the UI shows MEMBER_NAME_FALLBACK
//
// Read-only: nothing is written back to profiles here.

export const MEMBER_NAME_FALLBACK = '会員';
const METADATA_KEYS = ['full_name', 'display_name', 'name'] as const;
const MAX_LENGTH = 100;

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, MAX_LENGTH) : null;
}

export type MemberNameSource = 'profile' | 'auth' | null;

export function resolveMemberName(profileFullName: unknown, userMetadata: unknown): { name: string | null; source: MemberNameSource } {
  const fromProfile = clean(profileFullName);
  if (fromProfile) return { name: fromProfile, source: 'profile' };
  if (userMetadata && typeof userMetadata === 'object') {
    for (const key of METADATA_KEYS) {
      const fromAuth = clean((userMetadata as Record<string, unknown>)[key]);
      if (fromAuth) return { name: fromAuth, source: 'auth' };
    }
  }
  return { name: null, source: null };
}

/** Text to show: the resolved name, or 「会員」 when there is none. */
export function memberLabel(name: string | null | undefined): string {
  return clean(name) ?? MEMBER_NAME_FALLBACK;
}
