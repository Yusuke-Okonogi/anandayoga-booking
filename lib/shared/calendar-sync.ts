// Pure rules of the Google Calendar import (no I/O), see app/api/sync/route.ts.

import { publicDescription } from './calendar-description.ts';

export type CalendarEvent = {
  id?: unknown;
  status?: unknown;
  summary?: string;
  description?: string;
  updated?: string;
  recurringEventId?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
};

export type LessonInput = {
  google_calendar_event_id: string;
  title: string;
  instructor_name: string;
  difficulty_level: string;
  capacity: number;
  start_time: string;
  end_time: string;
  description: string;
  type: string;
};

export type StoredLesson = {
  id: string;
  google_calendar_event_id: string | null;
  title: string;
  start_time: string;
  end_time: string;
  type: string | null;
  created_at: string;
};

export type ActiveEvent = { event: CalendarEvent; lesson: LessonInput };

const normalizeString = (str: string) => str
  .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
  .replace(/　/g, ' ')
  .trim();

/** Calendar event -> lesson row. null when it has no usable id / start / end. */
export function parseLesson(event: CalendarEvent): LessonInput | null {
  if (typeof event.id !== 'string' || !event.id) return null;
  const allDay = event.start?.date;
  const startTime = allDay ? `${allDay}T00:00:00` : event.start?.dateTime;
  const endTime = allDay ? `${allDay}T23:59:59` : event.end?.dateTime;
  if (!startTime || !endTime || !Number.isFinite(Date.parse(startTime)) || !Number.isFinite(Date.parse(endTime))) return null;

  const originalSummary = event.summary || '名称未設定';
  const normalized = normalizeString(originalSummary);
  // A: [強度][講師][定員]タイトル  B: [強度][講師]タイトル  C: [講師]タイトル
  const full = normalized.match(/^\[(.*?)\].*?\[(.*?)\].*?\[(.*?)\].*?(.*)$/);
  const normal = normalized.match(/^\[(.*?)\].*?\[(.*?)\].*?(.*)$/);
  const simple = normalized.match(/^\[(.*?)\].*?(.*)$/);

  let difficulty = '★';
  let instructor = 'TBA';
  let capacity = 5;
  let title = originalSummary;
  if (full) {
    difficulty = full[1];
    instructor = full[2];
    const parsed = parseInt(full[3], 10);
    if (!isNaN(parsed)) capacity = parsed;
    title = full[4].trim();
  } else if (normal) {
    difficulty = normal[1];
    instructor = normal[2];
    title = normal[3].trim();
  } else if (simple) {
    instructor = simple[1];
    title = simple[2].trim();
  }
  if (difficulty === '★1') difficulty = 'オールレベルのやさしいクラス';
  else if (difficulty === '★2') difficulty = '中級クラス';

  let type = 'normal';
  if (allDay) {
    type = 'personal';
    if (!full) capacity = 1;
  }
  if (title.includes('養成講座') || (!allDay && originalSummary.includes('養成講座'))) type = 'training';

  return {
    google_calendar_event_id: event.id,
    title,
    instructor_name: instructor,
    difficulty_level: difficulty,
    capacity,
    start_time: startTime,
    end_time: endTime,
    description: publicDescription(event.description),
    type,
  };
}

export type ClassifiedEvents = {
  active: ActiveEvent[];
  /** Explicit Google deletions ("cancelled" tombstones). */
  deleted: CalendarEvent[];
  /** Why this response is not trusted for cancelling lessons (empty = trusted). */
  anomalies: string[];
};

export function classifyEvents(items: CalendarEvent[]): ClassifiedEvents {
  const active: ActiveEvent[] = [];
  const deleted: CalendarEvent[] = [];
  const anomalies: string[] = [];
  for (const event of items) {
    if (!event || typeof event.id !== 'string' || !event.id) { anomalies.push('IDのない予定'); continue; }
    if (event.status === 'cancelled') { deleted.push(event); continue; }
    if (event.status !== 'confirmed' && event.status !== 'tentative') { anomalies.push('状態が不明な予定'); continue; }
    const lesson = parseLesson(event);
    if (lesson) active.push({ event, lesson });
    else anomalies.push('日時が読み取れない予定');
  }
  const activeIds = new Set(active.map((item) => item.event.id));
  if (deleted.some((event) => activeIds.has(event.id))) anomalies.push('同じIDが有効と削除の両方にある予定');
  if (deleted.length > 0 && active.length === 0) anomalies.push('有効な予定が1件もない');
  return { active, deleted, anomalies };
}

const jstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
const seriesBase = (id: string | undefined) => id?.split('_R')[0];
const WEEK_MS = 7 * 24 * 3600_000;

/**
 * True when the deleted event may live on under another event id: editing a
 * recurring series ("this and following") or re-creating an event gives it a
 * new id. Looks for an active event that only became a lesson AFTER the
 * deletion and is the same class on the same day, or a split of the same series.
 * The result is the same on every later sync (it uses stored timestamps).
 */
export function suspectedIdChange(
  deleted: CalendarEvent,
  stored: StoredLesson,
  active: ActiveEvent[],
  storedByEventId: Map<string, StoredLesson>,
): boolean {
  const deletedAt = Date.parse(deleted.updated ?? '');
  const oldTitle = normalizeString(stored.title);
  return active.some(({ event, lesson }) => {
    const sameDay = normalizeString(lesson.title) === oldTitle && jstDate(lesson.start_time) === jstDate(stored.start_time);
    const splitSeries = !!deleted.recurringEventId && !!event.recurringEventId
      && deleted.recurringEventId !== event.recurringEventId
      && seriesBase(deleted.recurringEventId) === seriesBase(event.recurringEventId)
      && Math.abs(Date.parse(lesson.start_time) - Date.parse(stored.start_time)) <= WEEK_MS;
    if (!sameDay && !splitSeries) return false;
    const known = storedByEventId.get(lesson.google_calendar_event_id);
    const knownSince = known ? Date.parse(known.created_at) : NaN;
    return !(Number.isFinite(deletedAt) && Number.isFinite(knownSince) && knownSince <= deletedAt);
  });
}
