'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addDays, format, isSameDay, startOfMonth } from 'date-fns';
import { ja } from 'date-fns/locale';
import { supabase } from '@/lib/supabase';
import { loadCurrentProfile } from '@/lib/client/current-profile';
import { authHeaders } from '@/lib/client/auth-fetch';
import { isOverridableReservationError, reservationErrorMessage } from '@/lib/shared/reservation-errors';
import { AdminTopbar } from '@/app/components/ui/AdminNav';
import { AdminKpiStrip, AdminPageHeader, AdminSectionHeader } from '@/app/components/ui/AdminPrimitives';
import { Icon } from '@/app/components/ui/Icons';
import { Modal } from '@/app/components/ui/Modal';
import { Toast, useToast } from '@/app/components/ui/Toast';
import { blockedByMaintenance } from '@/lib/client/maintenance';

type ReservationRow = {
  id: string;
  status?: string;
  user_id?: string;
  profiles?: { full_name: string | null; email: string | null; member_number: number | null; tags: string[] | null } | null;
};
type Lesson = {
  id: string;
  title: string;
  instructor_name: string | null;
  start_time: string;
  end_time: string;
  capacity: number | null;
  difficulty_level: string | null;
  description: string | null;
  google_calendar_event_id: string | null;
  type: string | null;
  reservations: ReservationRow[];
};
type Announcement = { id: string; title: string; content: string; target_tags: string[]; priority: number; created_at: string; link_url?: string | null };
type Profile = {
  id: string; member_number: number; email: string | null; full_name: string | null; phone: string | null;
  line_user_id: string | null; training_status: string | null; tags: string[] | null; plan_id: string | null; created_at: string;
};
type Plan = { id: string; name: string };
type SyncReview = { title: string; start_time: string; reason: string };
type Tab = 'dashboard' | 'lessons' | 'users' | 'announcements' | 'settings';

const TAB_TITLES: Record<Tab, string> = {
  dashboard: 'ダッシュボード', lessons: '予約・レッスン', users: '会員', announcements: 'お知らせ', settings: '設定・同期',
};
const TYPE_LABELS: Record<string, string> = { normal: '通常', personal: 'パーソナル', training: '養成講座', cancelled: '中止' };
const emptyUserForm = { email: '', full_name: '', phone: '', training_status: '未受講', tags: '', plan_id: '' };
const emptyAnnouncementForm = { title: '', content: '', target_tags: '', priority: 0, link_url: '' };

const timeOf = (iso: string) => format(new Date(iso), 'HH:mm');
const dateTimeOf = (iso: string) => format(new Date(iso), 'M/d(E) HH:mm', { locale: ja });
const capacityOf = (lesson: Lesson) => lesson.capacity || 5;
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function lessonState(lesson: Lesson): { label: string; tone: string } {
  if (lesson.type === 'cancelled') return { label: '開催中止', tone: 'danger' };
  if (lesson.type === 'training') return { label: '予約不可', tone: 'neutral' };
  if (lesson.type === 'personal') return { label: '日程調整', tone: 'info' };
  if (new Date(lesson.start_time) < new Date()) return { label: '終了', tone: 'neutral' };
  const booked = lesson.reservations.length;
  const capacity = capacityOf(lesson);
  if (booked >= capacity) return { label: '満員', tone: 'danger' };
  if (capacity - booked <= 2) return { label: `残り${capacity - booked}`, tone: 'warning' };
  return { label: '受付中', tone: 'success' };
}

function AdminContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: Tab = tabParam === 'lessons' || tabParam === 'users' || tabParam === 'announcements' || tabParam === 'settings' ? tabParam : 'dashboard';
  const { toast, show } = useToast();

  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [syncLoading, setSyncLoading] = useState(false);
  const [lastSync, setLastSync] = useState<{ at: Date; text: string; ok: boolean; review?: SyncReview[] } | null>(null);

  // reservation modal
  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null);
  const [attendanceBusyId, setAttendanceBusyId] = useState<string | null>(null);
  const [reserveMode, setReserveMode] = useState<'member' | 'guest'>('member');
  const [memberQuery, setMemberQuery] = useState('');
  const [selectedUserIdToReserve, setSelectedUserIdToReserve] = useState('');
  const [guestFormData, setGuestFormData] = useState({ full_name: '', phone: '', email: '' });

  // user modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [userFormData, setUserFormData] = useState(emptyUserForm);
  const [createdPassword, setCreatedPassword] = useState('');

  // announcement modal
  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [editingAnnouncementId, setEditingAnnouncementId] = useState<string | null>(null);
  const [announcementForm, setAnnouncementForm] = useState(emptyAnnouncementForm);

  // list filters
  const [lessonQuery, setLessonQuery] = useState('');
  const [lessonType, setLessonType] = useState('all');
  const [lessonPeriod, setLessonPeriod] = useState<'upcoming' | 'month' | 'all'>('upcoming');
  const [userQuery, setUserQuery] = useState('');
  const [userTag, setUserTag] = useState('all');
  const [userPlan, setUserPlan] = useState('all');
  const [userTraining, setUserTraining] = useState('all');

  // --- data ---------------------------------------------------------------
  const fetchLessons = useCallback(async () => {
    // From the start of this month: the dashboard needs this month's attendance.
    const response = await fetch(`/api/admin/dashboard?resource=lessons&start=${encodeURIComponent(startOfMonth(new Date()).toISOString())}`, {
      headers: await authHeaders(), cache: 'no-store',
    });
    const { lessons: data } = response.ok ? await response.json() : { lessons: null };
    // Phase 1: cancelled rows stay for history but never count as bookings.
    if (data) setLessons((data as Lesson[]).map((lesson) => ({
      ...lesson,
      reservations: (lesson.reservations || []).filter((reservation) => reservation.status !== 'cancelled'),
    })));
  }, []);
  const fetchUsers = useCallback(async () => {
    const response = await fetch('/api/admin/dashboard?resource=users', { headers: await authHeaders(), cache: 'no-store' });
    const { users: data } = response.ok ? await response.json() : { users: null };
    if (data) setUsers(data as Profile[]);
  }, []);
  const fetchPlans = useCallback(async () => {
    const response = await fetch('/api/admin/dashboard?resource=plans', { headers: await authHeaders(), cache: 'no-store' });
    const { plans: data } = response.ok ? await response.json() : { plans: null };
    if (data) setPlans(data as Plan[]);
  }, []);
  const fetchAnnouncements = useCallback(async () => {
    const response = await fetch('/api/admin/dashboard?resource=announcements', { headers: await authHeaders(), cache: 'no-store' });
    const { announcements: data } = response.ok ? await response.json() : { announcements: null };
    if (data) setAnnouncements(data as Announcement[]);
  }, []);

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace('/login'); return; }
      // UI gate only: every admin API / RPC re-checks the role on the server.
      const me = await loadCurrentProfile({ force: true });
      if (!me.isAdmin) {
        alert('管理者権限がありません。トップページへ移動します。');
        router.push('/');
        return;
      }
      await Promise.all([fetchLessons(), fetchUsers(), fetchPlans(), fetchAnnouncements()]);
      setReady(true);
    };
    init();
  }, [router, fetchLessons, fetchUsers, fetchPlans, fetchAnnouncements]);

  const planName = useMemo(() => new Map(plans.map((plan) => [plan.id, plan.name])), [plans]);

  // --- lessons / reservations --------------------------------------------
  const handleSync = async () => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    setSyncLoading(true);
    try {
      const res = await fetch('/api/sync', { method: 'POST', headers: await authHeaders() });
      const data = await res.json();
      if (!res.ok || data.error) {
        setLastSync({ at: new Date(), text: data.error || `HTTP ${res.status}`, ok: false, review: data.needsReview });
        fetchLessons();
        show(`同期エラー: ${data.error || res.status}`, true);
      } else {
        setLastSync({ at: new Date(), text: data.message || '同期しました', ok: true, review: data.needsReview });
        show(data.message || '同期しました');
        fetchLessons();
      }
    } catch {
      setLastSync({ at: new Date(), text: '通信に失敗しました', ok: false });
      show('同期に失敗しました', true);
    }
    setSyncLoading(false);
  };

  const handleLessonDelete = async (lesson: Lesson) => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!confirm(`「${lesson.title}」(${dateTimeOf(lesson.start_time)}) を削除しますか？`)) return;
    // Phase 1: refused while active reservations exist (history is kept).
    const { error } = await supabase.rpc('admin_delete_lesson', { p_lesson_id: lesson.id });
    if (error) show(`削除できません: ${reservationErrorMessage(error, error.message)}`, true);
    else { show('レッスンを削除しました'); fetchLessons(); }
  };

  const openReservationModal = (lesson: Lesson) => {
    setSelectedLesson(lesson);
    setSelectedUserIdToReserve('');
    setMemberQuery('');
    setReserveMode('member');
    setGuestFormData({ full_name: '', phone: '', email: '' });
  };

  const refreshSelectedLesson = async (lessonId: string) => {
    const response = await fetch(`/api/admin/dashboard?resource=lessons&start=${encodeURIComponent(startOfMonth(new Date()).toISOString())}`, {
      headers: await authHeaders(), cache: 'no-store',
    });
    if (!response.ok) return;
    const { lessons: data } = await response.json() as { lessons: Lesson[] };
    setLessons(data.map((lesson) => ({ ...lesson, reservations: (lesson.reservations || []).filter((reservation) => reservation.status !== 'cancelled') })));
    const lesson = data.find((item) => item.id === lessonId);
    if (lesson) setSelectedLesson({ ...lesson, reservations: (lesson.reservations || []).filter((reservation) => reservation.status !== 'cancelled') });
  };

  const handleManualReserve = async () => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!selectedLesson) return;
    setLoading(true);
    let targetUserId = selectedUserIdToReserve;
    try {
      // The screen may be older than the last calendar sync: ask the DB again
      // before a guest account or a reservation is created.
      const { data: current, error: currentError } = await supabase.from('lessons').select('type').eq('id', selectedLesson.id).single();
      if (currentError || current.type === 'cancelled') {
        show(currentError ? 'レッスンの状態を確認できないため、予約を追加しませんでした' : '開催中止のレッスンには予約を追加できません', true);
        await refreshSelectedLesson(selectedLesson.id);
        setLoading(false);
        return;
      }
      if (reserveMode === 'guest') {
        if (!guestFormData.full_name) { show('お名前は必須です', true); setLoading(false); return; }
        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: await authHeaders(true),
          body: JSON.stringify({ full_name: guestFormData.full_name, phone: guestFormData.phone, email: guestFormData.email || undefined, tags: ['ゲスト'] }),
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        targetUserId = data.user.id;
        await fetchUsers();
      }
      if (!targetUserId) { show('会員を選択してください', true); setLoading(false); return; }

      // Phase 1: the RPC checks duplicates, capacity and deadline under a lesson lock.
      let { error } = await supabase.rpc('admin_reserve_lesson', { p_lesson_id: selectedLesson.id, p_user_id: targetUserId, p_override: false });
      if (error && isOverridableReservationError(error)
        && confirm(`${reservationErrorMessage(error)}\n管理者の例外操作として予約を追加しますか？（操作履歴に記録されます）`)) {
        ({ error } = await supabase.rpc('admin_reserve_lesson', { p_lesson_id: selectedLesson.id, p_user_id: targetUserId, p_override: true }));
      }
      if (error) show(`予約追加エラー: ${reservationErrorMessage(error, error.message)}`, true);
      else {
        show('予約を追加しました');
        setSelectedUserIdToReserve('');
        setGuestFormData({ full_name: '', phone: '', email: '' });
        await refreshSelectedLesson(selectedLesson.id);
      }
    } catch (error) { show(`エラー: ${errorText(error)}`, true); }
    setLoading(false);
  };

  const handleReservationCancel = async (reservationId: string, name: string) => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!selectedLesson || !confirm(`${name} さんの予約をキャンセルしますか？（履歴は残ります）`)) return;
    let { error } = await supabase.rpc('admin_cancel_reservation', { p_reservation_id: reservationId, p_reason: null, p_override: false });
    if (error && isOverridableReservationError(error)
      && confirm(`${reservationErrorMessage(error)}\n管理者の例外操作としてキャンセルしますか？（操作履歴に記録されます）`)) {
      ({ error } = await supabase.rpc('admin_cancel_reservation', { p_reservation_id: reservationId, p_reason: '管理者による例外キャンセル', p_override: true }));
    }
    if (error) show(`キャンセル失敗: ${reservationErrorMessage(error, error.message)}`, true);
    else { show('予約をキャンセルしました'); await refreshSelectedLesson(selectedLesson.id); }
  };

  const handleAttendance = async (reservation: ReservationRow) => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!selectedLesson || attendanceBusyId) return;
    const attended = reservation.status !== 'attended';
    setAttendanceBusyId(reservation.id);
    const { error } = await supabase.rpc('admin_set_attendance', {
      p_reservation_id: reservation.id,
      p_attended: attended,
    });
    if (error) {
      show(`出席の更新に失敗しました: ${reservationErrorMessage(error, error.message)}`, true);
      // Always reload after a failed mutation so the UI reflects the DB.
      await refreshSelectedLesson(selectedLesson.id);
    } else {
      show(attended ? '出席済みにしました' : '出席を取り消しました');
      await refreshSelectedLesson(selectedLesson.id);
    }
    setAttendanceBusyId(null);
  };

  // --- members --------------------------------------------------------------
  const openUserModal = (user?: Profile) => {
    setCreatedPassword('');
    if (user) {
      setEditingUser(user);
      setUserFormData({
        // Keep generated @dummy.local addresses in state (shown empty) so saving does not clear them.
        email: user.email || '',
        full_name: user.full_name || '',
        phone: user.phone || '',
        training_status: user.training_status || '未受講',
        tags: user.tags ? user.tags.join(', ') : '',
        plan_id: user.plan_id || '',
      });
    } else {
      setEditingUser(null);
      setUserFormData(emptyUserForm);
    }
    setUserModalOpen(true);
  };

  const handleUserSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!userFormData.full_name) return;
    setLoading(true);
    const tagsArray = userFormData.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
    // plan_id is always sent so saving the form never clears an existing plan.
    const payload = { ...userFormData, tags: tagsArray, plan_id: userFormData.plan_id || null };
    try {
      const res = editingUser
        ? await fetch('/api/admin/users', { method: 'PUT', headers: await authHeaders(true), body: JSON.stringify({ id: editingUser.id, ...payload }) })
        : await fetch('/api/admin/users', { method: 'POST', headers: await authHeaders(true), body: JSON.stringify(payload) });
      const contentType = res.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) throw new Error(`API Error: ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (!editingUser) { setCreatedPassword(data.tempPassword); show('会員を登録しました'); }
      else { show('会員情報を更新しました'); setUserModalOpen(false); }
      fetchUsers();
    } catch (error) { show(errorText(error), true); }
    setLoading(false);
  };

  // Phase 1.6: removes only the 'ビジター' tag (other tags, reservations and history stay).
  const handleConvertVisitor = async (user: Profile) => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!confirm(`${user.full_name || 'この会員'} を正式会員に切り替えますか？\n「ビジター」タグだけを外します（他のタグ・予約・履歴はそのまま）。\nログインは会員本人がパスワード再設定で行います。`)) return;
    const { error } = await supabase.rpc('admin_convert_visitor_to_member', { p_user_id: user.id });
    if (error) show(`切替に失敗しました: ${reservationErrorMessage(error, error.message)}`, true);
    else { show('正式会員に切り替えました'); await fetchUsers(); setUserModalOpen(false); }
  };

  // --- announcements --------------------------------------------------------
  const openAnnouncementModal = (announcement?: Announcement) => {
    if (announcement) {
      setEditingAnnouncementId(announcement.id);
      setAnnouncementForm({
        title: announcement.title,
        content: announcement.content,
        target_tags: announcement.target_tags ? announcement.target_tags.join(', ') : '',
        priority: announcement.priority || 0,
        link_url: announcement.link_url || '',
      });
    } else {
      setEditingAnnouncementId(null);
      setAnnouncementForm(emptyAnnouncementForm);
    }
    setAnnouncementModalOpen(true);
  };

  const handleAnnouncementSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!announcementForm.title || !announcementForm.content) return;
    setLoading(true);
    const payload = {
      title: announcementForm.title,
      content: announcementForm.content,
      target_tags: announcementForm.target_tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      priority: Number(announcementForm.priority) || 0,
      link_url: announcementForm.link_url || null,
    };
    try {
      const { error } = editingAnnouncementId
        ? await supabase.from('announcements').update(payload).eq('id', editingAnnouncementId)
        : await supabase.from('announcements').insert([payload]);
      if (error) throw error;
      show(editingAnnouncementId ? 'お知らせを更新しました' : 'お知らせを投稿しました');
      setAnnouncementModalOpen(false);
      fetchAnnouncements();
    } catch (error) { show(`エラー: ${errorText(error)}`, true); }
    setLoading(false);
  };

  const handleAnnouncementDelete = async (announcement: Announcement) => {
    if (blockedByMaintenance((m) => show(m, true))) return;
    if (!confirm(`お知らせ「${announcement.title}」を削除しますか？`)) return;
    const { error } = await supabase.from('announcements').delete().eq('id', announcement.id);
    if (error) show('削除に失敗しました', true); else { show('お知らせを削除しました'); fetchAnnouncements(); }
  };

  // --- derived --------------------------------------------------------------
  const now = new Date();
  const heldLessons = lessons.filter((lesson) => lesson.type !== 'cancelled');
  const todayLessons = heldLessons.filter((lesson) => isSameDay(new Date(lesson.start_time), now));
  const todayReservations = todayLessons.reduce((sum, lesson) => sum + lesson.reservations.length, 0);
  const todayAttended = todayLessons.reduce((sum, lesson) => sum + lesson.reservations.filter((r) => r.status === 'attended').length, 0);
  const pastThisMonth = heldLessons.filter((lesson) => new Date(lesson.start_time) < now);
  const pastReservations = pastThisMonth.flatMap((lesson) => lesson.reservations);
  const attendanceRate = pastReservations.length
    ? `${Math.round((pastReservations.filter((r) => r.status === 'attended').length / pastReservations.length) * 100)}%`
    : '—';
  const nextWeek = heldLessons.filter((lesson) => { const start = new Date(lesson.start_time); return start >= now && start < addDays(now, 7); });
  const fullNextWeek = nextWeek.filter((lesson) => (lesson.type || 'normal') === 'normal' && lesson.reservations.length >= capacityOf(lesson)).length;

  const visibleLessons = lessons.filter((lesson) => {
    const start = new Date(lesson.start_time);
    if (lessonPeriod === 'upcoming' && start < new Date(now.getFullYear(), now.getMonth(), now.getDate())) return false;
    if (lessonPeriod === 'month' && (start.getMonth() !== now.getMonth() || start.getFullYear() !== now.getFullYear())) return false;
    if (lessonType !== 'all' && (lesson.type || 'normal') !== lessonType) return false;
    const q = lessonQuery.trim().toLowerCase();
    return !q || lesson.title.toLowerCase().includes(q) || (lesson.instructor_name || '').toLowerCase().includes(q);
  });

  const allTags = Array.from(new Set(users.flatMap((user) => user.tags || []))).sort();
  const visibleUsers = users.filter((user) => {
    if (userTag !== 'all' && !(user.tags || []).includes(userTag)) return false;
    if (userPlan === 'none' ? !!user.plan_id : userPlan !== 'all' && user.plan_id !== userPlan) return false;
    if (userTraining !== 'all' && (user.training_status || '未受講') !== userTraining) return false;
    const q = userQuery.trim().toLowerCase();
    return !q || [user.full_name, user.email, user.phone, String(user.member_number)].some((value) => (value || '').toLowerCase().includes(q));
  });

  const memberOptions = users.filter((user) => {
    const q = memberQuery.trim().toLowerCase();
    return !q || [user.full_name, user.email, user.phone, String(user.member_number)].some((value) => (value || '').toLowerCase().includes(q));
  }).slice(0, 50);

  const contactLessons = lessons.filter((lesson) => lesson.type === 'cancelled' && new Date(lesson.end_time) >= now && lesson.reservations.length > 0);
  const contactCount = contactLessons.reduce((sum, lesson) => sum + lesson.reservations.length, 0);
  const contactOf = (reservation: ReservationRow) => {
    const email = reservation.profiles?.email;
    const phone = users.find((user) => user.id === reservation.user_id)?.phone;
    return [phone, email && !email.includes('@dummy.local') ? email : null].filter(Boolean).join(' ・ ') || '連絡先未登録';
  };
  const contactNotice = contactLessons.length > 0 && (
    <div className="notice notice-warning" role="alert"><Icon name="info" size={16} /><div>
      <strong>開催中止のレッスンに予約者がいます。ご連絡ください（{contactLessons.length}件・{contactCount}名）</strong>
      {contactLessons.map((lesson) => (
        <div key={lesson.id}><button type="button" className="link-button" onClick={() => openReservationModal(lesson)}>{dateTimeOf(lesson.start_time)} {lesson.title}（{lesson.reservations.length}名）</button></div>
      ))}
    </div></div>
  );
  const reviewNotice = !!lastSync?.review?.length && (
    <div className="notice notice-warning" role="alert"><Icon name="info" size={16} /><div>
      <strong>Googleで削除されましたが、中止にしていないレッスンがあります。内容を確認してください。</strong>
      {lastSync.review.map((item, index) => <div key={index}>{dateTimeOf(item.start_time)} {item.title}：{item.reason}</div>)}
    </div></div>
  );

  const upcomingFor = (userId: string) => lessons
    .filter((lesson) => new Date(lesson.start_time) >= now && lesson.reservations.some((reservation) => reservation.user_id === userId))
    .slice(0, 5);

  if (!ready) return <div className="loading-state">読み込み中…</div>;

  // --- render -----------------------------------------------------------------
  const topbarAction = {
    dashboard: <Link className="button button-small" href="/admin?tab=lessons"><Icon name="calendar" size={16} />本日のレッスン</Link>,
    lessons: <button type="button" className="button button-small" onClick={handleSync} disabled={syncLoading}><Icon name="refresh" size={16} />{syncLoading ? '同期中…' : 'Google Calendar と同期'}</button>,
    users: <button type="button" className="button button-small button-primary" onClick={() => openUserModal()}><Icon name="plus" size={16} />会員を追加</button>,
    announcements: <button type="button" className="button button-small button-primary" onClick={() => openAnnouncementModal()}><Icon name="plus" size={16} />お知らせを作成</button>,
    settings: null,
  }[tab];

  return (
    <>
      <AdminTopbar title={TAB_TITLES[tab]}>{topbarAction}</AdminTopbar>
      <main className={`admin-main${tab === 'dashboard' ? ' admin-dashboard' : ''}`}>
        {tab === 'dashboard' && (
          <>
            <AdminPageHeader icon="home" title="ダッシュボード" description={<><strong>{format(now, 'yyyy年M月d日(E)', { locale: ja })}</strong> の運営状況</>} />
            {contactNotice}{reviewNotice}
            <AdminKpiStrip items={[
              { icon: 'check', label: '本日の出席', value: <>{todayAttended}<small>/ {todayReservations}名</small></>, note: '予約者に対する出席人数' },
              { icon: 'calendar', label: '本日のレッスン', value: todayLessons.length, note: `今後7日間 ${nextWeek.length}件` },
              { icon: 'users', label: '登録会員数', value: users.length, note: `ビジター ${users.filter((user) => user.tags?.includes('ビジター')).length}名を含む` },
              { icon: 'user', label: '今月の出席率', value: attendanceRate, note: `今月の終了済みレッスン ${pastThisMonth.length}件` },
            ]} />
            <div className="admin-grid">
              <section className="admin-editorial-section" aria-labelledby="today-title">
                <AdminSectionHeader icon="calendar" title="本日のレッスン" description="予約と空席の状況" action={<Link className="button button-small" href="/admin?tab=lessons">すべて見る</Link>} />
                {todayLessons.length ? (
                  <div className="table-wrap"><table className="data-table admin-dashboard-table">
                    <thead><tr><th>時間</th><th>レッスン</th><th>講師</th><th>予約 / 定員</th><th>出席</th><th>状態</th><th /></tr></thead>
                    <tbody>{todayLessons.map((lesson) => {
                      const state = lessonState(lesson);
                      return (
                        <tr key={lesson.id}>
                          <td className="num"><strong>{timeOf(lesson.start_time)}</strong></td>
                          <td>{lesson.title}</td>
                          <td>{lesson.instructor_name || '—'}</td>
                          <td className="num">{lesson.reservations.length} / {capacityOf(lesson)}</td>
                          <td className="num">{lesson.reservations.filter((r) => r.status === 'attended').length}</td>
                          <td><span className={`status status-${state.tone}`}>{state.label}</span></td>
                          <td className="cell-actions"><button type="button" className="button button-small" onClick={() => openReservationModal(lesson)}>予約・出席管理</button></td>
                        </tr>
                      );
                    })}</tbody>
                  </table></div>
                ) : <div className="empty-state"><strong>本日のレッスンはありません</strong></div>}
              </section>
              <aside className="admin-editorial-section admin-ops" aria-labelledby="ops-title">
                <AdminSectionHeader icon="info" title="運営ステータス" description="確認が必要な項目" />
                <div className="status-list">
                  <div className="status-item"><span>本日の出席</span><strong className="num">{todayAttended} / {todayReservations}名</strong></div>
                  <div className="status-item"><span>今後7日の満員レッスン</span><strong className="num">{fullNextWeek}件</strong></div>
                  <div className="status-item"><span>開催中止・予約者へ要連絡</span>{contactCount ? <span className="status status-danger">{contactCount}名</span> : <strong className="num">0名</strong>}</div>
                  <div className="status-item"><span>配信中のお知らせ</span><strong className="num">{announcements.length}件</strong></div>
                  <div className="status-item">
                    <span>Google Calendar 同期</span>
                    {lastSync
                      ? <span className={`status status-${lastSync.ok ? 'success' : 'danger'}`}>{lastSync.ok ? '同期済み' : '失敗'} {format(lastSync.at, 'HH:mm')}</span>
                      : <span className="status status-neutral">手動同期</span>}
                  </div>
                </div>
                <div className="admin-ops-actions row">
                  <button type="button" className="button button-small" onClick={handleSync} disabled={syncLoading}><Icon name="refresh" size={16} />{syncLoading ? '同期中…' : '今すぐ同期'}</button>
                  <Link className="button button-small button-ghost" href="/admin?tab=settings">同期の設定</Link>
                </div>
              </aside>
            </div>
          </>
        )}

        {tab === 'lessons' && (
          <>
            <div className="page-heading"><div><h1>予約・レッスン</h1><p>Google Calendar から同期したレッスンと予約者を管理します。</p></div></div>
            {contactNotice}{reviewNotice}
            <section className="panel">
              <div className="table-toolbar">
                <label className="search"><Icon name="search" size={16} /><input className="input" placeholder="レッスン名・講師で検索" aria-label="レッスンを検索" value={lessonQuery} onChange={(e) => setLessonQuery(e.target.value)} /></label>
                <select className="select" aria-label="期間" value={lessonPeriod} onChange={(e) => setLessonPeriod(e.target.value as typeof lessonPeriod)}>
                  <option value="upcoming">今日以降</option><option value="month">今月</option><option value="all">取得済みすべて</option>
                </select>
                <select className="select" aria-label="種別" value={lessonType} onChange={(e) => setLessonType(e.target.value)}>
                  <option value="all">すべての種別</option><option value="normal">通常</option><option value="personal">パーソナル</option><option value="training">養成講座</option><option value="cancelled">開催中止</option>
                </select>
                <span className="muted num" style={{ fontSize: 12 }}>{visibleLessons.length}件</span>
              </div>
              {visibleLessons.length ? (
                <div className="table-wrap"><table className="data-table">
                  <thead><tr><th>日時</th><th>レッスン</th><th>種別</th><th>予約 / 定員</th><th>状態</th><th /></tr></thead>
                  <tbody>{visibleLessons.map((lesson) => {
                    const state = lessonState(lesson);
                    return (
                      <tr key={lesson.id}>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>
                          {lesson.type === 'personal'
                            ? <>{format(new Date(lesson.start_time), 'M/d(E)', { locale: ja })}<div className="cell-sub">終日（日程調整）</div></>
                            : <>{dateTimeOf(lesson.start_time)}<div className="cell-sub">〜{timeOf(lesson.end_time)}</div></>}
                        </td>
                        <td><strong>{lesson.title}</strong><div className="cell-sub">{lesson.instructor_name || '講師未定'}{lesson.difficulty_level && lesson.type === 'normal' ? ` ・ ${lesson.difficulty_level}` : ''}</div></td>
                        <td>{TYPE_LABELS[lesson.type || 'normal'] || lesson.type}</td>
                        <td className="num">{lesson.reservations.length} / {capacityOf(lesson)}</td>
                        <td><span className={`status status-${state.tone}`}>{state.label}</span>{lesson.type === 'cancelled' && <div className="cell-sub">予約者へ要連絡</div>}</td>
                        <td className="cell-actions">
                          <button type="button" className="button button-small" onClick={() => openReservationModal(lesson)}>予約・出席管理</button>
                          <button type="button" className="button button-small button-danger" onClick={() => handleLessonDelete(lesson)}>削除</button>
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              ) : <div className="empty-state"><strong>条件に合うレッスンはありません</strong>期間や種別の条件を変更してください。</div>}
            </section>
          </>
        )}

        {tab === 'users' && (
          <>
            <div className="page-heading"><div><h1>会員</h1><p>会員情報・プラン・タグを管理します。</p></div></div>
            <p className="notice"><Icon name="info" size={16} /><span>会員の削除は、関連レコードを含む安全性確認が完了するまで無効にしています。</span></p>
            <section className="panel">
              <div className="table-toolbar">
                <label className="search"><Icon name="search" size={16} /><input className="input" placeholder="氏名・メール・電話・会員番号で検索" aria-label="会員を検索" value={userQuery} onChange={(e) => setUserQuery(e.target.value)} /></label>
                <select className="select" aria-label="タグで絞り込み" value={userTag} onChange={(e) => setUserTag(e.target.value)}>
                  <option value="all">すべてのタグ</option>{allTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
                <select className="select" aria-label="プランで絞り込み" value={userPlan} onChange={(e) => setUserPlan(e.target.value)}>
                  <option value="all">すべてのプラン</option><option value="none">プラン未設定</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
                </select>
                <select className="select" aria-label="養成講座で絞り込み" value={userTraining} onChange={(e) => setUserTraining(e.target.value)}>
                  <option value="all">養成講座：すべて</option><option value="未受講">未受講</option><option value="受講中">受講中</option><option value="受講済">受講済</option>
                </select>
                <span className="muted num" style={{ fontSize: 12 }}>{visibleUsers.length} / {users.length}名</span>
              </div>
              {visibleUsers.length ? (
                <div className="table-wrap"><table className="data-table">
                  <thead><tr><th>会員</th><th>会員番号</th><th>電話</th><th>プラン</th><th>タグ</th><th>養成講座</th><th /></tr></thead>
                  <tbody>{visibleUsers.map((user) => (
                    <tr key={user.id}>
                      <td><div className="person"><span className="person-avatar" aria-hidden="true">{(user.full_name || '?').slice(0, 1)}</span><div style={{ minWidth: 0 }}><strong>{user.full_name || '（未設定）'}</strong><div className="cell-sub">{user.email && !user.email.includes('@dummy.local') ? user.email : 'メール未登録'}</div></div></div></td>
                      <td className="num">{user.member_number}</td>
                      <td className="num">{user.phone || '—'}</td>
                      <td>{user.plan_id ? planName.get(user.plan_id) || '—' : <span className="subtle">未設定</span>}</td>
                      <td>{(user.tags || []).length ? (user.tags || []).map((tag) => <span key={tag} className={`tag${tag === 'ビジター' ? ' tag-brand' : ''}`}>{tag}</span>) : <span className="subtle">—</span>}{user.line_user_id && <span className="tag">LINE</span>}</td>
                      <td>{user.training_status && user.training_status !== '未受講' ? <span className={`status status-${user.training_status === '受講済' ? 'success' : 'info'}`}>{user.training_status}</span> : <span className="subtle">未受講</span>}</td>
                      <td className="cell-actions">
                        <button type="button" className="button button-small" onClick={() => openUserModal(user)}>詳細・編集</button>
                        {user.tags?.includes('ビジター') && <button type="button" className="button button-small" onClick={() => handleConvertVisitor(user)}>会員に切替</button>}
                        <button type="button" className="button button-small" disabled title="関連レコードを含む削除処理の安全性を検証中です">削除</button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table></div>
              ) : <div className="empty-state"><strong>該当する会員はいません</strong>検索条件を変更してください。</div>}
            </section>
          </>
        )}

        {tab === 'announcements' && (
          <>
            <div className="page-heading"><div><h1>お知らせ</h1><p>マイページに表示されるお知らせを管理します。対象タグが空の場合は全員に表示されます。</p></div></div>
            <section className="panel">
              {announcements.length ? (
                <div className="table-wrap"><table className="data-table">
                  <thead><tr><th>投稿日</th><th>タイトル</th><th>対象</th><th>対象人数</th><th>優先度</th><th /></tr></thead>
                  <tbody>{announcements.map((announcement) => {
                    const everyone = !announcement.target_tags || announcement.target_tags.length === 0;
                    const targetCount = everyone ? users.length : users.filter((user) => user.tags?.some((tag) => announcement.target_tags.includes(tag))).length;
                    return (
                      <tr key={announcement.id}>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>{format(new Date(announcement.created_at), 'yyyy/MM/dd')}</td>
                        <td style={{ maxWidth: 420 }}><strong>{announcement.title}</strong><div className="cell-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{announcement.content}</div>{announcement.link_url && <div className="cell-sub"><a className="link-button" href={announcement.link_url} target="_blank" rel="noopener noreferrer">リンク</a></div>}</td>
                        <td>{everyone ? <span className="tag">全員</span> : announcement.target_tags.map((tag) => <span key={tag} className="tag">{tag}</span>)}</td>
                        <td className="num">{targetCount}名</td>
                        <td className="num">{announcement.priority || 0}</td>
                        <td className="cell-actions">
                          <button type="button" className="button button-small" onClick={() => openAnnouncementModal(announcement)}>編集</button>
                          <button type="button" className="button button-small button-danger" onClick={() => handleAnnouncementDelete(announcement)}>削除</button>
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              ) : <div className="empty-state"><strong>お知らせはありません</strong>右上の「お知らせを作成」から投稿できます。</div>}
            </section>
          </>
        )}

        {tab === 'settings' && (
          <>
            <div className="page-heading"><div><h1>設定・同期</h1><p>Google Calendar からのレッスン取り込みと予約ルールの確認。</p></div></div>
            {contactNotice}{reviewNotice}
            <div className="stack">
              <section className="panel" id="calendar-sync">
                <div className="panel-header">
                  <div><h2>Google Calendar 同期</h2><p>カレンダーの予定をレッスンとして取り込みます（取り込みのみ・カレンダーへの書き込みはしません）。</p></div>
                  <button type="button" className="button button-primary" onClick={handleSync} disabled={syncLoading}><Icon name="refresh" size={16} />{syncLoading ? '同期中…' : '今すぐ同期'}</button>
                </div>
                {lastSync && <div className="panel-body" style={{ paddingBottom: 0 }}><p className={`form-message${lastSync.ok ? '' : ' is-error'}`}>{format(lastSync.at, 'HH:mm')} {lastSync.text}</p></div>}
                <div className="table-wrap"><table className="data-table">
                  <thead><tr><th>カレンダーへの入れ方</th><th>予定タイトルの書式</th><th>例</th><th>取り込み結果</th></tr></thead>
                  <tbody>
                    <tr><td>時間指定の予定</td><td><code className="inline">[レベル][講師][定員]タイトル</code></td><td><code className="inline">[★2][Tetsu][10]パワーヨガ</code></td><td>通常レッスン（★1=やさしい / ★2=中級、定員省略時5名）</td></tr>
                    <tr><td>時間指定の予定</td><td><code className="inline">[講師]タイトル</code>（タイトルに「養成講座」）</td><td><code className="inline">[Tetsu]RYT200養成講座</code></td><td>養成講座（表示のみ・Web予約不可）</td></tr>
                    <tr><td>終日の予定</td><td><code className="inline">[講師]タイトル</code></td><td><code className="inline">[Tetsu]パーソナル</code></td><td>パーソナル（日程調整の受付枠・定員1）</td></tr>
                  </tbody>
                </table></div>
                <div className="panel-footer muted" style={{ fontSize: 12 }}>Google 側で削除された予定は「開催中止」になります。予約の履歴は残り、予約者への通知は自動送信されません。予定のIDが変わった可能性がある場合や取得に異常がある場合は、中止にせず「要確認」と表示します。</div>
              </section>
              <section className="panel">
                <div className="panel-header"><div><h2>予約ルール</h2><p>現在 DB で適用されているルール（変更はマイグレーションで行います）</p></div></div>
                <div className="status-list">
                  <div className="status-item"><span>通常レッスンの予約・キャンセル締切</span><strong>開始1時間前</strong></div>
                  <div className="status-item"><span>パーソナル</span><strong>お問い合わせ制（キャンセル期限は運用決定待ち）</strong></div>
                  <div className="status-item"><span>管理者の例外操作（定員超過・締切後）</span><strong>確認のうえ実行・操作履歴に記録</strong></div>
                  <div className="status-item"><span>ビジター予約</span><strong>メール確認コード必須</strong></div>
                </div>
              </section>
            </div>
          </>
        )}
      </main>

      {selectedLesson && (
        <Modal
          wide
          title={selectedLesson.title}
          description={`${dateTimeOf(selectedLesson.start_time)}〜${timeOf(selectedLesson.end_time)} ・ ${selectedLesson.instructor_name || '講師未定'}`}
          onClose={() => setSelectedLesson(null)}
        >
          <div className="lesson-detail-summary">
            <div><span>定員</span><strong>{capacityOf(selectedLesson)}名</strong></div>
            <div><span>予約者</span><strong>{selectedLesson.reservations.length}名</strong></div>
            <div><span>出席済み</span><strong>{selectedLesson.reservations.filter((reservation) => reservation.status === 'attended').length}名</strong></div>
            <div><span>状態</span><strong><span className={`status status-${lessonState(selectedLesson).tone}`}>{lessonState(selectedLesson).label}</span></strong></div>
          </div>
          <div>
            <div className="section-title">予約者一覧（{selectedLesson.reservations.length}名）</div>
            {selectedLesson.type === 'cancelled' && <p className="notice"><Icon name="info" size={16} /><span>このレッスンは開催中止です。通知は自動送信されないため、予約者へ直接ご連絡ください。</span></p>}
            <div className="panel">
              {selectedLesson.reservations.length ? (
                <div className="row-list">{selectedLesson.reservations.map((reservation) => {
                  const name = reservation.profiles?.full_name || '（削除されたユーザー）';
                  const visitor = reservation.profiles?.tags?.includes('ビジター');
                  const attended = reservation.status === 'attended';
                  return (
                    <div key={reservation.id} className="list-row attendance-row">
                      <span className={`attend-dot${attended ? ' is-on' : ''}`} aria-hidden="true" />
                      <div className="grow"><div className="title">{name}</div><div className="meta"><span>会員番号 {reservation.profiles?.member_number ?? '—'}</span><span>{visitor ? 'ビジター' : '会員'}</span>{selectedLesson.type === 'cancelled' && <span>{contactOf(reservation)}</span>}</div></div>
                      <span className={`status status-${attended ? 'success' : selectedLesson.type === 'cancelled' ? 'danger' : 'neutral'}`}>{attended ? '出席済み' : selectedLesson.type === 'cancelled' ? '要連絡' : '予約済み'}</span>
                      <button type="button" className={`button button-small${attended ? ' attendance-cancel' : ' button-primary'}`}
                        disabled={attendanceBusyId === reservation.id || (selectedLesson.type === 'cancelled' && !attended)}
                        onClick={() => handleAttendance(reservation)}>{attendanceBusyId === reservation.id ? '更新中…' : attended ? '出席取消' : '出席にする'}</button>
                      <button type="button" className="button button-small button-danger" disabled={attendanceBusyId === reservation.id} onClick={() => handleReservationCancel(reservation.id, name)}>予約取消</button>
                    </div>
                  );
                })}</div>
              ) : <div className="empty-state">予約はありません</div>}
            </div>
          </div>
          {selectedLesson.type !== 'cancelled' && <div className="subtle-box">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 13 }}>予約を追加</strong>
              <div className="segmented" role="group" aria-label="追加方法">
                <button type="button" className="segment" aria-pressed={reserveMode === 'member'} onClick={() => setReserveMode('member')}>登録済み会員</button>
                <button type="button" className="segment" aria-pressed={reserveMode === 'guest'} onClick={() => setReserveMode('guest')}>新規ゲスト</button>
              </div>
            </div>
            {reserveMode === 'member' ? (
              <div className="form-grid">
                <input className="input" placeholder="氏名・会員番号・電話で絞り込み" aria-label="会員を絞り込み" value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} />
                <div className="row">
                  <select className="select" aria-label="会員を選択" value={selectedUserIdToReserve} onChange={(e) => setSelectedUserIdToReserve(e.target.value)}>
                    <option value="">会員を選択…（{memberOptions.length}件）</option>
                    {memberOptions.map((user) => <option key={user.id} value={user.id}>{user.member_number}: {user.full_name || '（未設定）'}{user.phone ? ` (${user.phone})` : ''}</option>)}
                  </select>
                  <button type="button" className="button button-primary" onClick={handleManualReserve} disabled={!selectedUserIdToReserve || loading}>追加</button>
                </div>
              </div>
            ) : (
              <div className="form-grid">
                <div className="form-grid-2">
                  <label className="field"><span>お名前（必須）</span><input className="input" value={guestFormData.full_name} onChange={(e) => setGuestFormData({ ...guestFormData, full_name: e.target.value })} /></label>
                  <label className="field"><span>電話番号</span><input className="input" type="tel" value={guestFormData.phone} onChange={(e) => setGuestFormData({ ...guestFormData, phone: e.target.value })} /></label>
                </div>
                <label className="field"><span>メール（任意）</span><input className="input" type="email" value={guestFormData.email} onChange={(e) => setGuestFormData({ ...guestFormData, email: e.target.value })} /></label>
                <div className="row"><small className="muted spacer">「ゲスト」タグ付きの会員として登録し、予約を確定します。</small><button type="button" className="button button-primary" onClick={handleManualReserve} disabled={!guestFormData.full_name || loading}>登録して予約</button></div>
              </div>
            )}
            <small className="muted">満員・締切後の場合は確認のうえ、管理者の例外操作として追加できます（操作履歴に記録）。</small>
          </div>}
        </Modal>
      )}

      {userModalOpen && (
        <Modal
          title={editingUser ? `${editingUser.full_name || '会員'} の詳細・編集` : '会員を追加'}
          description={editingUser ? `会員番号 ${editingUser.member_number} ・ 登録 ${format(new Date(editingUser.created_at), 'yyyy/MM/dd')}` : undefined}
          onClose={() => { setUserModalOpen(false); setCreatedPassword(''); }}
          footer={createdPassword ? (
            <button type="button" className="button button-dark" onClick={() => { setUserModalOpen(false); setCreatedPassword(''); }}>閉じる</button>
          ) : (
            <>
              {editingUser?.tags?.includes('ビジター') && <button type="button" className="button" style={{ marginRight: 'auto' }} onClick={() => handleConvertVisitor(editingUser)}>正式会員に切替</button>}
              <button type="button" className="button" onClick={() => setUserModalOpen(false)}>キャンセル</button>
              <button type="submit" form="user-form" className="button button-primary" disabled={loading}>{loading ? '処理中…' : editingUser ? '更新する' : '登録する'}</button>
            </>
          )}
        >
          {createdPassword ? (
            <div className="subtle-box">
              <strong>会員を登録しました</strong>
              <span className="muted">以下の仮パスワードを会員に伝えてください（この画面を閉じると再表示できません）。</span>
              <code className="inline" style={{ fontSize: 16, padding: '8px 10px', userSelect: 'all' }}>{createdPassword}</code>
            </div>
          ) : (
            <form id="user-form" className="form-grid" onSubmit={handleUserSubmit}>
              <label className="field"><span>お名前（必須）</span><input className="input" required value={userFormData.full_name} onChange={(e) => setUserFormData({ ...userFormData, full_name: e.target.value })} /></label>
              <div className="form-grid-2">
                <label className="field"><span>メール</span><input className="input" type="email" placeholder="未入力の場合は自動生成" value={userFormData.email.includes('@dummy.local') ? '' : userFormData.email} onChange={(e) => setUserFormData({ ...userFormData, email: e.target.value })} /></label>
                <label className="field"><span>電話番号</span><input className="input" type="tel" placeholder="090-1234-5678" value={userFormData.phone} onChange={(e) => setUserFormData({ ...userFormData, phone: e.target.value })} /></label>
              </div>
              <div className="form-grid-2">
                <label className="field"><span>プラン</span><select className="select" value={userFormData.plan_id} onChange={(e) => setUserFormData({ ...userFormData, plan_id: e.target.value })}><option value="">未設定</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>
                <label className="field"><span>養成講座</span><select className="select" value={userFormData.training_status} onChange={(e) => setUserFormData({ ...userFormData, training_status: e.target.value })}><option value="未受講">未受講</option><option value="受講中">受講中</option><option value="受講済">受講済</option></select></label>
              </div>
              <label className="field"><span>タグ（カンマ区切り）</span><input className="input" placeholder="例: 体験, キャンペーン" value={userFormData.tags} onChange={(e) => setUserFormData({ ...userFormData, tags: e.target.value })} /><small>「ビジター」タグは「正式会員に切替」で外せます（他のタグは保持）。</small></label>
              {editingUser && (
                <div>
                  <div className="section-title">今後の予約</div>
                  <div className="panel">{upcomingFor(editingUser.id).length ? (
                    <div className="row-list">{upcomingFor(editingUser.id).map((lesson) => (
                      <div key={lesson.id} className="list-row"><span className="num muted" style={{ width: 96 }}>{dateTimeOf(lesson.start_time)}</span><span className="grow">{lesson.title}</span>{lesson.type === 'cancelled' && <span className="status status-danger">開催中止</span>}</div>
                    ))}</div>
                  ) : <div className="empty-state" style={{ padding: 16 }}>今後の予約はありません</div>}</div>
                </div>
              )}
            </form>
          )}
        </Modal>
      )}

      {announcementModalOpen && (
        <Modal
          title={editingAnnouncementId ? 'お知らせを編集' : 'お知らせを作成'}
          onClose={() => setAnnouncementModalOpen(false)}
          footer={<>
            <button type="button" className="button" onClick={() => setAnnouncementModalOpen(false)}>キャンセル</button>
            <button type="submit" form="announcement-form" className="button button-primary" disabled={loading}>{loading ? '処理中…' : editingAnnouncementId ? '更新する' : '投稿する'}</button>
          </>}
        >
          <form id="announcement-form" className="form-grid" onSubmit={handleAnnouncementSubmit}>
            <label className="field"><span>タイトル（必須）</span><input className="input" required placeholder="例: 年末年始の営業について" value={announcementForm.title} onChange={(e) => setAnnouncementForm({ ...announcementForm, title: e.target.value })} /></label>
            <label className="field"><span>本文（必須）</span><textarea className="textarea" required rows={6} value={announcementForm.content} onChange={(e) => setAnnouncementForm({ ...announcementForm, content: e.target.value })} /></label>
            <label className="field"><span>リンクURL（任意）</span><input className="input" type="url" placeholder="https://example.com/campaign" value={announcementForm.link_url} onChange={(e) => setAnnouncementForm({ ...announcementForm, link_url: e.target.value })} /></label>
            <div className="form-grid-2">
              <label className="field"><span>対象タグ（カンマ区切り）</span><input className="input" placeholder="空欄なら全員" value={announcementForm.target_tags} onChange={(e) => setAnnouncementForm({ ...announcementForm, target_tags: e.target.value })} /></label>
              <label className="field"><span>優先度（大きいほど上に表示）</span><input className="input" type="number" value={announcementForm.priority} onChange={(e) => setAnnouncementForm({ ...announcementForm, priority: Number(e.target.value) })} /></label>
            </div>
          </form>
        </Modal>
      )}

      <Toast toast={toast} />
    </>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="loading-state">読み込み中…</div>}>
      <AdminContent />
    </Suspense>
  );
}
