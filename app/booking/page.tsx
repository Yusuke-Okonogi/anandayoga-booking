'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, parseISO,
  startOfMonth, startOfWeek, subDays, subMonths, subWeeks,
} from 'date-fns';
import { ja } from 'date-fns/locale';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { authHeaders } from '@/lib/client/auth-fetch';
import { reservationErrorMessage } from '@/lib/shared/reservation-errors';
import ScheduleSection from '../components/ScheduleSection';
import type { News } from '../components/NewsSection';
import { Icon } from '@/app/components/ui/Icons';
import { PublicPageHeader } from '@/app/components/ui/PublicPageHeader';
import { Modal } from '@/app/components/ui/Modal';
import { blockedByMaintenance } from '@/lib/client/maintenance';

// microCMS monthly schedule images (client side, through our API route)
async function getSchedules() {
  try {
    const res = await fetch('/api/schedules');
    if (!res.ok) throw new Error('Failed to fetch schedules');
    const data = await res.json();
    return data.contents as News[];
  } catch {
    return [];
  }
}

type Lesson = {
  id: string;
  title: string;
  description?: string | null;
  instructor_name: string | null;
  start_time: string;
  end_time: string;
  difficulty_level: string | null;
  capacity: number | null;
  type: string | null;
  reservations: { id: string; user_id: string }[];
  reservation_count: number;
  // Phase 1.5: computed by the DB (same functions the RPCs enforce)
  booking_deadline?: string;
  cancel_deadline?: string;
};
type ViewMode = 'day' | 'week' | 'month';
type LessonPayload = { lessons?: Lesson[]; server_now?: string };

