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
import ScheduleSection from '../components/ScheduleSection';
import type { News } from '../components/NewsSection';
import { Icon } from '@/app/components/ui/Icons';
import { PublicPageHeader } from '@/app/components/ui/PublicPageHeader';
import { Modal } from '@/app/components/ui/Modal';
import { blockedByMaintenance } from '@/lib/client/maintenance';
import { bookingWindow, isWithinBookingWindow } from '@/lib/shared/booking-window';

// microCMS monthly schedule images (client side, through our API route)
async function getSchedules() {
  try {
    const res = await fetch('/api/schedules', { cache: 'no-store' });
    if (!res.ok) throw new Error('Failed to fetch schedules');
    const data = await res.json();
    return (data.contents as News[]).filter((item) => item.thumbnail?.url);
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
const PERSONAL_HINT = 'ご希望のお時間をご相談ください。';
const RESERVATION_EMAIL_NOTICE = '予約完了メールが届きます。\n届かない場合は迷惑メールフォルダに振り分けられている可能性がありますので、そちらをご確認ください。';
const lessonName = (lesson: Lesson) => (lesson.type === 'personal' ? `${lesson.title}予約リクエスト` : lesson.title);

function availability(lesson: Lesson): Availability {
  if (lesson.type === 'personal') return { label: 'リクエスト受付', tone: 'info', isFull: false, remaining: 0 };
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
  const calendarToolbarRef = useRef<HTMLDivElement>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());
  // Difference between the DB clock and this browser's clock (DB decides deadlines).
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const serverNow = now.getTime() + clockOffsetMs;

  // visitor / personal-request modals
  const [visitorMode, setVisitorMode] = useState(false);
  const [visitorForm, setVisitorForm] = useState({ fullName: '', email: '', phone: '' });
  // Phase 1.5: visitor email verification (step 2 of the visitor booking)
  const [visitorVerification, setVisitorVerification] = useState<{ id: string; expiresAt: string } | null>(null);
  const [visitorCode, setVisitorCode] = useState('');
  const [visitorSubmitting, setVisitorSubmitting] = useState(false);
  const [personalInput, setPersonalInput] = useState({ time1: '', time2: '', remarks: '' });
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

  // --- actions (unchanged business logic) ----------------------------------
  const resetVisitorState = () => {
    setVisitorMode(false);
    setVisitorForm({ fullName: '', email: '', phone: '' });
    setVisitorVerification(null);
    setVisitorCode('');
    setPersonalInput({ time1: '', time2: '', remarks: '' });
  };

  /** Clicking a lesson opens one modal: lesson details plus the next booking step. */
  const openLesson = (lesson: Lesson) => {
    resetVisitorState();
    setContactForm({ subject: lesson.type === 'personal' ? `パーソナル予約希望: ${lesson.title}` : '', body: '' });
    setSelectedLessonId(lesson.id);
  };
  const closeLesson = () => { setSelectedLessonId(null); resetVisitorState(); };

  const handleMemberReserve = async (lesson: Lesson) => {
    if (blockedByMaintenance()) return;
    if (!user) return;
    if (serverNow > deadlineMs(lesson.booking_deadline, lesson.start_time)) {
      alert('予約受付時間を過ぎています（開始1時間前まで）');
      return;
    }
    const lessonId = lesson.id;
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
        alert(mailResponse.ok ? `予約が完了しました。\n\n${RESERVATION_EMAIL_NOTICE}` : '予約は完了しましたが、確認メールを受け付けられませんでした。');
      } catch {
        alert('予約は完了しましたが、メール送信時にエラーが発生しました。');
      }
      closeLesson();
    }
    fetchLessons(true);
    setReservingId(null);
  };

  const handleCancel = async (reservationId: string, lessonTitle: string) => {
    if (blockedByMaintenance()) return;
    if (!confirm(`「${lessonTitle}」の予約をキャンセルしますか？`)) return;
    const response = await fetch('/api/member-cancel', {
      method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ reservationId }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      alert(`キャンセルに失敗しました: ${result.error || '処理に失敗しました。'}`);
    } else {
      alert(result.mailSent === false
        ? '予約をキャンセルしました。\nキャンセル完了メールを送信できなかったため、必要に応じてスタジオへお問い合わせください。'
        : '予約をキャンセルしました。\nキャンセル完了メールを送信しました。');
      closeLesson();
    }
    fetchLessons(true);
  };

  const handleContactSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance()) return;
    if (selectedLesson?.type === 'personal') {
      if (!personalInput.time1) { alert('第一希望時間は必須です'); return; }
    } else if (!contactForm.subject || !contactForm.body) return;

    setSendingContact(true);
    try {
      const userName = 'ゲスト';
      const userEmail = user?.email;
      const finalBody = selectedLesson?.type === 'personal'
        ? `\n■希望日時\n・第一希望: ${personalInput.time1}\n・第二希望: ${personalInput.time2 || 'なし'}\n\n■備考\n${personalInput.remarks || 'なし'}\n`
        : contactForm.body;
      const res = await fetch('/api/send-email', {
        method: 'POST',
        headers: user ? await authHeaders(true) : { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'contact', userEmail, userName, contactSubject: contactForm.subject, contactBody: finalBody, personalRequest: selectedLesson?.type === 'personal',
          ...(selectedLesson?.type === 'personal' ? { lessonId: selectedLesson.id, personalInput } : {}) }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || '送信失敗');
      alert('リクエストを送信しました。\n担当者からの連絡をお待ちください。');
      setContactForm({ subject: '', body: '' });
      closeLesson();
    } catch {
      alert('送信に失敗しました。対象日時が予約可能期間内かご確認ください。');
    }
    setSendingContact(false);
  };

  const handleVisitorReserve = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance()) return;
    if (!selectedLesson || !visitorForm.fullName || !visitorForm.email) return;
    if (selectedLesson.type === 'personal' && !personalInput.time1) { alert('第一希望時間は必須です'); return; }
    if (!confirm(`「${selectedLesson.title}」${selectedLesson.type === 'personal' ? 'のリクエストを送信' : 'を予約'}しますか？`)) return;

    setReservingId(selectedLesson.id);
    try {
      if (selectedLesson.type === 'personal') {
        const res = await fetch('/api/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'contact',
            userEmail: visitorForm.email,
            userName: visitorForm.fullName,
            personalRequest: true,
            lessonId: selectedLesson.id,
            personalInput,
            contactSubject: `【ビジター予約リクエスト】${selectedLesson.title}`,
            contactBody: `\n■予約希望クラス\n${selectedLesson.title}\n\n■ビジター情報\nお名前: ${visitorForm.fullName}\nEmail: ${visitorForm.email}\n電話: ${visitorForm.phone}\n\n■希望日時\n・第一希望: ${personalInput.time1}\n・第二希望: ${personalInput.time2 || 'なし'}\n\n■備考\n${personalInput.remarks || 'なし'}\n`,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '送信失敗');
        alert('リクエストを送信しました。\n担当者からの連絡をお待ちください。');
      } else {
        const res = await fetch('/api/visitor-reserve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: visitorForm.fullName, email: visitorForm.email, phone: visitorForm.phone, lessonId: selectedLesson.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.action === 'login' && confirm(`${data.error}\nログイン画面へ移動しますか？`)) router.push('/login');
          else if (data.action !== 'login') alert(`エラー: ${data.error || '予約できませんでした'}`);
          setReservingId(null);
          return;
        }
        alert(`予約が完了しました。\n\n${RESERVATION_EMAIL_NOTICE}`);
      }
      closeLesson();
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
      alert(data.mailSent === false
        ? '予約は完了しましたが、メール送信に失敗しました。キャンセルはスタジオへご連絡ください。\n\n当日は受付にて簡単な会員登録をお願いいたします。'
        : `予約が完了しました。\n\n${RESERVATION_EMAIL_NOTICE}\nキャンセルはメール内のリンクから行えます。\n\n当日は受付にて簡単な会員登録をお願いいたします。`);
      closeLesson();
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
  const bookingEndExclusive = bookingWindow(new Date(serverNow)).endExclusive;
  const maxBookingDate = new Date(bookingEndExclusive.getTime() - 1);
  const nextPeriodStart = viewMode === 'day'
    ? addDays(currentDate, 1)
    : viewMode === 'week'
      ? startOfWeek(addWeeks(currentDate, 1), { weekStartsOn: 1 })
      : startOfMonth(addMonths(currentDate, 1));
  const nextDisabled = nextPeriodStart.getTime() > maxBookingDate.getTime();
  const step = (direction: 1 | -1) => {
    if (direction > 0 && nextDisabled) return;
    setSelectedLessonId(null);
    if (viewMode === 'day') setCurrentDate((d) => (direction > 0 ? addDays(d, 1) : subDays(d, 1)));
    if (viewMode === 'week') setCurrentDate((d) => (direction > 0 ? addWeeks(d, 1) : subWeeks(d, 1)));
    if (viewMode === 'month') setCurrentDate((d) => (direction > 0 ? addMonths(d, 1) : subMonths(d, 1)));
  };
  const selectDay = (date: Date, mode?: ViewMode) => {
    if (date.getTime() > maxBookingDate.getTime()) return;
    setCurrentDate(date); setSelectedLessonId(null); if (mode) setViewMode(mode);
  };

  const dayLessons = lessons.filter((lesson) => isSameDay(parseISO(lesson.start_time), currentDate));
  // Details are intentionally opt-in: the calendar and lesson list remain the
  // primary view until a row is selected.
  const selectedLesson = lessons.find((lesson) => lesson.id === selectedLessonId) ?? null;
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(currentDate, { weekStartsOn: 1 }), index))
    .filter((date) => date.getTime() <= maxBookingDate.getTime());

  const dateLabel = viewMode === 'month'
    ? format(currentDate, 'yyyy年M月', { locale: ja })
    : viewMode === 'week'
      ? `${format(weekDays[0], 'yyyy年M月d日', { locale: ja })} — ${format(weekDays[weekDays.length - 1], isSameMonth(weekDays[0], weekDays[weekDays.length - 1]) ? 'd日' : 'M月d日', { locale: ja })}`
      : format(currentDate, 'yyyy年M月d日(E)', { locale: ja });

  // --- lesson state helpers -----------------------------------------------------
  const lessonInfo = (lesson: Lesson) => {
    const status = availability(lesson);
    const userReservation = user ? lesson.reservations.find((reservation) => reservation.user_id === user.id) : undefined;
    const reservable = isWithinBookingWindow(lesson.start_time, new Date(serverNow))
      && (lesson.type === 'personal' || serverNow <= deadlineMs(lesson.booking_deadline, lesson.start_time));
    const cancellable = serverNow <= deadlineMs(lesson.cancel_deadline, lesson.start_time);
    return { status, userReservation, reservable, cancellable };
  };

  const statusPill = (lesson: Lesson) => {
    const { status, userReservation, reservable } = lessonInfo(lesson);
    if (userReservation) return <span className="status status-success">予約済み</span>;
    if (!reservable) return <span className="status status-neutral">受付終了</span>;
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
          {cancellable ? '予約をキャンセル' : 'キャンセル受付終了'}
        </button>
      );
    }
    if (lesson.type === 'training') {
      return <p className="cta-note">養成講座はWeb予約の対象外です。お問い合わせください。</p>;
    }
    if (!reservable || (lesson.type === 'normal' && status.isFull)) {
      return <button type="button" className={`button button-primary ${size}`} disabled>{!reservable ? '受付終了' : '満員です'}</button>;
    }
    if (!user) {
      return (
        <div className="form-grid">
          <Link className="button button-dark button-large button-block" href="/login">ログインして予約する</Link>
          <div className="auth-divider">または</div>
          <button type="button" className="button button-large button-block" onClick={() => setVisitorMode(true)}>会員登録せずにビジターで予約</button>
          <small className="muted">ビジター予約ではメールアドレスの確認（6桁のコード）を行います。</small>
        </div>
      );
    }
    if (lesson.type === 'personal') {
      return (
        <form className="form-grid" onSubmit={handleContactSubmit}>
          <p className="notice notice-warning" style={{ margin: 0 }}><span>空き状況を確認してご連絡します。この時点では予約は完了していません。</span></p>
          {personalFields}
          <button type="submit" className={`button button-primary ${size}`} disabled={sendingContact}>{sendingContact ? '送信中…' : 'リクエストを送信'}</button>
        </form>
      );
    }
    return (
      <button type="button" className={`button button-primary ${size}`} disabled={reservingId === lesson.id}
        onClick={() => handleMemberReserve(lesson)}>
        {reservingId === lesson.id ? '予約中…' : 'このレッスンを予約する'}
      </button>
    );
  };

  const personalFields = (
    <>
      <div className="form-grid-2">
        <label className="field"><span>第一希望時間（必須）</span><input className="input" required placeholder="例: 10:00〜" value={personalInput.time1} onChange={(e) => setPersonalInput({ ...personalInput, time1: e.target.value })} /></label>
        <label className="field"><span>第二希望時間</span><input className="input" placeholder="例: 14:00〜" value={personalInput.time2} onChange={(e) => setPersonalInput({ ...personalInput, time2: e.target.value })} /></label>
      </div>
      <label className="field"><span>備考</span><textarea className="textarea" rows={3} placeholder="ご要望があればご記入ください" value={personalInput.remarks} onChange={(e) => setPersonalInput({ ...personalInput, remarks: e.target.value })} /></label>
    </>
  );

  const renderLessonRow = (lesson: Lesson) => {
    const info = lessonInfo(lesson);
    const reserved = Boolean(info.userReservation);
    const closed = !info.reservable;
    return <div key={lesson.id} role="button" tabIndex={0}
      className={`lesson-row${reserved ? ' is-reserved' : ''}${closed ? ' is-closed' : ''}${selectedLesson?.id === lesson.id ? ' is-selected' : ''}`}
      aria-pressed={selectedLesson?.id === lesson.id}
      aria-disabled={closed}
      onClick={() => { if (!closed) openLesson(lesson); }}
      onKeyDown={(event) => { if (!closed && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openLesson(lesson); } }}>
      <div className="lesson-time">{lesson.type === 'personal' ? 'ご相談' : hhmm(lesson.start_time)}<span>{lesson.type === 'personal' ? '時間調整' : `${hhmm(lesson.end_time)}まで`}</span></div>
      <div style={{ minWidth: 0 }}>
        <h3 className="lesson-name">{lessonName(lesson)}</h3>
        <div className="lesson-meta">
          {lesson.type === 'personal' && !reserved ? <span>{PERSONAL_HINT}</span> : <span>講師 {lesson.instructor_name || '未定'}</span>}
          {lesson.type === 'normal' && lesson.difficulty_level && <span>{lesson.difficulty_level}</span>}
          {statusPill(lesson)}
        </div>
      </div>
      <div className="lesson-open" aria-hidden="true"><Icon name="arrow-right" size={16} /></div>
    </div>;
  };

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
                const closed = !reservable;
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    className={`booking-week-lesson${userReservation ? ' is-reserved' : ''}${closed ? ' is-closed' : ''}${selectedLesson?.id === lesson.id ? ' is-selected' : ''}`}
                    disabled={closed}
                    aria-pressed={selectedLesson?.id === lesson.id}
                    onClick={() => openLesson(lesson)}
                  >
                    <span className={`booking-week-marker status-${closed ? 'neutral' : userReservation ? 'success' : status.tone}`} aria-hidden="true" />
                    <span className="booking-week-lesson-copy">
                      <strong>{lesson.type === 'personal' ? lessonName(lesson) : `${hhmm(lesson.start_time)} ${lesson.title}`}</strong>
                      <small>
                        {closed ? (userReservation ? '予約済み・受付終了' : '受付終了') : userReservation ? '予約済み' : lesson.type === 'personal' ? PERSONAL_HINT : status.label}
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
      if (date.getTime() > maxBookingDate.getTime()) {
        cells.push(<div key={date.toISOString()} className="month-cell is-unavailable" aria-hidden="true" />);
        continue;
      }
      const items = lessons.filter((lesson) => isSameDay(parseISO(lesson.start_time), date));
      const reservedCount = items.filter((lesson) => lessonInfo(lesson).userReservation).length;
      const openCount = items.filter((lesson) => {
        const { status, reservable } = lessonInfo(lesson);
        return reservable && (lesson.type === 'personal' || (lesson.type === 'normal' && !status.isFull));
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
              <span key={lesson.id} className={`month-item${userReservation ? ' is-reserved' : ''}${status.isFull ? ' is-full' : ''}${!reservable ? ' is-closed' : ''}`}>
                {userReservation ? '✓ ' : ''}{lesson.type === 'personal' ? lessonName(lesson) : `${hhmm(lesson.start_time)} ${lesson.title}`}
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

  const renderDateNavigation = (bottom = false) => (
    <div className={`date-nav${bottom ? ' booking-week-pagination-bottom' : ''}`} role="group" aria-label={bottom ? '週の切り替え（下部）' : '日付の切り替え'}>
      <button type="button" className="icon-button" aria-label="前へ" onClick={() => {
        step(-1);
        if (bottom) calendarToolbarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }}><Icon name="arrow" /></button>
      <div className="date-label" aria-live={bottom ? 'off' : 'polite'}>{dateLabel}</div>
      <button type="button" className="icon-button" aria-label="次へ" onClick={() => {
        step(1);
        if (bottom) calendarToolbarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }} disabled={nextDisabled} title={nextDisabled ? '予約枠は45日先まで公開しています' : undefined}><Icon name="arrow-right" /></button>
      {!bottom && <button type="button" className="button button-small" onClick={() => selectDay(new Date())}>今日</button>}
    </div>
  );

  if (loading) return <div className="loading-state">読み込み中…</div>;

  const selectedInfo = selectedLesson ? lessonInfo(selectedLesson) : null;
  const capacity = selectedLesson ? selectedLesson.capacity || 5 : 0;
  const booked = selectedLesson ? selectedLesson.reservation_count ?? selectedLesson.reservations.length : 0;
  const canBook = Boolean(selectedLesson && selectedInfo && !selectedInfo.userReservation && selectedInfo.reservable && (selectedLesson.type === 'personal' || (selectedLesson.type === 'normal' && !selectedInfo.status.isFull)));

  return (
    <main className="app-main booking-page">
      <PublicPageHeader icon="calendar" title="レッスン予約" description="日付を選んで、参加したいクラスを予約できます。" actions={user ? <Link className="button" href="/mypage">マイページ</Link> : <Link className="button" href="/login">ログイン</Link>} />

      <p className="notice">
        <Icon name="info" size={16} />
        <span>通常クラスの予約・キャンセルは<strong>開始1時間前まで</strong>。パーソナルは「パーソナル予約リクエスト」からご希望のお時間をお知らせください。</span>
      </p>

      <div className="booking-calendar">
        <section className="panel booking-monthly-schedule" aria-labelledby="schedule-title">
          <div className="panel-header"><h2 id="schedule-title">月間スケジュール</h2></div>
          <div className="panel-body"><p className="muted schedule-help">印刷・保存用のスケジュール画像です。タップすると拡大できます。</p><ScheduleSection schedules={schedules} isCompact /></div>
        </section>

        <div className="toolbar" ref={calendarToolbarRef}>
          {renderDateNavigation()}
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

        {viewMode === 'week' && renderDateNavigation(true)}
      </div>

      {selectedLesson && selectedInfo && (
        <Modal
          title={visitorVerification ? '確認コードの入力' : visitorMode ? (selectedLesson.type === 'personal' ? 'ビジターでリクエスト' : 'ビジターで予約') : !user && canBook ? '予約方法の選択' : selectedLesson.type === 'personal' ? 'パーソナル予約リクエスト' : 'レッスン予約'}
          description={`${selectedLesson.title} ・ ${format(parseISO(selectedLesson.start_time), 'M月d日(E)', { locale: ja })}${selectedLesson.type === 'personal' ? '' : ` ${hhmm(selectedLesson.start_time)}`}`}
          onClose={closeLesson}
        >
          {!visitorMode ? (
            <>
              <div className="booking-modal-summary">
                <div className="row">{statusPill(selectedLesson)}</div>
                {selectedLesson.type === 'personal' && !selectedInfo.userReservation && <p className="muted" style={{ fontSize: 13 }}>{PERSONAL_HINT}</p>}
                {selectedLesson.description && <p className="muted" style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{selectedLesson.description}</p>}
                <div className="detail-facts">
                  {selectedLesson.type !== 'personal' && <div className="fact"><span>時間</span><strong>{hhmm(selectedLesson.start_time)}–{hhmm(selectedLesson.end_time)}（{Math.max(0, Math.round((parseISO(selectedLesson.end_time).getTime() - parseISO(selectedLesson.start_time).getTime()) / 60000))}分）</strong></div>}
                  <div className="fact"><span>講師</span><strong>{selectedLesson.instructor_name || '未定'}</strong></div>
                  {selectedLesson.type === 'normal' && selectedLesson.difficulty_level && <div className="fact"><span>レベル</span><strong>{selectedLesson.difficulty_level}</strong></div>}
                  {selectedLesson.type === 'normal' && (
                    <div className="fact" style={{ display: 'grid', gap: 6 }}>
                      <div className="row"><span className="muted spacer">予約状況</span><strong className="num">{booked} / {capacity}名</strong></div>
                      <div className={`capacity-bar${selectedInfo.status.isFull ? ' is-full' : selectedInfo.status.tone === 'warning' ? ' is-low' : ''}`}><span style={{ width: `${Math.min(100, (booked / capacity) * 100)}%` }} /></div>
                    </div>
                  )}
                  {selectedLesson.type === 'normal' && <div className="fact"><span>予約・キャンセル締切</span><strong>{format(new Date(deadlineMs(selectedLesson.cancel_deadline, selectedLesson.start_time)), 'M/d HH:mm')}</strong></div>}
                </div>
              </div>
              {actionFor(selectedLesson)}
            </>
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
              {selectedLesson.type === 'personal' && (
                <>
                  <p className="notice notice-warning" style={{ margin: 0 }}><span>リクエスト日: {format(parseISO(selectedLesson.start_time), 'M月d日(E)', { locale: ja })}。空き状況を確認してご連絡します（この時点では予約は完了していません）。</span></p>
                  {personalFields}
                </>
              )}
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>送信すると、<a className="link-button" href="/terms" target="_blank" rel="noopener">利用規約</a>と<a className="link-button" href="/privacy" target="_blank" rel="noopener">プライバシーポリシー</a>に同意したものとみなします。</p>
              <div className="row">
                <button type="button" className="button" onClick={() => setVisitorMode(false)}>戻る</button>
                <button type="submit" className="button button-primary spacer" disabled={reservingId === selectedLesson.id}>{reservingId === selectedLesson.id ? '送信中…' : selectedLesson.type === 'personal' ? 'リクエストを送信' : '予約する'}</button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </main>
  );
}
