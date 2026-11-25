'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';

/** Display-only profile of the signed-in user, served by GET /api/me. */
export type CurrentProfile = {
  id: string;
  email: string | null;
  full_name: string | null;
  /** Name to show: profiles.full_name, else the user's auth display name, else null (UI: 「会員」). */
  display_name: string | null;
  display_name_source: 'profile' | 'auth' | null;
  tags: string[];
  training_status: string | null;
  plan_name: string | null;
  line_linked: boolean;
  is_admin: boolean;
};

export type CurrentProfileState = {
  /** 'loading' until the first lookup for this page load has finished. */
  status: 'loading' | 'ready';
  userId: string | null;
  sessionEmail: string | null;
  profile: CurrentProfile | null;
  /** UI hint only. Every admin operation is re-authorized on the server / by RLS. */
  isAdmin: boolean;
  error: boolean;
};

const LOADING: CurrentProfileState = { status: 'loading', userId: null, sessionEmail: null, profile: null, isAdmin: false, error: false };
const SIGNED_OUT: CurrentProfileState = { ...LOADING, status: 'ready' };

let state = LOADING;
let inflight: { userId: string; promise: Promise<CurrentProfileState> } | null = null;
let generation = 0;
let authSubscribed = false;
const listeners = new Set<() => void>();

function publish(next: CurrentProfileState) {
  state = next;
  listeners.forEach((listener) => listener());
}

/**
 * Shared, de-duplicated lookup used by every header / banner / page.
 * - Same user and already loaded: returns the cached state (no request) unless `force`.
 * - A request for the same user in flight: joins it instead of sending another.
 * - No session: clears the cached profile.
 * Failures are not retried automatically.
 */
export async function loadCurrentProfile({ force = false } = {}): Promise<CurrentProfileState> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    generation += 1;
    inflight = null;
    if (state !== SIGNED_OUT) publish(SIGNED_OUT);
    return SIGNED_OUT;
  }
  const userId = session.user.id;
  if (inflight?.userId === userId) return inflight.promise;
  if (!force && state.status === 'ready' && state.userId === userId) return state;

  const gen = ++generation;
  const promise = (async (): Promise<CurrentProfileState> => {
    let next: CurrentProfileState;
    try {
      const res = await fetch('/api/me', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const { profile } = (await res.json()) as { profile: CurrentProfile | null };
      next = { status: 'ready', userId, sessionEmail: session.user.email ?? null, profile, isAdmin: Boolean(profile?.is_admin), error: false };
    } catch {
      next = { status: 'ready', userId, sessionEmail: session.user.email ?? null, profile: null, isAdmin: false, error: true };
    }
    // Ignore results that were superseded (e.g. signed out meanwhile).
    if (gen === generation) {
      publish(next);
      inflight = null;
    }
    return next;
  })();
  inflight = { userId, promise };
  return promise;
}

function ensureAuthSubscription() {
  if (authSubscribed) return;
  authSubscribed = true;
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      // Drop privileged UI state immediately on logout.
      generation += 1;
      inflight = null;
      publish(SIGNED_OUT);
      return;
    }
    if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
      // Defer: calling auth methods inside this callback can dead-lock supabase-js.
      // SIGNED_IN for the already-loaded user (e.g. tab refocus) costs no request.
      setTimeout(() => { void loadCurrentProfile({ force: event === 'USER_UPDATED' }); }, 0);
    }
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** React binding. All components share one request and one auth listener. */
export function useCurrentProfile(enabled = true): CurrentProfileState {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => LOADING);
  useEffect(() => {
    if (!enabled) return;
    ensureAuthSubscription();
    void loadCurrentProfile();
  }, [enabled]);
  return snapshot;
}
