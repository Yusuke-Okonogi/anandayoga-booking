import { AdminSidebar, AdminTopbar, MobileAdminBar } from '@/app/components/ui/AdminNav';

const todayLessons = [
  { time: '10:00', title: '朝のリフレッシュヨガ', teacher: 'Mika', booked: '9 / 15', label: '受付中', tone: 'success' },
  { time: '13:30', title: '姿勢を整えるベーシック', teacher: 'Akiko', booked: '12 / 12', label: '満員', tone: 'danger' },
  { time: '18:30', title: 'ヴィンヤサフロー', teacher: 'Yuki', booked: '10 / 12', label: '残り2', tone: 'warning' },
];
const metrics = [['本日の予約数', '31'], ['本日のレッスン', '3'], ['登録会員数', '128'], ['今月の出席率', '92%']];

export default function AdminPreviewPage() {
  return (
    <div className="admin-shell">
      <AdminSidebar mode="preview" current="admin" />
      <div className="admin-content">
        <MobileAdminBar mode="preview" current="admin" />
        <AdminTopbar title="ダッシュボード" />
        <main id="preview-main" className="admin-main">
          <div className="page-heading"><div><h1>ダッシュボード</h1><p>サンプルデータによる画面構成の確認用です。</p></div></div>
          <section className="metric-grid">
            {metrics.map(([label, value]) => <div key={label} className="metric"><div className="metric-label">{label}</div><div className="metric-value">{value}</div></div>)}
          </section>
          <div className="admin-grid">
            <section className="panel">
              <div className="panel-header"><h2>本日のレッスン</h2></div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>時間</th><th>レッスン</th><th>講師</th><th>予約 / 定員</th><th>状態</th></tr></thead>
                  <tbody>{todayLessons.map((lesson) => <tr key={lesson.time}><td><strong>{lesson.time}</strong></td><td>{lesson.title}</td><td>{lesson.teacher}</td><td>{lesson.booked}</td><td><span className={'status status-' + lesson.tone}>{lesson.label}</span></td></tr>)}</tbody>
                </table>
              </div>
            </section>
            <aside className="panel">
              <div className="panel-header"><h2>運営ステータス</h2></div>
              <div className="status-list">
                <div className="status-item"><span>本日の出席</span><strong>12 / 31名</strong></div>
                <div className="status-item"><span>Google Calendar 同期</span><span className="status status-neutral">手動同期</span></div>
              </div>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