const lessonCache = new Map<string, { storedAt: number; payload: LessonPayload }>();
const LESSON_CACHE_MS = 30_000;
type Availability = { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral'; isFull: boolean; remaining: number };

const ONE_HOUR_MS = 60 * 60 * 1000;
const deadlineMs = (value: string | undefined, start: string) => (value ? new Date(value).getTime() : new Date(start).getTime() - ONE_HOUR_MS);
const VIEW_LABELS: Record<ViewMode, string> = { day: '日', week: '週', month: '月' };
const hhmm = (iso: string) => format(parseISO(iso), 'HH:mm');

function availability(lesson: Lesson): Availability {
  if (lesson.type === 'personal') return { label: '日程調整', tone: 'info', isFull: false, remaining: 0 };
  if (lesson.type === 'training') return { label: 'Web予約対象外', tone: 'neutral', isFull: true, remaining: 0 };
  const count = lesson.reservation_count ?? lesson.reservations.length;
  const capacity = lesson.capacity || 5;
  const remaining = Math.max(capacity - count, 0);
  if (count >= capacity) return { label: '満員', tone: 'danger', isFull: true, remaining };
  if (count / capacity >= 0.7) return { label: `残り${remaining}席`, tone: 'warning', isFull: false, remaining };
  return { label: `空席あり（残り${remaining}）`, tone: 'success', isFull: false, remaining };
}

export default function BookingPage() {
  const router = useRouter();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [schedules, setSchedules] = useState<News[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [lessonsLoading, setLessonsLoading] = useState(false);
  const [reservingId, setReservingId] = useState<string | null>(null);

  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>('week');
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement>(null);
  const [now, setNow] = useState(new Date());
  // Difference between the DB clock and this browser's clock (DB decides deadlines).
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const serverNow = now.getTime() + clockOffsetMs;

  // visitor / personal-request modals
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [targetLesson, setTargetLesson] = useState<Lesson | null>(null);
  const [visitorMode, setVisitorMode] = useState(false);
  const [visitorForm, setVisitorForm] = useState({ fullName: '', email: '', phone: '' });
  // Phase 1.5: visitor email verification (step 2 of the visitor booking)
  const [visitorVerification, setVisitorVerification] = useState<{ id: string; expiresAt: string } | null>(null);
  const [visitorCode, setVisitorCode] = useState('');
  const [visitorSubmitting, setVisitorSubmitting] = useState(false);
  const [personalInput, setPersonalInput] = useState({ time1: '', time2: '', remarks: '' });
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ subject: '', body: '' });
  const [sendingContact, setSendingContact] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => { setUser(data.user); setLoading(false); });
    getSchedules().then(setSchedules);
  }, []);

  const range = useMemo(() => {
    if (viewMode === 'month') {
      return { start: startOfWeek(startOfMonth(currentDate), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(currentDate), { weekStartsOn: 1 }) };
    }
    return { start: startOfWeek(currentDate, { weekStartsOn: 1 }), end: endOfWeek(currentDate, { weekStartsOn: 1 }) };
  }, [currentDate, viewMode]);

  const fetchLessons = useCallback(async (force = false) => {
    setLessonsLoading(true);
    const fetchEnd = addDays(range.end, 1);
    const { data: sessionData } = await supabase.auth.getSession();
    const cacheKey = `${sessionData.session?.user.id || 'guest'}:${range.start.toISOString()}:${fetchEnd.toISOString()}`;
    const cached = lessonCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.storedAt < LESSON_CACHE_MS) {
      if (cached.payload.server_now) setClockOffsetMs(new Date(cached.payload.server_now).getTime() - Date.now());
      if (cached.payload.lessons) setLessons(cached.payload.lessons);
      setLessonsLoading(false);
      return;
    }
    const response = await fetch(`/api/lessons?start=${encodeURIComponent(range.start.toISOString())}&end=${encodeURIComponent(fetchEnd.toISOString())}`, {
      headers: sessionData.session ? { Authorization: `Bearer ${sessionData.session.access_token}` } : {},
      cache: 'no-store',
    });
    const payload = response.ok ? await response.json() as LessonPayload : null;
    if (payload) {
      lessonCache.set(cacheKey, { storedAt: Date.now(), payload });
      if (lessonCache.size > 12) lessonCache.delete(lessonCache.keys().next().value!);
    }
    if (payload?.server_now) setClockOffsetMs(new Date(payload.server_now).getTime() - Date.now());
    if (payload?.lessons) setLessons(payload.lessons as Lesson[]);
    setLessonsLoading(false);
  }, [range]);

  useEffect(() => { fetchLessons(); }, [fetchLessons]);

  useEffect(() => {
    if (!selectedLessonId) return;
    const previous = document.activeElement as HTMLElement | null;
    detailRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedLessonId(null);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      previous?.focus?.();
    };
  }, [selectedLessonId]);

  // --- actions (unchanged business logic) ----------------------------------
  const resetVisitorState = () => {
    setVisitorMode(false);
    setVisitorForm({ fullName: '', email: '', phone: '' });
    setVisitorVerification(null);
    setVisitorCode('');
    setPersonalInput({ time1: '', time2: '', remarks: '' });
  };

  const handleReserveClick = (lesson: Lesson) => {
    if (lesson.type !== 'personal' && serverNow > deadlineMs(lesson.booking_deadline, lesson.start_time)) {
      alert('予約受付時間を過ぎています（開始1時間前まで）');
      return;
    }
    if (user) {
      if (lesson.type === 'personal') openPersonalRequest(lesson);
      else handleMemberReserve(lesson.id, lesson.title);
    } else {
      setTargetLesson(lesson);
      resetVisitorState();
      setShowLoginModal(true);
    }
  };

  const handleMemberReserve = async (lessonId: string, lessonTitle: string) => {
    if (blockedByMaintenance()) return;
    if (!user || !confirm(`「${lessonTitle}」を予約しますか？`)) return;
    setReservingId(lessonId);
    const reserveResponse = await fetch('/api/member-reserve', {
      method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ lessonId }),
    });
    const reserveResult = await reserveResponse.json().catch(() => ({}));
    if (!reserveResponse.ok) {
      alert(`予約に失敗しました: ${reserveResult.error || '処理に失敗しました。'}`);
    } else {
      try {
        const mailResponse = await fetch('/api/send-email', { method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ type: 'reservation', reservationId: reserveResult.reservationId }) });
        alert(mailResponse.ok ? '予約が完了しました。確認メールをお送りしました。' : '予約は完了しましたが、確認メールを送信できませんでした。');
      } catch {
        alert('予約は完了しましたが、メール送信時にエラーが発生しました。');
      }
    }
    fetchLessons(true);
    setReservingId(null);
  };

  const handleCancel = async (reservationId: string, lessonTitle: string) => {
    if (blockedByMaintenance()) return;
    if (!confirm(`「${lessonTitle}」の予約をキャンセルしますか？`)) return;
    // Phase 1: soft cancel through the RPC (1-hour deadline enforced in the DB).
    const { error } = await supabase.rpc('cancel_reservation', { p_reservation_id: reservationId });
    if (error) {
      alert(`キャンセルに失敗しました: ${reservationErrorMessage(error)}`);
    } else {
      await fetch('/api/send-email', { method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ type: 'cancellation', reservationId }) }).catch(() => undefined);
      alert('予約をキャンセルしました');
    }
    fetchLessons(true);
  };

  const openPersonalRequest = (lesson: Lesson) => {
    setTargetLesson(lesson);
    if (!user) {
      resetVisitorState();
      setShowLoginModal(true);
      return;
    }
    setPersonalInput({ time1: '', time2: '', remarks: '' });
    setContactForm({ subject: `パーソナル予約希望: ${lesson.title}`, body: '' });
    setContactModalOpen(true);
  };

  const handleContactSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance()) return;
    if (targetLesson?.type === 'personal') {
      if (!personalInput.time1) { alert('第一希望時間は必須です'); return; }
    } else if (!contactForm.subject || !contactForm.body) return;

    setSendingContact(true);
    try {
      const userName = 'ゲスト';
      const userEmail = user?.email;
      const finalBody = targetLesson?.type === 'personal'
        ? `\n■希望日時\n・第一希望: ${personalInput.time1}\n・第二希望: ${personalInput.time2 || 'なし'}\n\n■備考\n${personalInput.remarks || 'なし'}\n`
        : contactForm.body;
      const res = await fetch('/api/send-email', {
        method: 'POST',
        headers: user ? await authHeaders(true) : { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'contact', userEmail, userName, contactSubject: contactForm.subject, contactBody: finalBody }),
      });
      if (!res.ok) throw new Error('送信失敗');
      alert('リクエストを送信しました。\n担当者からの連絡をお待ちください。');
      setContactModalOpen(false);
      setContactForm({ subject: '', body: '' });
      setPersonalInput({ time1: '', time2: '', remarks: '' });
      setTargetLesson(null);
    } catch {
      alert('送信に失敗しました。');
    }
    setSendingContact(false);
  };

  const handleVisitorReserve = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance()) return;
    if (!targetLesson || !visitorForm.fullName || !visitorForm.email) return;
    if (targetLesson.type === 'personal' && !personalInput.time1) { alert('第一希望時間は必須です'); return; }
    if (!confirm(`「${targetLesson.title}」${targetLesson.type === 'personal' ? 'のリクエストを送信' : 'を予約'}しますか？`)) return;

    setReservingId(targetLesson.id);
    try {
      if (targetLesson.type === 'personal') {
        const res = await fetch('/api/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'contact',
            userEmail: visitorForm.email,
            userName: `${visitorForm.fullName} (ビジター)`,
            contactSubject: `【ビジター予約リクエスト】${targetLesson.title}`,
            contactBody: `\n■予約希望クラス\n${targetLesson.title}\n\n■ビジター情報\nお名前: ${visitorForm.fullName}\nEmail: ${visitorForm.email}\n電話: ${visitorForm.phone}\n\n■希望日時\n・第一希望: ${personalInput.time1}\n・第二希望: ${personalInput.time2 || 'なし'}\n\n■備考\n${personalInput.remarks || 'なし'}\n`,
          }),
        });
        if (!res.ok) throw new Error('送信失敗');
        alert('リクエストを送信しました。\n担当者からの連絡をお待ちください。');
      } else {
        const res = await fetch('/api/visitor-reserve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: visitorForm.fullName, email: visitorForm.email, phone: visitorForm.phone, lessonId: targetLesson.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.action === 'login' && confirm(`${data.error}\nログイン画面へ移動しますか？`)) router.push('/login');
          else if (data.action !== 'login') alert(`エラー: ${data.error || '予約できませんでした'}`);
          setReservingId(null);
          return;
        }
        alert(`予約が完了しました。${data.mailSent === false ? '\n確認メールの送信に失敗しました。' : '\n予約確認メールをお送りしました。'}`);
      }
      setShowLoginModal(false);
      fetchLessons(true);
    } catch (error) {
      alert(`エラー: ${error instanceof Error ? error.message : '送信に失敗しました'}`);
    }
    setReservingId(null);
  };

  const resetVisitorVerification = () => { setVisitorVerification(null); setVisitorCode(''); };

  const handleVisitorConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance()) return;
    if (!visitorVerification || visitorSubmitting) return;
    setVisitorSubmitting(true);
    try {
      const res = await fetch('/api/visitor/verification/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verificationId: visitorVerification.id, code: visitorCode.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.error || '予約に失敗しました');
        // These end the verification; the visitor has to start again.
        if (['LOCKED', 'ALREADY_USED', 'NOT_FOUND', 'MEMBER_EXISTS', 'LESSON_FULL', 'DEADLINE_PASSED', 'ALREADY_RESERVED', 'VERIFICATION_ALREADY_USED'].includes(data.code)) {
          resetVisitorVerification();
          fetchLessons(true);
        }
        return;
      }
      alert(`予約が完了しました。\n予約確認メールをお送りしました。${data.mailSent === false ? '\n（メール送信に失敗しました。キャンセルはスタジオへご連絡ください）' : '\nキャンセルはメール内のリンクから行えます。'}\n\n当日は受付にて簡単な会員登録をお願いいたします。`);
      resetVisitorVerification();
      setShowLoginModal(false);
      fetchLessons(true);
    } finally {
      setVisitorSubmitting(false);
    }
  };

  const handleVisitorResend = async () => {
    if (blockedByMaintenance()) return;
    if (!visitorVerification || visitorSubmitting) return;
    setVisitorSubmitting(true);
    try {
      const res = await fetch('/api/visitor/verification/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verificationId: visitorVerification.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.error || '再送できませんでした');
        if (['RESEND_LIMIT', 'TOO_MANY_ATTEMPTS', 'VERIFICATION_ALREADY_USED', 'VERIFICATION_NOT_FOUND'].includes(data.code)) resetVisitorVerification();
        return;
      }
      setVisitorVerification({ ...visitorVerification, expiresAt: data.expiresAt });
      alert('確認コードを再送しました。');
    } finally {
      setVisitorSubmitting(false);
    }
  };

  // --- navigation -------------------------------------------------------------
  const step = (direction: 1 | -1) => {
    setSelectedLessonId(null);
    if (viewMode === 'day') setCurrentDate((d) => (direction > 0 ? addDays(d, 1) : subDays(d, 1)));
    if (viewMode === 'week') setCurrentDate((d) => (direction > 0 ? addWeeks(d, 1) : subWeeks(d, 1)));
    if (viewMode === 'month') setCurrentDate((d) => (direction > 0 ? addMonths(d, 1) : subMonths(d, 1)));
  };
  const selectDay = (date: Date, mode?: ViewMode) => { setCurrentDate(date); setSelectedLessonId(null); if (mode) setViewMode(mode); };

  const dayLessons = lessons.filter((lesson) => isSameDay(parseISO(lesson.start_time), currentDate));
  // Details are intentionally opt-in: the calendar and lesson list remain the
  // primary view until a row is selected.
  const selectedLesson = lessons.find((lesson) => lesson.id === selectedLessonId) ?? null;
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(currentDate, { weekStartsOn: 1 }), index));

  const dateLabel = viewMode === 'month'
    ? format(currentDate, 'yyyy年M月', { locale: ja })
    : viewMode === 'week'
      ? `${format(weekDays[0], 'yyyy年M月d日', { locale: ja })} — ${format(weekDays[6], isSameMonth(weekDays[0], weekDays[6]) ? 'd日' : 'M月d日', { locale: ja })}`
      : format(currentDate, 'yyyy年M月d日(E)', { locale: ja });

  // --- lesson state helpers -----------------------------------------------------
  const lessonInfo = (lesson: Lesson) => {
    const status = availability(lesson);
    const userReservation = user ? lesson.reservations.find((reservation) => reservation.user_id === user.id) : undefined;
    const reservable = serverNow <= deadlineMs(lesson.booking_deadline, lesson.start_time);
    const cancellable = serverNow <= deadlineMs(lesson.cancel_deadline, lesson.start_time);
    return { status, userReservation, reservable, cancellable };
  };

  const statusPill = (lesson: Lesson) => {
    const { status, userReservation, reservable } = lessonInfo(lesson);
    if (userReservation) return <span className="status status-success">予約済み</span>;
    if (lesson.type === 'normal' && !reservable) return <span className="status status-neutral">受付終了</span>;
    return <span className={`status status-${status.tone}`}>{status.label}</span>;
  };

  /** Primary action lives only in the detail drawer/sheet. */
  const actionFor = (lesson: Lesson) => {
    const { status, userReservation, reservable, cancellable } = lessonInfo(lesson);
    const size = 'button-large button-block';
    if (userReservation && lesson.type === 'personal') {
      return <p className="cta-note">パーソナルのキャンセル・変更は、前々日までにスタジオへご連絡ください。</p>;
    }
    if (userReservation) {
      return (
        <button type="button" className={`button button-danger ${size}`} disabled={!cancellable}
          title={!cancellable ? 'キャンセル受付時間を過ぎています。スタジオへご連絡ください。' : undefined}
          onClick={(event) => { event.stopPropagation(); handleCancel(userReservation.id, lesson.title); }}>
          {cancellable ? '予約をキャンセル' : 'キャンセル不可'}
        </button>
      );
    }
    if (lesson.type === 'personal') {
      return <button type="button" className={`button ${size}`} onClick={(event) => { event.stopPropagation(); openPersonalRequest(lesson); }}>お問い合わせ</button>;
    }
    if (lesson.type === 'training') {
      return <p className="cta-note">養成講座はWeb予約の対象外です。お問い合わせください。</p>;
    }
    const disabled = reservingId === lesson.id || status.isFull || !reservable;
    return (
      <button type="button" className={`button button-primary ${size}`} disabled={disabled}
        onClick={(event) => { event.stopPropagation(); handleReserveClick(lesson); }}>
        {reservingId === lesson.id ? '予約中…' : !reservable ? '受付終了' : status.isFull ? '満員です' : 'このレッスンを予約する'}
      </button>
    );
  };

  const renderLessonRow = (lesson: Lesson) => (
    <div key={lesson.id} role="button" tabIndex={0}
      className={`lesson-row${selectedLesson?.id === lesson.id ? ' is-selected' : ''}`}
      aria-pressed={selectedLesson?.id === lesson.id}
      onClick={() => setSelectedLessonId(lesson.id)}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedLessonId(lesson.id); } }}>
      <div className="lesson-time">{lesson.type === 'personal' ? '終日' : hhmm(lesson.start_time)}<span>{lesson.type === 'personal' ? '日程調整' : `${hhmm(lesson.end_time)}まで`}</span></div>
      <div style={{ minWidth: 0 }}>
        <h3 className="lesson-name">{lesson.title}</h3>
        <div className="lesson-meta">
          <span>講師 {lesson.instructor_name || '未定'}</span>
          {lesson.type === 'normal' && lesson.difficulty_level && <span>{lesson.difficulty_level}</span>}
          {statusPill(lesson)}
        </div>
      </div>
      <div className="lesson-open" aria-hidden="true"><Icon name="arrow-right" size={16} /></div>
    </div>
  );

  const renderWeek = () => (
    <div className="booking-week-grid">
      {weekDays.map((day) => {
        const items = lessons.filter((lesson) => isSameDay(parseISO(lesson.start_time), day));
        const dayOfWeek = day.getDay();
        const weekendClass = dayOfWeek === 0 ? ' is-sunday' : dayOfWeek === 6 ? ' is-saturday' : '';

        return (
          <section className={`booking-week-day${weekendClass}`} key={day.toISOString()} aria-labelledby={`week-day-${format(day, 'yyyyMMdd')}`}>
            <button
              type="button"
              className={`booking-week-date${isSameDay(day, new Date()) ? ' is-today' : ''}`}
              onClick={() => selectDay(day, 'day')}
              id={`week-day-${format(day, 'yyyyMMdd')}`}
              aria-label={`${format(day, 'yyyy年M月d日(E)', { locale: ja })}の日表示を開く`}
            >
              {format(day, 'yyyy年M月d日(E)', { locale: ja })}
            </button>
            <div className="booking-week-lessons">
              {items.length ? items.map((lesson) => {
                const { status, userReservation, reservable } = lessonInfo(lesson);
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    className={`booking-week-lesson${selectedLesson?.id === lesson.id ? ' is-selected' : ''}`}
                    aria-pressed={selectedLesson?.id === lesson.id}
                    onClick={() => setSelectedLessonId(lesson.id)}
                  >
                    <span className={`booking-week-marker status-${userReservation ? 'success' : status.tone}`} aria-hidden="true" />
                    <span className="booking-week-lesson-copy">
                      <strong>{lesson.type === 'personal' ? '終日' : hhmm(lesson.start_time)} {lesson.title}</strong>
                      <small>
                        {userReservation ? '予約済み' : lesson.type === 'normal' && !reservable ? '受付終了' : status.label}
                      </small>
                    </span>
                    <Icon name="arrow-right" size={14} />
                  </button>
                );
              }) : (
                <div className="booking-week-closed">CLOSE</div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );

  const renderMonth = () => {
    const monthStart = startOfMonth(currentDate);
    const cells = [];
    for (let day = range.start; day <= range.end; day = addDays(day, 1)) {
      const date = day;
      const items = lessons.filter((lesson) => isSameDay(parseISO(lesson.start_time), date));
      const reservedCount = items.filter((lesson) => lessonInfo(lesson).userReservation).length;
      const openCount = items.filter((lesson) => {
        const { status, reservable } = lessonInfo(lesson);
        return lesson.type === 'personal' || (lesson.type === 'normal' && reservable && !status.isFull);
      }).length;
      cells.push(
        <button key={date.toISOString()} type="button"
          className={`month-cell${!isSameMonth(date, monthStart) ? ' is-outside' : ''}${isSameDay(date, new Date()) ? ' is-today' : ''}${items.length ? '' : ' is-empty'}`}
          onClick={() => selectDay(date, 'week')}
          aria-label={`${format(date, 'M月d日(E)', { locale: ja })} ${items.length ? `${items.length}件のレッスン${reservedCount ? '、予約あり' : ''}` : 'レッスンなし'}`}>
          <span className="date">{format(date, 'd')}</span>
          {items.slice(0, 4).map((lesson) => {
            const { status, userReservation, reservable } = lessonInfo(lesson);
            return (
              <span key={lesson.id} className={`month-item${userReservation ? ' is-reserved' : ''}${status.isFull ? ' is-full' : ''}${lesson.type === 'normal' && !reservable ? ' is-closed' : ''}`}>
                {userReservation ? '✓ ' : ''}{lesson.type === 'personal' ? '調整 ' : `${hhmm(lesson.start_time)} `}{lesson.title}
              </span>
            );
          })}
          {items.length > 4 && <span className="month-item">他{items.length - 4}件</span>}
          {items.length > 0 && (
            <span className="month-summary" aria-hidden="true">
              <span className={`count${openCount ? '' : ' is-closed'}`}>{items.length}件</span>
              {reservedCount > 0 && <span className="reserved">予約</span>}
            </span>
          )}
        </button>,
      );
    }
    return (
      <div className="month-grid">
        {['月', '火', '水', '木', '金', '土', '日'].map((label) => <div key={label} className="dow-head">{label}</div>)}
        {cells}
      </div>
    );
  };

  if (loading) return <div className="loading-state">読み込み中…</div>;

  const selectedInfo = selectedLesson ? lessonInfo(selectedLesson) : null;
  const capacity = selectedLesson ? selectedLesson.capacity || 5 : 0;
  const booked = selectedLesson ? selectedLesson.reservation_count ?? selectedLesson.reservations.length : 0;

  return (
    <main className="app-main booking-page">
      <PublicPageHeader icon="calendar" title="レッスン予約" description="日付を選んで、参加したいクラスを予約できます。" actions={user ? <Link className="button" href="/mypage">マイページ</Link> : <Link className="button" href="/login">ログイン</Link>} />

      <p className="notice">
        <Icon name="info" size={16} />
        <span>通常クラスの予約・キャンセルは<strong>開始1時間前まで</strong>。パーソナルのご案内は対象レッスンの詳細で確認できます。</span>
      </p>

      <div className="toolbar">
        <div className="date-nav">
          <button type="button" className="icon-button" aria-label="前へ" onClick={() => step(-1)}><Icon name="arrow" /></button>
          <div className="date-label" aria-live="polite">{dateLabel}</div>
          <button type="button" className="icon-button" aria-label="次へ" onClick={() => step(1)}><Icon name="arrow-right" /></button>
          <button type="button" className="button button-small" onClick={() => selectDay(new Date())}>今日</button>
        </div>
        <div className="segmented" role="group" aria-label="表示期間">
          {(['day', 'week', 'month'] as ViewMode[]).map((mode) => (
            <button key={mode} type="button" className="segment" aria-pressed={viewMode === mode} onClick={() => { setViewMode(mode); setSelectedLessonId(null); }}>{VIEW_LABELS[mode]}</button>
          ))}
        </div>
      </div>

      <div className="booking-layout">
        <section className="panel" aria-labelledby="lesson-list-title">
          {viewMode === 'month' ? renderMonth() : viewMode === 'week' ? renderWeek() : (
            <>
              <div className="panel-header">
                <div><h2 id="lesson-list-title">{format(currentDate, 'M月d日(E)', { locale: ja })}のレッスン</h2><p>{lessonsLoading ? '読み込み中…' : `${dayLessons.length}件`}</p></div>
                {isSameDay(currentDate, new Date()) && <span className="status status-brand">今日</span>}
              </div>
              {dayLessons.length ? <div>{dayLessons.map(renderLessonRow)}</div>
                : <div className="empty-state"><strong>この日のレッスンはありません</strong>前後の日付をご確認ください。</div>}
            </>
          )}
        </section>

      </div>

      {selectedLesson && selectedInfo && (
        <div className="detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedLessonId(null); }}>
          <aside ref={detailRef} className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="lesson-detail-title" tabIndex={-1}>
            <div className="detail-drawer-header">
              <span>レッスン詳細</span>
              <button type="button" className="icon-button" aria-label="詳細を閉じる" onClick={() => setSelectedLessonId(null)}><Icon name="close" size={16} /></button>
            </div>
            <div className="detail-body">
              <div>{statusPill(selectedLesson)}</div>
              <div>
                <h2 id="lesson-detail-title">{selectedLesson.title}</h2>
                {selectedLesson.description && <p className="muted" style={{ marginTop: 6, fontSize: 13, whiteSpace: 'pre-wrap' }}>{selectedLesson.description}</p>}
              </div>
              <div className="detail-facts">
                <div className="fact"><span>日時</span><strong>{format(parseISO(selectedLesson.start_time), 'M月d日(E)', { locale: ja })} {selectedLesson.type === 'personal' ? '日程調整' : `${hhmm(selectedLesson.start_time)}–${hhmm(selectedLesson.end_time)}`}</strong></div>
                <div className="fact"><span>講師</span><strong>{selectedLesson.instructor_name || '未定'}</strong></div>
                {selectedLesson.type === 'normal' && selectedLesson.difficulty_level && <div className="fact"><span>レベル</span><strong>{selectedLesson.difficulty_level}</strong></div>}
                {selectedLesson.type !== 'personal' && <div className="fact"><span>所要時間</span><strong>{Math.max(0, Math.round((parseISO(selectedLesson.end_time).getTime() - parseISO(selectedLesson.start_time).getTime()) / 60000))}分</strong></div>}
                {selectedLesson.type === 'normal' && (
                  <div className="fact" style={{ display: 'grid', gap: 6 }}>
                    <div className="row"><span className="muted spacer">予約状況</span><strong className="num">{booked} / {capacity}名</strong></div>
                    <div className={`capacity-bar${selectedInfo.status.isFull ? ' is-full' : selectedInfo.status.tone === 'warning' ? ' is-low' : ''}`}><span style={{ width: `${Math.min(100, (booked / capacity) * 100)}%` }} /></div>
                  </div>
                )}
                {selectedLesson.type === 'normal' && <div className="fact"><span>予約・キャンセル締切</span><strong>{format(new Date(deadlineMs(selectedLesson.cancel_deadline, selectedLesson.start_time)), 'M/d HH:mm')}</strong></div>}
              </div>
              {actionFor(selectedLesson)}
              {!user && selectedLesson.type === 'normal' && selectedInfo.reservable && !selectedInfo.status.isFull && <p className="cta-note">会員の方は<Link className="link-button" href="/login">ログイン</Link>すると予約履歴を確認できます。</p>}
            </div>
          </aside>
        </div>
      )}

      {schedules.length > 0 && (
        <details className="panel schedule-disclosure" style={{ marginTop: 16 }}>
          <summary id="schedule-title">月間スケジュールを見る <Icon name="arrow-right" size={16} /></summary>
          <div className="panel-body"><p className="muted schedule-help">印刷・保存用のスケジュール画像です。タップすると拡大できます。</p><ScheduleSection schedules={schedules} isCompact /></div>
        </details>
      )}

      {showLoginModal && targetLesson && (
        <Modal
          title={visitorVerification ? '確認コードの入力' : visitorMode ? (targetLesson.type === 'personal' ? 'ビジターでリクエスト' : 'ビジターで予約') : '予約方法の選択'}
          description={`${targetLesson.title} ・ ${format(parseISO(targetLesson.start_time), 'M月d日(E)', { locale: ja })}${targetLesson.type === 'personal' ? '' : ` ${hhmm(targetLesson.start_time)}`}`}
          onClose={() => setShowLoginModal(false)}
        >
          {!visitorMode ? (
            <div className="form-grid">
              <Link className="button button-dark button-large button-block" href="/login">ログインして予約する</Link>
              <div className="auth-divider">または</div>
              <button type="button" className="button button-large button-block" onClick={() => setVisitorMode(true)}>会員登録せずにビジターで予約</button>
              <small className="muted">ビジター予約ではメールアドレスの確認（6桁のコード）を行います。</small>
            </div>
          ) : visitorVerification ? (
            <form className="form-grid" onSubmit={handleVisitorConfirm}>
              <p className="muted" style={{ fontSize: 13 }}>
                <strong style={{ color: 'var(--ui-text)' }}>{visitorForm.email}</strong> 宛に確認メールを送信しました。メールに記載の6桁のコードを入力すると予約が確定します（有効期限 {format(parseISO(visitorVerification.expiresAt), 'HH:mm')}）。
                <br /><small>会員登録済みのアドレスには、コードの代わりにログインのご案内をお送りしています。</small>
              </p>
              <label className="field"><span>確認コード（6桁）</span>
                <input className="input input-code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="123456"
                  value={visitorCode} onChange={(e) => setVisitorCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              </label>
              <div className="row">
                <button type="button" className="button" onClick={handleVisitorResend} disabled={visitorSubmitting}>コードを再送</button>
                <button type="submit" className="button button-primary spacer" disabled={visitorSubmitting || visitorCode.length !== 6}>{visitorSubmitting ? '処理中…' : '予約を確定'}</button>
              </div>
              <button type="button" className="link-button" style={{ justifySelf: 'center', fontSize: 12 }} onClick={resetVisitorVerification}>入力内容を修正する</button>
            </form>
          ) : (
            <form className="form-grid" onSubmit={handleVisitorReserve}>
              <label className="field"><span>お名前（必須）</span><input className="input" required placeholder="山田 花子" value={visitorForm.fullName} onChange={(e) => setVisitorForm({ ...visitorForm, fullName: e.target.value })} /></label>
              <label className="field"><span>メールアドレス（必須）</span><input className="input" type="email" required placeholder="example@email.com" value={visitorForm.email} onChange={(e) => setVisitorForm({ ...visitorForm, email: e.target.value })} /></label>
              <label className="field"><span>電話番号（任意）</span><input className="input" type="tel" placeholder="090-1234-5678" value={visitorForm.phone} onChange={(e) => setVisitorForm({ ...visitorForm, phone: e.target.value })} /></label>
              {targetLesson.type === 'personal' && (
                <>
                  <p className="notice notice-warning" style={{ margin: 0 }}><span>リクエスト日: {format(parseISO(targetLesson.start_time), 'M月d日(E)', { locale: ja })}。空き状況を確認してご連絡します（この時点では予約は完了していません）。</span></p>
                  <div className="form-grid-2">
                    <label className="field"><span>第一希望時間（必須）</span><input className="input" required placeholder="例: 10:00〜" value={personalInput.time1} onChange={(e) => setPersonalInput({ ...personalInput, time1: e.target.value })} /></label>
                    <label className="field"><span>第二希望時間</span><input className="input" placeholder="例: 14:00〜" value={personalInput.time2} onChange={(e) => setPersonalInput({ ...personalInput, time2: e.target.value })} /></label>
                  </div>
                  <label className="field"><span>備考</span><textarea className="textarea" rows={3} value={personalInput.remarks} onChange={(e) => setPersonalInput({ ...personalInput, remarks: e.target.value })} /></label>
                </>
              )}
              <div className="row">
                <button type="button" className="button" onClick={() => setVisitorMode(false)}>戻る</button>
                <button type="submit" className="button button-primary spacer" disabled={reservingId === targetLesson.id}>{reservingId === targetLesson.id ? '送信中…' : targetLesson.type === 'personal' ? 'リクエストを送信' : '予約する'}</button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {contactModalOpen && targetLesson && (
        <Modal
          title="パーソナルの予約リクエスト"
          description={`${targetLesson.title} ・ ${format(parseISO(targetLesson.start_time), 'M月d日(E)', { locale: ja })}`}
          onClose={() => setContactModalOpen(false)}
          footer={<>
            <button type="button" className="button" onClick={() => setContactModalOpen(false)}>キャンセル</button>
            <button type="submit" form="personal-request-form" className="button button-primary" disabled={sendingContact}>{sendingContact ? '送信中…' : 'リクエストを送信'}</button>
          </>}
        >
          <form id="personal-request-form" className="form-grid" onSubmit={handleContactSubmit}>
            <p className="notice notice-warning" style={{ margin: 0 }}><span>空き状況を確認してご連絡します。この時点では予約は完了していません。</span></p>
            <div className="form-grid-2">
              <label className="field"><span>第一希望時間（必須）</span><input className="input" required placeholder="例: 10:00〜" value={personalInput.time1} onChange={(e) => setPersonalInput({ ...personalInput, time1: e.target.value })} /></label>
              <label className="field"><span>第二希望時間</span><input className="input" placeholder="例: 14:00〜" value={personalInput.time2} onChange={(e) => setPersonalInput({ ...personalInput, time2: e.target.value })} /></label>
            </div>
            <label className="field"><span>備考</span><textarea className="textarea" rows={3} placeholder="ご要望があればご記入ください" value={personalInput.remarks} onChange={(e) => setPersonalInput({ ...personalInput, remarks: e.target.value })} /></label>
          </form>
        </Modal>
      )}
    </main>
  );
}
