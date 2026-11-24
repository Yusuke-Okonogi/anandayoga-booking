import { NextResponse } from 'next/server';

// Phase 1.5: unverified visitor booking is retired. Visitors book through
//   POST /api/visitor/verification          (send code)
//   POST /api/visitor/verification/resend   (resend code)
//   POST /api/visitor/verification/confirm  (verify code + book)
export async function POST() {
  return NextResponse.json(
    { error: 'この予約方法は終了しました。画面を再読み込みして、メール確認付きの予約をご利用ください。', code: 'GONE' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  );
}
