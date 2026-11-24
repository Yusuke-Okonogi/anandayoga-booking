// Maps the error codes raised by the Phase 1 reservation RPCs
// (supabase/migrations/202611170003_phase1_reservation_rpc.sql) to UI text.
export const RESERVATION_ERROR_MESSAGES: Record<string, string> = {
  NOT_AUTHENTICATED: 'ログインが必要です。',
  FORBIDDEN: 'この操作の権限がありません。',
  MEMBER_NOT_FOUND: '会員データが見つかりません。',
  LESSON_NOT_FOUND: 'レッスンが見つかりません。',
  NOT_RESERVABLE: 'このレッスンはWeb予約の対象外です。',
  DEADLINE_PASSED: '予約受付時間を過ぎています（開始1時間前まで）。',
  LESSON_FULL: '満員のため予約できません。',
  ALREADY_RESERVED: 'すでにこのレッスンを予約済みです。',
  RESERVATION_NOT_FOUND: '予約が見つかりません。',
  ALREADY_CANCELLED: 'この予約はすでにキャンセルされています。',
  ALREADY_ATTENDED: '受付済みの予約はキャンセルできません。',
  CANCEL_DEADLINE_PASSED: 'キャンセル受付時間を過ぎています（開始1時間前まで）。スタジオへご連絡ください。',
  RESERVATION_CANCELLED: 'キャンセル済みの予約は受付できません。',
  VISITOR_NOT_VERIFIED: 'ビジター予約を確認できませんでした。',
  LESSON_HAS_RESERVATIONS: '有効な予約があるため削除できません。先に予約をキャンセルしてください。',
  // Phase 1.5 (visitor verification / cancel links)
  MEMBER_EXISTS: 'このメールアドレスは会員登録済みです。ログインして予約してください。',
  VERIFICATION_RATE_LIMITED: '確認コードの発行回数が上限に達しました。しばらくしてからお試しください。',
  VERIFICATION_NOT_FOUND: '確認手続きが見つかりません。最初からやり直してください。',
  VERIFICATION_ALREADY_USED: 'この確認手続きはすでに処理済みです。',
  RESEND_LIMIT: '確認コードの再送回数が上限に達しました。最初からやり直してください。',
  RESEND_TOO_SOON: '再送は60秒ほど待ってからお試しください。',
  TOO_MANY_ATTEMPTS: '確認コードの入力回数が上限に達しました。最初からやり直してください。',
  CODE_EXPIRED: '確認コードの有効期限が切れました。再送してください。',
  VERIFICATION_NOT_VERIFIED: 'メールアドレスの確認が完了していません。',
  INVALID_TOKEN: 'キャンセル用リンクが無効です。',
  TOKEN_USED: 'このキャンセル用リンクはすでに使用されています。',
  TOKEN_EXPIRED: 'キャンセル用リンクの有効期限が切れています。',
  INVALID_INPUT: '入力内容を確認してください。',
  // Phase 1.6
  NOT_A_VISITOR: 'この会員にはビジタータグが付いていません。',
};

export type ReservationErrorCode = keyof typeof RESERVATION_ERROR_MESSAGES;

export function reservationErrorCode(error: unknown): string | null {
  const message = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  return message in RESERVATION_ERROR_MESSAGES ? message : null;
}

export function reservationErrorMessage(error: unknown, fallback = '処理に失敗しました。'): string {
  const code = reservationErrorCode(error);
  if (code) return RESERVATION_ERROR_MESSAGES[code];
  // 42501 = privilege revoked, e.g. while supabase/maintenance/maintenance_on.sql is active
  const pgCode = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  if (pgCode === '42501') return MAINTENANCE_OR_FORBIDDEN_MESSAGE;
  return fallback;
}

export const MAINTENANCE_OR_FORBIDDEN_MESSAGE = 'この操作は現在ご利用いただけません（メンテナンス中の可能性があります）。';

/** Admin may retry these with an explicit override. */
export function isOverridableReservationError(error: unknown): boolean {
  const code = reservationErrorCode(error);
  return code === 'LESSON_FULL' || code === 'DEADLINE_PASSED' || code === 'CANCEL_DEADLINE_PASSED' || code === 'ALREADY_ATTENDED';
}
