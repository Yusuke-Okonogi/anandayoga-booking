import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json(
    { error: 'LINE login and account linking are temporarily unavailable' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
