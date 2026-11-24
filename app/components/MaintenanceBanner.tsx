'use client';

import { useMaintenanceMode } from '@/lib/client/maintenance';
import { MAINTENANCE_MESSAGE } from '@/lib/shared/maintenance';

/** Site-wide notice while MAINTENANCE_MODE is `writes` or `full`. */
export default function MaintenanceBanner() {
  const mode = useMaintenanceMode();
  if (!mode || mode === 'off') return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-maintenance-banner={mode}
      className="w-full border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm leading-relaxed text-amber-900"
    >
      <strong className="mr-1">メンテナンス中</strong>
      {MAINTENANCE_MESSAGE}
    </div>
  );
}
