'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDays, addMonths, addWeeks, endOfDay, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, parseISO,
  startOfDay, startOfMonth, startOfWeek, subDays, subMonths, subWeeks,
} from 'date-fns';
import { ja } from 'date-fns/locale';
import jsQR from 'jsqr';
import { supabase } from '@/lib/supabase';
import { reservationErrorMessage } from '@/lib/shared/reservation-errors';
import { AdminTopbar } from '@/app/components/ui/AdminNav';
import { Icon } from '@/app/components/ui/Icons';
import { Toast, useToast } from '@/app/components/ui/Toast';
import { blockedByMaintenance } from '@/lib/client/maintenance';

type Reservation = {
  id: string;
  status: string;
  user_id: string;
  profiles: { full_name: string | null; email: string | null } | null;
};
type LessonWithReservations = {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  instructor_name: string | null;
  reservations: Reservation[];
};
type ViewMode = 'day' | 'week' | 'month';
type ScanMessage = { text: string; type: 'success' | 'error' } | null;

const VIEW_LABELS: Record<ViewMode, string> = { day: '日', week: '週', month: '月' };

export default function CheckInPage() {
  const [lessons, setLessons] = useState<LessonWithReservations[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState('');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>('day');
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast, show } = useToast();

  const [isScanMode, setIsScanMode] = useState(false);
  const [scanMessage, setScanMessage] = useState<ScanMessage>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number | null>(null);
  // Refs so the camera loop always sees the latest state (no stale closures).
  const scanningRef = useRef(false);
  const lessonsRef = useRef<LessonWithReservations[]>([]);
  useEffect(() => { lessonsRef.current = lessons; }, [lessons]);

  const fetchData = useCallback(async () => {
    let start: Date, end: Date;
    if (viewMode === 'day') { start = startOfDay(currentDate); end = endOfDay(currentDate); }
    else if (viewMode === 'week') { start = startOfWeek(currentDate, { weekStartsOn: 1 }); end = endOfWeek(currentDate, { weekStartsOn: 1 }); }
    else { start = startOfWeek(startOfMonth(currentDate), { weekStartsOn: 1 }); end = endOfWeek(endOfMonth(currentDate), { weekStartsOn: 1 }); }

    const { data, error } = await supabase
      .from('lessons')
      .select('id, title, start_time, end_time, instructor_name, reservations (id, status, user_id, profiles (full_name, email))')
      .gte('start_time', start.toISOString())
      .lte('start_time', end.toISOString())
      .or('type.is.null,type.neq.cancelled')
      .order('start_time', { ascending: true });
    if (error) {
      show('予約の取得に失敗しました', true);
    } else {
      // Phase 1: cancelled reservations stay in the DB but are not listed.
      // supabase-js types the to-one embed as an array; PostgREST returns an object.
      setLessons((data as unknown as LessonWithReservations[]).map((lesson) => ({
        ...lesson,
        reservations: (lesson.reservations || []).filter((reservation) => reservation.status !== 'cancelled'),
      })));
    }
    setLoadedKey(`${viewMode}:${currentDate.toDateString()}`);
    setInitialLoading(false);
  }, [currentDate, viewMode, show]);
  // "Refreshing" = the data on screen is for another date / view than requested.
  const refreshing = loadedKey !== `${viewMode}:${currentDate.toDateString()}`;

  useEffect(() => {
    // Load in a callback (not synchronously in the effect body).
    const handle = setTimeout(() => { fetchData(); }, 0);
    return () => clearTimeout(handle);
  }, [fetchData]);

  const handleCheckIn = useCallback(async (reservationId: string, currentStatus: string, userName?: string | null) => {
    if (blockedByMaintenance((m) => show(m, true))) return false;
    const attended = currentStatus !== 'attended';
    setBusyId(reservationId);
    // Phase 1: admin-only RPC (row lock, refuses cancelled reservations, audited).
    const { error } = await supabase.rpc('admin_set_attendance', { p_reservation_id: reservationId, p_attended: attended });
    setBusyId(null);
    if (error) {
      show(`更新に失敗しました: ${reservationErrorMessage(error)}`, true);
      return false;
    }
    await fetchData();
    if (attended) {
      const text = `${userName || '会員'}様 チェックイン完了`;
      if (scanningRef.current) setScanMessage({ text, type: 'success' }); else show(text);
    } else {
      show(`${userName || '会員'}様のチェックインを取り消しました`);
    }
    return true;
  }, [fetchData, show]);

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    setIsScanMode(false);
    if (videoRef.current?.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const resumeScanAfter = (ms: number) => {
    setTimeout(() => {
      if (!scanningRef.current) return;
      setScanMessage(null);
      animationRef.current = requestAnimationFrame(tick);
    }, ms);
  };

  const handleScanSuccess = (scannedUserId: string) => {
    let target: Reservation | null = null;
    for (const lesson of lessonsRef.current) {
      if (!isSameDay(parseISO(lesson.start_time), new Date())) continue;
      const reservation = lesson.reservations.find((r) => r.user_id === scannedUserId);
      if (reservation) { target = reservation; if (reservation.status !== 'attended') break; }
    }
    if (!target) {
      setScanMessage({ text: '本日の予約が見つかりません', type: 'error' });
      resumeScanAfter(2000);
    } else if (target.status === 'attended') {
      setScanMessage({ text: `${target.profiles?.full_name || '会員'}様は受付済みです`, type: 'error' });
      resumeScanAfter(2000);
    } else {
      handleCheckIn(target.id, target.status, target.profiles?.full_name);
      resumeScanAfter(2500);
    }
  };

  function tick() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!scanningRef.current || !video || !canvas) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        canvas.height = video.videoHeight;
        canvas.width = video.videoWidth;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'dontInvert' });
        if (code) { handleScanSuccess(code.data); return; }
      }
    }
    animationRef.current = requestAnimationFrame(tick);
  }

  const startCamera = async () => {
    setScanMessage(null);
    setIsScanMode(true);
    scanningRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!videoRef.current || !scanningRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      videoRef.current.srcObject = stream;
      videoRef.current.setAttribute('playsinline', 'true');
      await videoRef.current.play();
      animationRef.current = requestAnimationFrame(tick);
    } catch {
      setScanMessage({ text: 'カメラを起動できませんでした', type: 'error' });
    }
  };

  const step = (direction: 1 | -1) => {
    if (viewMode === 'day') setCurrentDate((d) => (direction > 0 ? addDays(d, 1) : subDays(d, 1)));
    if (viewMode === 'week') setCurrentDate((d) => (direction > 0 ? addWeeks(d, 1) : subWeeks(d, 1)));
    if (viewMode === 'month') setCurrentDate((d) => (direction > 0 ? addMonths(d, 1) : subMonths(d, 1)));
  };

  const dateLabel = viewMode === 'day'
    ? format(currentDate, 'yyyy年M月d日(E)', { locale: ja })
    : viewMode === 'week'
      ? `${format(startOfWeek(currentDate, { weekStartsOn: 1 }), 'M月d日', { locale: ja })} — ${format(endOfWeek(currentDate, { weekStartsOn: 1 }), 'M月d日', { locale: ja })}`
      : format(currentDate, 'yyyy年M月', { locale: ja });

  const totalReservations = lessons.reduce((sum, lesson) => sum + lesson.reservations.length, 0);
  const totalAttended = lessons.reduce((sum, lesson) => sum + lesson.reservations.filter((r) => r.status === 'attended').length, 0);

  const renderMonth = () => {
    const monthStart = startOfMonth(currentDate);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(endOfMonth(monthStart), { weekStartsOn: 1 });
    const cells = [];
    for (let day = gridStart; day <= gridEnd; day = addDays(day, 1)) {
      const date = day;
      const dayLessons = lessons.filter((lesson) => isSameDay(parseISO(lesson.start_time), date));
      const booked = dayLessons.reduce((sum, lesson) => sum + lesson.reservations.length, 0);
      cells.push(
        <button key={date.toISOString()} type="button"
          className={`month-cell${!isSameMonth(date, monthStart) ? ' is-outside' : ''}${isSameDay(date, new Date()) ? ' is-today' : ''}`}
          onClick={() => { setCurrentDate(date); setViewMode('day'); }}
          aria-label={`${format(date, 'M月d日', { locale: ja })} ${dayLessons.length}クラス ${booked}名予約`}>
          <span className="date">{format(date, 'd')}</span>
          {dayLessons.length > 0 && <span className="month-item">{dayLessons.length}クラス</span>}
          {booked > 0 && <span className="month-item is-reserved">{booked}名予約</span>}
        </button>,
      );
    }
    return (
      <section className="panel">
        <div className="month-grid">
          {['月', '火', '水', '木', '金', '土', '日'].map((label) => <div key={label} className="dow-head">{label}</div>)}
          {cells}
        </div>
      </section>
    );
  };

  const days = Array.from(new Set(lessons.map((lesson) => format(parseISO(lesson.start_time), 'yyyy-MM-dd'))));

  return (
    <>
      <AdminTopbar title="チェックイン">
        {!isScanMode
          ? <button type="button" className="button button-small button-primary" onClick={startCamera}><Icon name="qr" size={16} />QRで受付</button>
          : <button type="button" className="button button-small" onClick={stopCamera}><Icon name="close" size={16} />カメラを閉じる</button>}
      </AdminTopbar>
      <main className="admin-main">
        <div className="page-heading">
          <div><h1>チェックイン</h1><p>会員証のQRコード、または一覧のボタンで受付します。</p></div>
          <div className="segmented" role="group" aria-label="表示期間">
            {(['day', 'week', 'month'] as ViewMode[]).map((mode) => (
              <button key={mode} type="button" className="segment" aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)}>{VIEW_LABELS[mode]}</button>
            ))}
          </div>
        </div>

        {isScanMode && (
          <section className="scan-panel" aria-label="QRコード読み取り" style={{ marginBottom: 16 }}>
            <video ref={videoRef} muted />
            <canvas ref={canvasRef} hidden />
            <div className="scan-frame"><span /></div>
            <button type="button" className="button button-small scan-close" onClick={stopCamera}>閉じる</button>
            <div className="scan-footer" aria-live="polite">
              {scanMessage
                ? <span className={`status status-${scanMessage.type === 'success' ? 'success' : 'danger'}`} style={{ height: 28, fontSize: 13 }}>{scanMessage.text}</span>
                : 'QRコードを枠内に映してください'}
            </div>
          </section>
        )}

        <div className="toolbar">
          <div className="date-nav">
            <button type="button" className="icon-button" aria-label="前へ" onClick={() => step(-1)}><Icon name="arrow" /></button>
            <div className="date-label">{dateLabel}</div>
            <button type="button" className="icon-button" aria-label="次へ" onClick={() => step(1)}><Icon name="arrow-right" /></button>
            <button type="button" className="button button-small" onClick={() => setCurrentDate(new Date())}>今日</button>
          </div>
          {viewMode !== 'month' && <span className="muted num" style={{ fontSize: 12 }}>{refreshing ? '更新中…' : `受付 ${totalAttended} / 予約 ${totalReservations}名`}</span>}
        </div>

        {initialLoading ? <div className="loading-state">読み込み中…</div> : viewMode === 'month' ? renderMonth() : lessons.length === 0 ? (
          <section className="panel"><div className="empty-state"><strong>レッスンはありません</strong>この期間のスケジュールは登録されていません。</div></section>
        ) : (
          <div className="stack">
            {days.map((dateKey) => {
              const dayLessons = lessons.filter((lesson) => format(parseISO(lesson.start_time), 'yyyy-MM-dd') === dateKey);
              return (
                <div key={dateKey} className="stack" style={{ gap: 10 }}>
                  {viewMode === 'week' && <div className="section-title" style={{ margin: '4px 0 0' }}>{format(parseISO(dayLessons[0].start_time), 'M月d日(E)', { locale: ja })}{isSameDay(parseISO(dayLessons[0].start_time), new Date()) && ' ・ 今日'}</div>}
                  {dayLessons.map((lesson) => {
                    const attended = lesson.reservations.filter((r) => r.status === 'attended').length;
                    return (
                      <section key={lesson.id} className="panel">
                        <div className="panel-header">
                          <div>
                            <h2><span className="num">{format(parseISO(lesson.start_time), 'HH:mm')}–{format(parseISO(lesson.end_time), 'HH:mm')}</span>　{lesson.title}</h2>
                            <p>{lesson.instructor_name || '講師未定'}</p>
                          </div>
                          <span className="status status-neutral num">受付 {attended} / {lesson.reservations.length}名</span>
                        </div>
                        {lesson.reservations.length === 0 ? <div className="empty-state" style={{ padding: 18 }}>予約はありません</div> : (
                          <div className="row-list">
                            {lesson.reservations.map((reservation) => {
                              const done = reservation.status === 'attended';
                              return (
                                <div key={reservation.id} className="list-row">
                                  <span className={`attend-dot${done ? ' is-on' : ''}`} aria-hidden="true" />
                                  <div className="grow"><div className="title">{reservation.profiles?.full_name || 'ゲスト'}</div><div className="meta">{reservation.profiles?.email || '—'}</div></div>
                                  {done && <span className="status status-success">受付済み</span>}
                                  <button type="button" disabled={busyId === reservation.id}
                                    className={`button button-small${done ? ' button-ghost' : ' button-primary'}`}
                                    onClick={() => handleCheckIn(reservation.id, reservation.status, reservation.profiles?.full_name)}>
                                    {done ? '取消' : 'チェックイン'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </main>
      <Toast toast={toast} />
    </>
  );
}
