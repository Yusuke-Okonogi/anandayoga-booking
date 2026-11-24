'use client';

import { useEffect, useState } from 'react';
import { MAINTENANCE_MESSAGE, type MaintenanceMode } from '@/lib/shared/maintenance';

// The browser learns the mode from GET /api/maintenance (evaluated per request
// on the server), so it always matches the deployment's MAINTENANCE_MODE.
// This layer is only for clear UI: the proxy, every write route and (for long
// maintenance) the database privileges refuse writes on their own.

let cached: MaintenanceMode | null = null;
let inflight: Promise<MaintenanceMode> | null = null;

export function loadMaintenanceMode(): Promise<MaintenanceMode> {
  if (cached) return Promise.resolve(cached);
  inflight ??= fetch('/api/maintenance', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : { mode: 'off' }))
    .then((body: { mode?: MaintenanceMode }) => {
      cached = body.mode === 'writes' || body.mode === 'full' ? body.mode : 'off';
      return cached;
    })
    .catch(() => {
      inflight = null; // retry on the next call; the server still enforces the mode
      return 'off' as MaintenanceMode;
    });
  return inflight;
}

export function useMaintenanceMode(): MaintenanceMode | null {
  const [mode, setMode] = useState<MaintenanceMode | null>(cached);
  useEffect(() => {
    let alive = true;
    loadMaintenanceMode().then((m) => { if (alive) setMode(m); });
    return () => { alive = false; };
  }, []);
  return mode;
}

/**
 * Call at the start of every write handler. Returns true (and tells the user)
 * when maintenance is active, so the handler can stop before touching the API.
 */
export function blockedByMaintenance(notify: (message: string) => void = (m) => window.alert(m)): boolean {
  if (cached && cached !== 'off') {
    notify(MAINTENANCE_MESSAGE);
    return true;
  }
  return false;
}
