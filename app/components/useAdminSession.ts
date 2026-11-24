'use client';

import { useCurrentProfile } from '@/lib/client/current-profile';

/**
 * 管理者ステータス表示用の判定（UI表示のみ）。
 * profilesを直接読まず、サーバーで検証される /api/me の共有結果を使う。
 */
export function useAdminSession(enabled = true) {
  const { isAdmin } = useCurrentProfile(enabled);
  return enabled && isAdmin;
}
