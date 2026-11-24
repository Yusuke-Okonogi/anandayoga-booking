import { NextResponse } from 'next/server';
import { getMaintenanceMode } from '@/lib/server/maintenance';
import { MAINTENANCE_MESSAGE } from '@/lib/shared/maintenance';

// Always evaluated per request (never prerendered), so the answer follows the
// deployment's MAINTENANCE_MODE value. No database access.
export const dynamic = 'force-dynamic';

export function GET() {
  const mode = getMaintenanceMode();
  return NextResponse.json(
    { mode, message: mode === 'off' ? null : MAINTENANCE_MESSAGE },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
