import { authHeaders } from './auth-fetch';
import { RESERVATION_ERROR_MESSAGES } from '@/lib/shared/reservation-errors';

type Adjustment =
  | { action: 'reserve'; lessonId: string; userId: string; override: boolean }
  | { action: 'cancel'; reservationId: string; override: boolean }
  | { action: 'attendance'; reservationId: string; attended: boolean }
  | { action: 'deleteLesson'; lessonId: string };

export async function adjustReservation(body: Adjustment): Promise<{ error: { message: string } | null }> {
  try {
    const response = await fetch('/api/admin/reservations', {
      method: 'POST', headers: await authHeaders(true), body: JSON.stringify(body),
    });
    const data = await response.json();
    const message = data.code && data.code in RESERVATION_ERROR_MESSAGES ? data.code : data.error || '処理に失敗しました。';
    return response.ok ? { error: null } : { error: { message } };
  } catch {
    return { error: { message: '通信に失敗しました。画面を更新して処理結果を確認してください。' } };
  }
}
