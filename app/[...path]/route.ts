import { NextResponse } from 'next/server';

// Existing pages, API handlers and static files are matched before this route.
export function GET(request: Request) {
  return NextResponse.redirect(new URL('/', request.url));
}
