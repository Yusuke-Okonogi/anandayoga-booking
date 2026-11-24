import { NextResponse } from 'next/server';

// Phase 0 emergency control: keep existing LINE IDs untouched while preventing
// new login/link attempts until verified state, nonce and PKCE are implemented.
export async function GET() {
  return NextResponse.json(
    { error: 'LINE login and account linking are temporarily unavailable' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
