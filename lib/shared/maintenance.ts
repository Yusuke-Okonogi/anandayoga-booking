// Maintenance mode (A-3). Pure helpers shared by proxy.ts, API routes, the
// client banner and tests. The switch is the server-only environment variable
// MAINTENANCE_MODE (see docs/maintenance-mode.md):
//
//   off     (or unset)  normal operation
//   writes              read-only: pages and lesson lists stay available,
//                       every write through the app is refused
//   full                app screens (booking, my page, admin, visitor, login)
//                       show a maintenance page; only static public pages and
//                       the external-content APIs answer
//
// Unknown values fail CLOSED to `full`, so a typo can never leave writes open.

export type MaintenanceMode = 'off' | 'writes' | 'full';

const OFF = new Set(['', 'off', 'false', '0', 'no']);
const WRITES = new Set(['writes', 'read-only', 'readonly']);
const FULL = new Set(['full', 'on', 'true', '1', 'yes']);

export function parseMaintenanceMode(raw: string | null | undefined): { mode: MaintenanceMode; recognized: boolean } {
  const value = (raw ?? '').trim().toLowerCase();
  if (OFF.has(value)) return { mode: 'off', recognized: true };
  if (WRITES.has(value)) return { mode: 'writes', recognized: true };
  if (FULL.has(value)) return { mode: 'full', recognized: true };
  return { mode: 'full', recognized: false };
}

export const MAINTENANCE_ERROR_CODE = 'MAINTENANCE';
export const MAINTENANCE_MESSAGE = 'ただいまシステムメンテナンス中のため、予約・キャンセル・登録内容の変更はご利用いただけません。終了まで今しばらくお待ちください。';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** API paths that only read external content (no database access). */
export const FULL_MODE_API_ALLOWLIST = new Set(['/api/maintenance', '/api/schedules', '/api/instagram']);

/** App screens replaced by the maintenance page in `full` mode. */
const FULL_MODE_PAGE_PREFIXES = ['/booking', '/mypage', '/admin', '/visitor', '/login', '/auth'];

export type MaintenanceDecision =
  | { action: 'allow' }
  | { action: 'reject-api' }
  | { action: 'maintenance-page' };

/** What the proxy must do with a request under the given mode. */
export function decideMaintenance(mode: MaintenanceMode, method: string, pathname: string): MaintenanceDecision {
  if (mode === 'off') return { action: 'allow' };
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/api/maintenance') return { action: 'allow' };
  if (path === '/api' || path.startsWith('/api/')) {
    if (!SAFE_METHODS.has(method.toUpperCase())) return { action: 'reject-api' };
    if (mode === 'full' && !FULL_MODE_API_ALLOWLIST.has(path)) return { action: 'reject-api' };
    return { action: 'allow' };
  }
  // the app has no Server Actions, but refuse any non-read request to a page as well
  if (!SAFE_METHODS.has(method.toUpperCase())) return { action: 'reject-api' };
  if (mode === 'full' && FULL_MODE_PAGE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return { action: 'maintenance-page' };
  }
  return { action: 'allow' };
}
