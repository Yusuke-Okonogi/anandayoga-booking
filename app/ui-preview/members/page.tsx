import { AdminSidebar, AdminTopbar, MobileAdminBar } from '@/app/components/ui/AdminNav';
import { Icon } from '@/app/components/ui/Icons';

const members = [
  { no: '10042', name: '山田 花子', email: 'hanako@example.com', plan: '月4回', tags: ['朝クラス'] },
  { no: '10038', name: '佐藤 美咲', email: 'misaki@example.com', plan: '通い放題', tags: [] as string[] },
  { no: '10084', name: '鈴木 真由', email: 'mayu@example.com', plan: '未設定', tags: ['ビジター'] },
];

export default function MembersPreviewPage() {
  return (
    <div className="admin-shell">
      <AdminSidebar mode="preview" current="members" />
      <div className="admin-content">
        <MobileAdminBar mode="preview" current="members" />
        <AdminTopbar title="会員"><button className="button button-small button-primary" type="button"><Icon name="plus" size={16} />会員を追加</button></AdminTopbar>
        <main id="preview-main" className="admin-main">
          <div className="page-heading"><div><h1>会員</h1><p>サンプルデータによる画面構成の確認用です。</p></div></div>
          <section className="panel">
            <div className="table-toolbar">
              <label className="search"><Icon name="search" size={16} /><input className="input" aria-label="会員を検索" placeholder="氏名・メール・電話・会員番号で検索" /></label>
              <select className="select" aria-label="タグ"><option>すべてのタグ</option></select>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>会員</th><th>会員番号</th><th>プラン</th><th>タグ</th><th /></tr></thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.no}>
                      <td><div className="person"><span className="person-avatar">{member.name.slice(0, 1)}</span><div><strong>{member.name}</strong><div className="cell-sub">{member.email}</div></div></div></td>
                      <td>{member.no}</td>
                      <td>{member.plan}</td>
                      <td>{member.tags.map((tag) => <span key={tag} className="tag">{tag}</span>)}</td>
                      <td className="cell-actions"><button className="button button-small" type="button">詳細・編集</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
