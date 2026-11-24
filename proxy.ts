import { NextResponse, type NextRequest } from 'next/server';
import { decideMaintenance } from '@/lib/shared/maintenance';
import { getMaintenanceMode, maintenanceApiResponse, maintenancePageResponse } from '@/lib/server/maintenance';

const DEV_ONLY = [/^\/ui-preview(\/|$)/, /^\/api\/dev(\/|$)/];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Development-only routes never exist in production builds.
  if (process.env.NODE_ENV === 'production' && DEV_ONLY.some((re) => re.test(pathname))) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  // Maintenance mode (A-3): MAINTENANCE_MODE is read on every request.
  const mode = getMaintenanceMode();
  const decision = decideMaintenance(mode, request.method, pathname);
  if (decision.action === 'reject-api') return maintenanceApiResponse(mode);
  if (decision.action === 'maintenance-page') return maintenancePageResponse(mode);

  const response = NextResponse.next();
  if (mode !== 'off') response.headers.set('x-maintenance-mode', mode);
  return response;
}

export const config = {
  // Every route except build assets and static files.
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|css|js|map|txt|xml|woff2?)$).*)'],
};
