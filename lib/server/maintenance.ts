import { NextResponse } from 'next/server';
import { MAINTENANCE_ERROR_CODE, MAINTENANCE_MESSAGE, parseMaintenanceMode, type MaintenanceMode } from '@/lib/shared/maintenance';

let warned = false;

/** Current mode from the server-only MAINTENANCE_MODE variable (read per request). */
export function getMaintenanceMode(): MaintenanceMode {
  const { mode, recognized } = parseMaintenanceMode(process.env.MAINTENANCE_MODE);
  if (!recognized && !warned) {
    warned = true;
    console.warn('MAINTENANCE_MODE has an unknown value; failing closed to "full"');
  }
  return mode;
}

export const MAINTENANCE_HEADERS = { 'Cache-Control': 'no-store', 'Retry-After': '600' } as const;

export function maintenanceApiResponse(mode: MaintenanceMode) {
  return NextResponse.json(
    { error: MAINTENANCE_MESSAGE, code: MAINTENANCE_ERROR_CODE, mode },
    { status: 503, headers: { ...MAINTENANCE_HEADERS, 'x-maintenance-mode': mode } },
  );
}

/**
 * Defense in depth for write routes: call first in every mutating handler, so a
 * write is refused even if the proxy matcher ever stops covering the path.
 */
export function rejectIfMaintenance(): NextResponse | null {
  const mode = getMaintenanceMode();
  return mode === 'off' ? null : maintenanceApiResponse(mode);
}

/** For read routes that touch the database: refused only in `full` mode. */
export function rejectReadIfFullMaintenance(): NextResponse | null {
  const mode = getMaintenanceMode();
  return mode === 'full' ? maintenanceApiResponse(mode) : null;
}

/** Self-contained maintenance page (no React, no database), safe on any DB version. */
export function maintenancePageResponse(mode: MaintenanceMode) {
  const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>メンテナンス中 | Ananda Yoga</title>
<style>
:root{--bg:#F7F5F0;--fg:#2b2b2b;--muted:#6b6b6b;--card:#fff;--line:#e7e2d8;--accent:#b8862b}
@media (prefers-color-scheme:dark){:root{--bg:#1c1b19;--fg:#eeeae2;--muted:#b4aea3;--card:#262420;--line:#3a3731;--accent:#d9a548}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);
font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;line-height:1.8;padding:16px}
main{max-width:520px;width:100%;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:32px 24px;text-align:center}
.mark{width:48px;height:48px;border-radius:50%;margin:0 auto 16px;display:grid;place-items:center;background:var(--accent);color:#fff;font-weight:700}
h1{font-size:1.25rem;margin:0 0 12px}p{margin:0 0 12px;color:var(--muted);font-size:.95rem}a{color:var(--accent)}
</style></head><body><main role="main">
<div class="mark" aria-hidden="true">A</div>
<h1>ただいまメンテナンス中です</h1>
<p>${MAINTENANCE_MESSAGE}</p>
<p>ご不便をおかけして申し訳ございません。</p>
<p><a href="/">トップページへ戻る</a></p>
</main></body></html>`;
  return new NextResponse(html, {
    status: 503,
    headers: { ...MAINTENANCE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'x-maintenance-mode': mode },
  });
}
