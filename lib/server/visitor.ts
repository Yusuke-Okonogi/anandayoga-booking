import 'server-only';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { escapeHtml } from '@/lib/shared/security-utils';
import { RESERVATION_ERROR_MESSAGES, reservationErrorCode } from '@/lib/shared/reservation-errors';

export function visitorSecret(): string | null {
  const secret = process.env.VISITOR_CODE_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export function newVerificationId(): string {
  return randomUUID();
}

/** 6-digit code from a CSPRNG. */
export function newVerificationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** HMAC-SHA256(secret, "<verificationId>:<code>") as hex. Only this is stored. */
export function hashVerificationCode(secret: string, verificationId: string, code: string): string {
  return createHmac('sha256', secret).update(`${verificationId}:${code}`).digest('hex');
}

/** 256-bit cancel token (base64url) and its SHA-256 hex hash (stored). */
export function newCancelToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashCancelToken(token) };
}

export function hashCancelToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isCancelToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function isVerificationCode(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

export function isPhone(value: string): boolean {
  return /^[0-9+\-() ]{1,30}$/.test(value);
}

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
}

export function formatJst(value: string | Date): string {
  return new Date(value).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit',
  });
}

const STATUS_BY_CODE: Record<string, number> = {
  MEMBER_EXISTS: 409, ALREADY_RESERVED: 409, LESSON_FULL: 409, DEADLINE_PASSED: 409, NOT_RESERVABLE: 409,
  VERIFICATION_ALREADY_USED: 409, CANCEL_DEADLINE_PASSED: 409, ALREADY_CANCELLED: 409, ALREADY_ATTENDED: 409,
  TOKEN_USED: 409, TOKEN_EXPIRED: 410, VERIFICATION_RATE_LIMITED: 429, RESEND_LIMIT: 429, RESEND_TOO_SOON: 429,
  TOO_MANY_ATTEMPTS: 429, VERIFICATION_NOT_FOUND: 404, INVALID_TOKEN: 404, LESSON_NOT_FOUND: 404,
  INVALID_INPUT: 400, VERIFICATION_NOT_VERIFIED: 409, VISITOR_NOT_VERIFIED: 409,
};

/** Maps an RPC error to a JSON response; unknown errors become null (caller → 500). */
export function rpcErrorResponse(error: unknown): NextResponse | null {
  const code = reservationErrorCode(error);
  if (!code) return null;
  return NextResponse.json(
    { error: RESERVATION_ERROR_MESSAGES[code], code, ...(code === 'MEMBER_EXISTS' ? { action: 'login' } : {}) },
    { status: STATUS_BY_CODE[code] || 409, headers: { 'Cache-Control': 'no-store' } },
  );
}

const style = 'font-family: sans-serif; color: #333; line-height: 1.6;';

export function codeMailHtml(name: string, code: string, lessonTitle: string, lessonStart: string) {
  return `<div style="${style}"><h2>${escapeHtml(name)} 様</h2>
<p>ビジター予約の確認コードです。予約画面に入力してください。</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${escapeHtml(code)}</p>
<p>クラス: ${escapeHtml(lessonTitle)}<br>日時: ${escapeHtml(formatJst(lessonStart))}</p>
<p>コードの有効期限は10分です。お心当たりのない場合はこのメールを破棄してください。</p></div>`;
}

/**
 * Sent instead of a code when the address already has a member account. The
 * HTTP response is identical to the code case, so only the address owner
 * learns that the address is registered.
 */
export function memberNoticeMailHtml(lessonTitle: string, lessonStart: string) {
  const login = `${appUrl()}/login`;
  return `<div style="${style}">
<p>Ananda Yoga のビジター予約で、このメールアドレスが入力されました。</p>
<p>このメールアドレスは会員として登録済みのため、確認コードは発行していません。<br>
会員ページにログインしてご予約ください（クラス: ${escapeHtml(lessonTitle)} / ${escapeHtml(formatJst(lessonStart))}）。</p>
<p><a href="${escapeHtml(login)}">${escapeHtml(login)}</a></p>
<p>パスワードをお忘れの場合は、ログイン画面の「パスワードを忘れた方」から再設定できます。<br>
お心当たりのない場合は、このメールを破棄してください。</p></div>`;
}

/**
 * Pads a response to a minimum duration plus jitter so that the registered /
 * unregistered paths cannot be told apart by timing.
 */
export async function padResponse<T>(startedAt: number, response: T, minMs = 700, jitterMs = 150): Promise<T> {
  const target = minMs + randomInt(0, jitterMs + 1);
  const wait = target - (Date.now() - startedAt);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  return response;
}

export function reservedMailHtml(name: string, lessonTitle: string, lessonStart: string, instructor: string, cancelDeadline: string, cancelUrl: string) {
  return `<div style="${style}"><h2>${escapeHtml(name)} 様</h2>
<p>ご予約ありがとうございます。以下の内容で承りました。</p>
<p><strong>クラス:</strong> ${escapeHtml(lessonTitle)}<br><strong>日時:</strong> ${escapeHtml(formatJst(lessonStart))}<br><strong>担当:</strong> ${escapeHtml(instructor || '未定')}</p>
<p>キャンセルは <strong>${escapeHtml(formatJst(cancelDeadline))}</strong> まで、次のリンクから行えます（1回のみ有効）。<br>
<a href="${escapeHtml(cancelUrl)}">${escapeHtml(cancelUrl)}</a></p>
<p>レッスン開始の10分前までにお越しください。受付にて簡単な会員登録のお手続きをお願いいたします。</p></div>`;
}
