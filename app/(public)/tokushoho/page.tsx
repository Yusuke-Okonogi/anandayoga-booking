import type { ReactNode } from 'react';
import Link from 'next/link';
import { LegalDocument, LEGAL_ADDRESS, LEGAL_OPERATOR, MailLink } from '@/app/components/LegalDocument';

const DISCLOSE_ON_REQUEST = 'ご請求があった場合は、遅滞なく電子メールにて開示いたします。';

const ROWS: [string, ReactNode][] = [
  ['販売事業者', `${LEGAL_OPERATOR}（アナンダヨガ）`],
  ['運営責任者', DISCLOSE_ON_REQUEST],
  ['所在地', LEGAL_ADDRESS],
  ['電話番号', DISCLOSE_ON_REQUEST],
  ['メールアドレス', <MailLink key="mail" />],
  ['販売価格', <>各レッスン・会員コース・回数券・パーソナルレッスンの料金は<Link href="/#price" className="text-[#EEA51A] hover:underline">料金表</Link>、ヨガ指導者養成講座の受講料は<Link href="/program" className="text-[#EEA51A] hover:underline">養成講座のページ</Link>に表示しています（税込価格を併記）。</>],
  ['販売価格以外の必要料金', 'お振込みの場合の振込手数料、ウェブサイトの閲覧・ご予約にかかるインターネット接続料金・通信料金は、お客さまのご負担となります。'],
  ['お支払い方法', <ul key="pay" className="list-disc pl-5 space-y-1"><li>レッスン料・回数券・パーソナルレッスン：スタジオでのお支払い</li><li>月会費：クレジットカードまたは口座振替（ご入会時にスタジオでお手続き）</li><li>ヨガ指導者養成講座：現金または銀行振込（分割払いのご相談可）</li></ul>],
  ['お支払い時期', <ul key="when" className="list-disc pl-5 space-y-1"><li>レッスン料・回数券・パーソナルレッスン：ご受講時（回数券はご購入時）</li><li>月会費：ご入会時に2ヶ月分、以降は所定の引落日</li><li>ヨガ指導者養成講座：お申込み時にご案内する期日まで</li></ul>],
  ['役務の提供時期', 'ご予約いただいた日時にスタジオでレッスンを提供します。ヨガ指導者養成講座は、各コースの開催日程に従って提供します。'],
  ['キャンセル・変更', <>通常クラスは各レッスンの開始1時間前まで、本サービスからキャンセルできます。パーソナルレッスンのキャンセル・変更は、前々日までにスタジオへご連絡ください。詳しくは<Link href="/terms" className="text-[#EEA51A] hover:underline">利用規約</Link>をご覧ください。</>],
  ['返金について', 'レッスンという役務の性質上、ご受講後の返金はいたしかねます。回数券には有効期限があります。会員コースの退会や、ヨガ指導者養成講座のお支払い済み受講料の取扱いは、ご入会・お申込みの際にお渡しする規約によります。ご不明な点はお問い合わせください。'],
];

export default function TokushohoPage() {
  return (
    <LegalDocument title="特定商取引法に基づく表記">
      <dl className="divide-y divide-stone-200 border-y border-stone-200">
        {ROWS.map(([label, value]) => (
          <div key={label} className="grid gap-1 py-4 sm:grid-cols-[11rem_1fr] sm:gap-6">
            <dt className="font-bold text-stone-800">{label}</dt>
            <dd className="text-stone-600">{value}</dd>
          </div>
        ))}
      </dl>
    </LegalDocument>
  );
}
