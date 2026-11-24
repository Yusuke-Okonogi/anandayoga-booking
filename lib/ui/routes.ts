/**
 * Routes rendered with the new app UI (PublicShell / admin shell). The legacy
 * marketing-site navigation (Sidebar, MobileHeader, AdminStatusBanner) in the
 * root layout hides itself on these paths so navigation is never duplicated.
 */
const APP_ROUTE_PREFIXES = ['/booking', '/mypage', '/login', '/visitor', '/admin', '/ui-preview'];

export function isAppRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return APP_ROUTE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
