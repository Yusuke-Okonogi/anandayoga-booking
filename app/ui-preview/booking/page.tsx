import { PublicHeader } from '@/app/components/ui/PublicHeader';
import { Icon } from '@/app/components/ui/Icons';

const lessons = [
  { time: '10:00', end: '11:15', name: '朝のリフレッシュヨガ', instructor: 'Mika', level: 'オールレベル', label: '空席あり（残り6）', tone: 'success', action: '予約する' },
  { time: '13:30', end: '14:45', name: '姿勢を整えるベーシック', instructor: 'Akiko', level: 'やさしい', label: '予約済み', tone: 'success', action: '' },
  { time: '18:30', end: '19:45', name: 'ヴィンヤサフロー', instructor: 'Yuki', level: '中級', label: '残り2席', tone: 'warning', action: '予約する' },
];
const previewLinks = { booking: '/ui-preview/booking', mypage: '/ui-preview/booking', admin: '/ui-preview/admin', login: '/ui-preview/booking' };
const days = ['月 16', '火 17', '水 18', '木 19', '金 20', '土 21', '日 22'];

export default function BookingPreviewPage() {
  return (
    <>
      <PublicHeader current="/ui-preview/booking" account={{ name: 'サンプル 会員', isAdmin: true }} links={previewLinks} />
      <main id="preview-main" className="app-main">
        <div className="page-heading"><div><h1>レッスン予約</h1><p>日付を選んで、参加したいクラスを予約できます。</p></div></div>
        <div className="toolbar">
          <div className="date-nav">
            <button className="icon-button" type="button" aria-label="前へ"><Icon name="arrow" /></button>
            <div className="date-label">2026年11月16日 — 22日</div>
            <button className="icon-button" type="button" aria-label="次へ"><Icon name="arrow-right" /></button>
          </div>
          <div className="segmented">
            <button className="segment" type="button" aria-pressed="false">日</button>
            <button className="segment" type="button" aria-pressed="true">週</button>
            <button className="segment" type="button" aria-pressed="false">月</button>
          </div>
        </div>
        <div className="booking-layout">
          <section className="panel">
            <div className="week-strip">
              {days.map((day, index) => {
                const [dow, date] = day.split(' ');
                return <button type="button" key={day} className={index === 2 ? 'day-cell is-selected' : 'day-cell'}><span className="dow">{dow}</span><span className="date">{date}</span><span className="count">3件</span></button>;
              })}
            </div>
            <div className="panel-header"><div><h2>11月18日(水)のレッスン</h2><p>3件</p></div></div>
            {lessons.map((lesson, index) => (
              <div className={index === 0 ? 'lesson-row is-selected' : 'lesson-row'} key={lesson.time}>
                <div className="lesson-time">{lesson.time}<span>{lesson.end}まで</span></div>
                <div>
                  <h3 className="lesson-name">{lesson.name}</h3>
                  <div className="lesson-meta"><span>講師 {lesson.instructor}</span><span>{lesson.level}</span><span className={'status status-' + lesson.tone}>{lesson.label}</span></div>
                </div>
                <div className="lesson-actions">{lesson.action && <button className="button button-small button-primary" type="button">{lesson.action}</button>}</div>
              </div>
            ))}
          </section>
          <aside className="panel detail-panel">
            <div className="detail-body">
              <div><span className="status status-success">空席あり（残り6）</span></div>
              <h2>朝のリフレッシュヨガ</h2>
              <div className="detail-facts">
                <div className="fact"><span>日時</span><strong>11月18日(水) 10:00–11:15</strong></div>
                <div className="fact"><span>講師</span><strong>Mika</strong></div>
                <div className="fact"><span>レベル</span><strong>オールレベル</strong></div>
              </div>
              <button className="button button-primary button-large button-block" type="button">このレッスンを予約する</button>
            </div>
          </aside>
        </div>
      </main>
    </>
  );
}
