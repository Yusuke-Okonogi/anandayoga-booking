'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { blockedByMaintenance } from '@/lib/client/maintenance';

type Preview = {
  lesson_title: string;
  instructor_name: string | null;
  start_time: string;
  cancel_deadline: string;
  reservation_status: 'confirmed' | 'attended' | 'cancelled';
  token_used: boolean;
  token_expired: boolean;
  server_now: string;
};

const fmt = (value: string) => new Date(value).toLocaleString('ja-JP', {
  timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit',
});

async function call(token: string, action: 'preview' | 'cancel') {
  const res = await fetch('/api/visitor/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, action }),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export default function VisitorCancelPage() {
  // The token lives in the fragment (#token=...), which is never sent to the
  // server or to other sites as a referrer. Read once on the client.
  const [token] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.hash.slice(1)).get('token'));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Remove the token from the address bar / history once it has been read.
    window.history.replaceState(null, '', window.location.pathname);
    const load = token ? call(token, 'preview') : Promise.resolve({ ok: false, data: {} as Record<string, string> });
    load.then(({ ok, data }) => {
      if (!ok) { setMessage(data.error || 'キャンセル用リンクが無効です。'); return; }
      setPreview(data);
      setOffsetMs(new Date(data.server_now).getTime() - Date.now());
    });
  }, [token]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const serverNow = now + offsetMs;
  const closed = preview ? serverNow > new Date(preview.cancel_deadline).getTime() : true;
  const blocked = !preview || preview.token_used || preview.token_expired || preview.reservation_status !== 'confirmed' || closed;

  const handleCancel = async () => {
    if (blockedByMaintenance()) return;
    if (!token || blocked) return;
    if (!confirm(`「${preview!.lesson_title}」の予約をキャンセルしますか？`)) return;
    setBusy(true);
    const { ok, data } = await call(token, 'cancel');
    setBusy(false);
    if (ok) { setDone(true); setMessage('予約をキャンセルしました。確認メールをお送りしました。'); }
    else setMessage(data.error || 'キャンセルに失敗しました。');
  };

  let reason: string | null = null;
  if (preview && !done) {
    if (preview.reservation_status === 'cancelled') reason = 'この予約はすでにキャンセルされています。';
    else if (preview.reservation_status === 'attended') reason = '受付済みの予約はキャンセルできません。';
    else if (preview.token_used) reason = 'このキャンセル用リンクはすでに使用されています。';
    else if (preview.token_expired || closed) reason = 'キャンセル受付時間を過ぎています。スタジオへ直接ご連絡ください。';
  }

  return (
    <main className="auth-wrap">
      <section className="panel auth-card" aria-labelledby="cancel-title">
        <div className="form-grid">
          <div>
            <h1 id="cancel-title">ご予約のキャンセル</h1>
            <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
              通常レッスンは開始1時間前までこのページからキャンセルできます。期限を過ぎた場合や、パーソナルレッスンのご変更はスタジオへ直接ご連絡ください。
            </p>
          </div>
          {preview && (
            <div className="detail-facts" style={{ borderTop: 0, paddingTop: 0 }}>
              <strong style={{ fontSize: 16 }}>{preview.lesson_title}</strong>
              <div className="fact"><span>日時</span><strong>{fmt(preview.start_time)}</strong></div>
              {preview.instructor_name && <div className="fact"><span>担当</span><strong>{preview.instructor_name}</strong></div>}
              <div className="fact"><span>キャンセル期限</span><strong>{fmt(preview.cancel_deadline)}</strong></div>
            </div>
          )}
          {message && <div className={`form-message${done ? '' : ' is-error'}`} role={done ? 'status' : 'alert'}>{message}</div>}
          {reason && !message && <div className="form-message is-error" role="alert">{reason}</div>}
          {preview && !done && (
            <button type="button" className="button button-danger button-large button-block" onClick={handleCancel} disabled={blocked || busy}>
              {busy ? '処理中…' : blocked ? 'キャンセルできません' : '予約をキャンセルする'}
            </button>
          )}
          <Link href="/booking" className="link-button" style={{ justifySelf: 'center', fontSize: 13 }}>予約カレンダーへ戻る</Link>
        </div>
      </section>
    </main>
  );
}
