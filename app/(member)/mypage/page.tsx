'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { endOfMonth, format, parseISO, startOfMonth } from 'date-fns';
import { ja } from 'date-fns/locale';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { authHeaders } from '@/lib/client/auth-fetch';
import { loadCurrentProfile, type CurrentProfile } from '@/lib/client/current-profile';
import { Icon } from '@/app/components/ui/Icons';
import { PublicPageHeader } from '@/app/components/ui/PublicPageHeader';
import { Modal } from '@/app/components/ui/Modal';
import { defaultBrand } from '@/lib/ui/brand';
import { blockedByMaintenance } from '@/lib/client/maintenance';
import { memberLabel } from '@/lib/shared/member-name';

type Ticket = { id: string; ticket_name: string; remaining_count: number; expires_at: string | null };
type Announcement = { id: string; title: string; content: string; target_tags: string[]; priority: number; created_at: string; link_url?: string | null };
type ReservationRow = {
  id: string;
  status: string;
  lessons: { id: string; title: string; start_time: string; end_time: string; instructor_name: string | null; difficulty_level: string | null; type: string | null; cancel_deadline?: string };
};

function MyPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CurrentProfile | null>(null);
  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [monthlyCount, setMonthlyCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<Announcement | null>(null);
  // Phase 1.5: align with the DB clock that enforces the cancellation deadline.
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (searchParams.get('linked') === 'success') {
      alert('LINEアカウントと連携しました。');
      router.replace('/mypage');
    }
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) { router.push('/login'); return; }
      setUser(session.user);

      // The shared profile request and the dashboard data load in parallel.
      // /api/mypage performs one server-side read and supports the pre-release
      // production schema, so missing RPCs/columns never surface in the browser.
      const [profileState, dashboardResponse] = await Promise.all([
        loadCurrentProfile(),
        fetch('/api/mypage', { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' }),
      ]);
      const profileData = profileState.profile;
      setProfile(profileData);
      if (!dashboardResponse.ok) { setLoading(false); return; }
      const dashboard = await dashboardResponse.json() as {
        serverNow: string;
        reservations: ReservationRow[];
        tickets: Ticket[];
        announcements: Announcement[];
      };
      setClockOffsetMs(new Date(dashboard.serverNow).getTime() - Date.now());

      const reservationsData = dashboard.reservations;
      if (reservationsData) {
        const sorted = (reservationsData as ReservationRow[]).sort((a, b) => new Date(a.lessons.start_time).getTime() - new Date(b.lessons.start_time).getTime());
        const now = new Date();
        setReservations(sorted.filter((reservation) => new Date(reservation.lessons.start_time) > now));
        const start = startOfMonth(now);
        const end = endOfMonth(now);
        setMonthlyCount(sorted.filter((reservation) => { if (reservation.lessons.type === 'cancelled') return false; const date = parseISO(reservation.lessons.start_time); return date >= start && date <= end; }).length);
      }

      const ticketData = dashboard.tickets;
      if (ticketData) setTickets(ticketData as Ticket[]);

      const announcementsData = dashboard.announcements;
      if (announcementsData && profileData) {
        const userTags: string[] = profileData.tags || [];
        setAnnouncements((announcementsData as Announcement[]).filter((announcement) =>
          !announcement.target_tags || announcement.target_tags.length === 0 || announcement.target_tags.some((tag) => userTags.includes(tag))));
      }
      setLoading(false);
    };
    init();
  }, [router, searchParams]);

  const handleCancel = async (reservation: ReservationRow) => {
    if (blockedByMaintenance()) return;
    if (!confirm(`「${reservation.lessons.title}」の予約をキャンセルしますか？`)) return;
    const response = await fetch('/api/member-cancel', {
      method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ reservationId: reservation.id }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      alert(`キャンセルに失敗しました: ${result.error || '処理に失敗しました。'}`);
    } else {
      alert('予約をキャンセルしました');
      setReservations((current) => current.filter((r) => r.id !== reservation.id));
      setMonthlyCount((count) => Math.max(0, count - 1));
    }
  };

  if (loading) return <div className="loading-state">読み込み中…</div>;

  const ticketTotal = tickets.reduce((sum, ticket) => sum + ticket.remaining_count, 0);

  return (
    <main className="app-main">
      <PublicPageHeader icon="account" title="マイページ" description={`${memberLabel(profile?.display_name)} 様の予約と会員情報`} actions={<Link className="button button-primary" href="/booking"><Icon name="calendar" size={16} />レッスンを予約</Link>} />

      <div className="mypage-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="member-card-title">
            <div className="panel-header"><div><h2 id="member-card-title">会員情報</h2><p>ご契約内容と利用状況</p></div>{profile?.training_status === '受講済' && <span className="status status-brand">RYT200</span>}</div>
            <div className="member-card">
              <div className="member-head">
                {defaultBrand.features.enableMemberQrCard && <div className="qr" aria-label="会員証QRコード">{user?.id && <QRCodeSVG value={user.id} size={112} />}</div>}
                <div style={{ minWidth: 0 }}>
                  <div className="member-name">{memberLabel(profile?.display_name)} 様</div>
                  <div style={{ marginTop: 6 }}><span className="tag">{profile?.plan_name || 'プラン未設定'}</span></div>
                  <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>{profile?.line_linked ? 'LINE連携済み（変更は一時停止中）' : 'LINE連携は一時停止中'}</div>
                </div>
              </div>
              <div className="member-stats">
                <div><div className="label">今月の利用</div><div className="value">{monthlyCount}<span className="muted" style={{ fontSize: 12, fontWeight: 500 }}> 回</span></div></div>
                <div><div className="label">回数券残り</div><div className="value">{ticketTotal}<span className="muted" style={{ fontSize: 12, fontWeight: 500 }}> 回</span></div></div>
              </div>
            </div>
          </section>

          {tickets.length > 0 && (
            <section className="panel" aria-labelledby="tickets-title">
              <div className="panel-header"><h2 id="tickets-title">お持ちの回数券</h2></div>
              <div className="row-list">
                {tickets.map((ticket) => (
                  <div key={ticket.id} className="list-row">
                    <div className="grow"><div className="title">{ticket.ticket_name}</div><div className="meta">有効期限 {ticket.expires_at ? format(new Date(ticket.expires_at), 'yyyy/MM/dd') : '無期限'}</div></div>
                    <strong className="num">残り {ticket.remaining_count} 回</strong>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="reservations-title">
            <div className="panel-header"><div><h2 id="reservations-title">予約中のレッスン</h2><p>キャンセルは通常レッスンの開始1時間前まで</p></div><span className="muted num" style={{ fontSize: 12 }}>{reservations.filter((reservation) => reservation.lessons.type !== 'cancelled').length}件</span></div>
            {reservations.length ? (
              <div className="row-list">
                {reservations.map((reservation) => {
                  const lesson = reservation.lessons;
                  const personal = lesson.type === 'personal';
                  const lessonCancelled = lesson.type === 'cancelled';
                  // Phase 1.5: deadline computed by the DB, compared on the DB clock.
                  const deadline = lesson.cancel_deadline ? new Date(lesson.cancel_deadline).getTime() : new Date(lesson.start_time).getTime() - 60 * 60 * 1000;
                  const cancellable = reservation.status === 'confirmed' && nowMs + clockOffsetMs <= deadline;
                  return (
                    <div key={reservation.id} className="list-row">
                      <div className="num" style={{ width: 76, flex: '0 0 auto' }}>
                        <div style={{ fontWeight: 650 }}>{format(parseISO(lesson.start_time), 'M/d(E)', { locale: ja })}</div>
                        <div className="muted" style={{ fontSize: 12 }}>{personal ? '日程調整' : `${format(parseISO(lesson.start_time), 'HH:mm')}–${format(parseISO(lesson.end_time), 'HH:mm')}`}</div>
                      </div>
                      <div className="grow">
                        <div className="title">{lesson.title}</div>
                        {lessonCancelled && <div className="meta"><strong>このレッスンは開催中止になりました。ご不明な点はスタジオへお問い合わせください。</strong></div>}
                        <div className="meta">
                          <span>講師 {lesson.instructor_name || '未定'}</span>
                          {lesson.type === 'normal' && lesson.difficulty_level && <span>{lesson.difficulty_level}</span>}
                          {!personal && !lessonCancelled && <span>{cancellable ? `キャンセル期限 ${format(new Date(deadline), 'M/d HH:mm')}` : reservation.status === 'attended' ? '受付済み' : 'キャンセル期限を過ぎました'}</span>}
                        </div>
                      </div>
                      {/* Phase 1.6: personal lessons are arranged by inquiry; cancellations go to the studio. */}
                      {lessonCancelled
                        ? <span className="status status-danger">開催中止</span>
                        : personal
                        ? <span className="status status-info" title="パーソナルのキャンセルは前々日までにスタジオへご連絡ください">スタジオへ連絡</span>
                        : <button type="button" className="button button-small button-danger" disabled={reservation.status !== 'confirmed'}
                            title={reservation.status !== 'confirmed' ? '受付済みの予約はキャンセルできません。' : undefined}
                            onClick={() => handleCancel(reservation)}>キャンセル</button>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state"><strong>予約しているレッスンはありません</strong><Link className="link-button" href="/booking">レッスンを探す</Link></div>
            )}
            {reservations.some((reservation) => reservation.lessons.type === 'personal') && (
              <div className="panel-footer muted" style={{ fontSize: 12 }}>パーソナルのキャンセル・変更は、前々日までにスタジオへご連絡ください。</div>
            )}
          </section>

          <section className="panel" aria-labelledby="announcements-title">
            <div className="panel-header"><h2 id="announcements-title">お知らせ</h2></div>
            {announcements.length ? (
              <div className="row-list">
                {announcements.map((announcement) => (
                  <button key={announcement.id} type="button" className="list-row" onClick={() => setSelectedAnnouncement(announcement)}>
                    <span className="muted num" style={{ width: 76, fontSize: 12, flex: '0 0 auto' }}>{format(parseISO(announcement.created_at), 'yyyy/MM/dd')}</span>
                    <span className="grow title">{announcement.title}</span>
                    <Icon name="arrow-right" size={16} />
                  </button>
                ))}
              </div>
            ) : <div className="empty-state">お知らせはありません</div>}
          </section>
        </div>
      </div>

      {selectedAnnouncement && (
        <Modal
          title={selectedAnnouncement.title}
          description={format(parseISO(selectedAnnouncement.created_at), 'yyyy/MM/dd')}
          onClose={() => setSelectedAnnouncement(null)}
          footer={<>
            {selectedAnnouncement.link_url && <a className="button button-primary" href={selectedAnnouncement.link_url} target="_blank" rel="noopener noreferrer"><Icon name="external" size={16} />詳しくはこちら</a>}
            <button type="button" className="button" onClick={() => setSelectedAnnouncement(null)}>閉じる</button>
          </>}
        >
          <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8 }}>{selectedAnnouncement.content}</p>
        </Modal>
      )}
    </main>
  );
}

export default function MyPage() {
  return (
    <Suspense fallback={<div className="loading-state">読み込み中…</div>}>
      <MyPageContent />
    </Suspense>
  );
}
