import { NextResponse } from 'next/server';
import { enforceRateLimit, requireAdmin } from '@/lib/server/security';
import { rejectIfMaintenance } from '@/lib/server/maintenance';
import { classifyEvents, suspectedIdChange, type CalendarEvent, type StoredLesson } from '@/lib/shared/calendar-sync';

const MAX_PAGES = 20;
const CHUNK = 50;
const NOT_CANCELLED = 'type.is.null,type.neq.cancelled';

type StoredWithReservations = StoredLesson & { reservations: { id: string; status: string | null }[] | null };
type ReviewItem = { title: string; start_time: string; reason: string };
type ContactItem = { title: string; start_time: string; reservations: number };

const chunks = <T,>(values: T[]) => Array.from({ length: Math.ceil(values.length / CHUNK) }, (_, i) => values.slice(i * CHUNK, (i + 1) * CHUNK));

/** Reads every page before anything is written; any irregular answer throws. */
async function fetchAllEvents(base: string, calendarId: string, apiKey: string, timeMin: Date, timeMax: Date): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];
  let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({
      key: apiKey, timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(),
      singleEvents: 'true', orderBy: 'startTime', showDeleted: 'true', maxResults: '2500',
    });
    if (pageToken) query.set('pageToken', pageToken);
    let res: Response;
    try {
      res = await fetch(`${base}/calendars/${encodeURIComponent(calendarId)}/events?${query}`, {
        cache: 'no-store', signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new Error('Googleカレンダーに接続できませんでした');
    }
    if (!res.ok) throw new Error(`Googleカレンダーの取得に失敗しました (${res.status})`);
    const data = await res.json().catch(() => null);
    if (!data || data.error || !Array.isArray(data.items)) throw new Error('Googleカレンダーの応答が正しくありません');
    events.push(...data.items);
    if (!data.nextPageToken) return events;
    pageToken = data.nextPageToken;
  }
  throw new Error('Googleカレンダーの予定が多すぎるため中断しました');
}

export async function POST(request: Request) {
  const maintenance = rejectIfMaintenance();
  if (maintenance) return maintenance;
  const limited = enforceRateLimit(request, 'calendar-sync', 5, 60_000);
  if (limited) return limited;
  const auth = await requireAdmin(request);
  if ('error' in auth) return auth.error;
  const supabase = auth.admin;
  const apiKey = process.env.GOOGLE_CALENDAR_API_KEY;
  const calendarId = process.env.GOOGLE_CALENDAR_ID;
  const calendarApiBase = process.env.GOOGLE_CALENDAR_API_BASE_URL || 'https://www.googleapis.com/calendar/v3';

  if (!apiKey || !calendarId) {
    return NextResponse.json({ error: 'API Key or Calendar ID is missing' }, { status: 500 });
  }

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 1);
  const endDate = new Date();
  endDate.setMonth(endDate.getMonth() + 3);

  let items: CalendarEvent[];
  try {
    items = await fetchAllEvents(calendarApiBase, calendarId, apiKey, startDate, endDate);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sync failed';
    console.error('Calendar sync aborted before any change:', message);
    return NextResponse.json({ error: `${message}。レッスンは変更していません。` }, { status: 502 });
  }

  try {
    const { active, deleted, anomalies } = classifyEvents(items);
    const syncErrors: string[] = [];
    let count = 0;

    // 1. Events that exist in Google (this also restores a lesson whose event came back).
    for (const { lesson } of active) {
      const { error } = await supabase.from('lessons').upsert(lesson, { onConflict: 'google_calendar_event_id' });
      if (error) syncErrors.push(`${lesson.google_calendar_event_id}: ${error.message}`);
      else count++;
    }

    // 2. Explicit Google deletions only. An event that is merely absent from the
    //    answer never cancels anything. Rows are never deleted and reservations
    //    are not changed; lessons that already ended keep their history.
    const cancelled: ContactItem[] = [];
    const needsReview: ReviewItem[] = [];
    const now = new Date().toISOString();
    const load = async (eventIds: string[]) => {
      const rows: StoredWithReservations[] = [];
      for (const ids of chunks(eventIds)) {
        const { data, error } = await supabase.from('lessons')
          .select('id,google_calendar_event_id,title,start_time,end_time,type,created_at,reservations(id,status)')
          .in('google_calendar_event_id', ids);
        if (error) syncErrors.push(`lookup: ${error.message}`);
        else rows.push(...(data as unknown as StoredWithReservations[]));
      }
      return rows;
    };
    const deletedById = new Map(deleted.map((event) => [event.id as string, event]));
    const targets = (await load([...deletedById.keys()]))
      .filter((lesson) => lesson.type !== 'cancelled' && Date.parse(lesson.end_time) > Date.parse(now));

    if (targets.length > 0) {
      const known = new Map((await load(active.map(({ lesson }) => lesson.google_calendar_event_id)))
        .map((lesson) => [lesson.google_calendar_event_id as string, lesson as StoredLesson]));
      for (const lesson of targets) {
        const event = deletedById.get(lesson.google_calendar_event_id as string);
        if (!event) continue;
        const hold = (reason: string) => needsReview.push({ title: lesson.title, start_time: lesson.start_time, reason });
        if (syncErrors.length > 0) { hold('データベースの処理に失敗したため'); continue; }
        if (anomalies.length > 0) { hold(`Googleの応答に異常があるため（${anomalies[0]}）`); continue; }
        if (suspectedIdChange(event, lesson, active, known)) { hold('予定が作り直された、またはIDが変わった可能性があるため'); continue; }
        const { data, error } = await supabase.from('lessons')
          .update({ type: 'cancelled' })
          .eq('id', lesson.id).gt('end_time', now).or(NOT_CANCELLED)
          .select('id,reservations(id,status)');
        if (error) { syncErrors.push(`${lesson.google_calendar_event_id}: ${error.message}`); continue; }
        const row = data?.[0] as { reservations?: { status: string | null }[] } | undefined;
        if (!row) continue;
        cancelled.push({
          title: lesson.title, start_time: lesson.start_time,
          reservations: (row.reservations ?? []).filter((reservation) => reservation.status !== 'cancelled').length,
        });
      }
    }

    const contactRequired = cancelled.filter((lesson) => lesson.reservations > 0);
    const summary = {
      updatedCount: count,
      skippedCancelledCount: deleted.length,
      cancelledCount: cancelled.length,
      contactRequired,
      needsReview,
      anomalies,
    };
    if (syncErrors.length > 0) {
      console.error('Calendar sync database errors:', syncErrors.length, syncErrors[0]);
      return NextResponse.json({ error: 'Calendar sync completed with database errors', failedCount: syncErrors.length, ...summary }, { status: 502 });
    }
    const message = [
      `${count}件更新`,
      cancelled.length ? `開催中止${cancelled.length}件` : '',
      contactRequired.length ? `予約者への連絡が必要${contactRequired.length}件` : '',
      needsReview.length ? `要確認${needsReview.length}件（中止にしていません）` : '',
      anomalies.length ? `読み取れない予定などの異常${anomalies.length}件` : '',
    ].filter(Boolean).join('、');
    return NextResponse.json({ success: true, message, ...summary });
  } catch (error: unknown) {
    console.error('Sync Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Sync failed' }, { status: 500 });
  }
}
