import Link from 'next/link';
import { LegalDocument, LegalList, LegalSection, LEGAL_ADDRESS, LEGAL_OPERATOR, MailLink } from '@/app/components/LegalDocument';

export default function PrivacyPolicyPage() {
  return (
    <LegalDocument
      title="プライバシーポリシー"
      lead={<p>{LEGAL_OPERATOR}（以下「当社」）は、当社のウェルネス事業であるアナンダヨガ（以下「当スタジオ」）のウェブサイト、オンライン予約システムおよびスタジオでのレッスン・講座（以下あわせて「本サービス」）において取得するお客さまの個人情報を、個人情報の保護に関する法律その他の関係法令を遵守し、以下のとおり適切に取り扱います。</p>}
      enacted={'制定日：2026年12月22日'}
    >
      <LegalSection no={1} title="取得する個人情報">
        <p>当社は、本サービスのご利用にあたり、次の情報を取得します。</p>
        <LegalList items={[
          '会員登録時：お名前、メールアドレス、パスワード（パスワードは暗号化して保管し、当社も内容を知ることはできません）',
          'ビジター予約時：お名前、メールアドレス、電話番号（任意）、メールアドレス確認のための確認コードの送受信記録',
          'ご予約・ご利用時：予約・キャンセル・受講の履歴、パーソナルレッスンのご希望日時・ご要望',
          'お問い合わせ時：お名前、メールアドレス、お問い合わせの内容',
          'スタジオでのご入会・ご受講時：同意書や入会申込書にご記入いただく情報、お支払いに関する情報',
          'ウェブサイトのご利用時：Cookie等を用いたアクセス情報（閲覧ページ、ご利用環境、IPアドレス等）',
        ]} />
      </LegalSection>

      <LegalSection no={2} title="利用目的">
        <p>取得した個人情報は、次の目的の範囲内で利用します。</p>
        <LegalList items={[
          'レッスン・講座の予約受付、予約内容の確認・変更・キャンセルの手続き',
          'ご本人確認、会員アカウントの管理',
          '予約確認・キャンセル完了・レッスンの休講や変更などのご連絡',
          'お問い合わせ、パーソナルレッスンのリクエストへの回答',
          '受講状況の管理、月会費・受講料等のお支払いの管理',
          'レッスンや講座、イベント等のご案内',
          '不正な利用の防止、本サービスの安全な運営',
          'ウェブサイトの利用状況の分析と、本サービスの改善',
        ]} />
      </LegalSection>

      <LegalSection no={3} title="第三者への提供">
        <p>当社は、次の場合を除き、ご本人の同意なく個人情報を第三者に提供しません。</p>
        <LegalList items={[
          '法令に基づく場合',
          '人の生命、身体または財産の保護のために必要があり、ご本人の同意を得ることが困難な場合',
          '国の機関もしくは地方公共団体またはその委託を受けた者が法令の定める事務を遂行することに協力する必要がある場合',
          '次項に定める業務委託に伴って提供する場合',
        ]} />
      </LegalSection>

      <LegalSection no={4} title="業務委託・外部サービスの利用">
        <p>当社は、利用目的の達成に必要な範囲で、個人情報の取扱いを外部の事業者に委託することがあります。この場合、委託先を適切に選定し、必要かつ適切な監督を行います。</p>
        <p>本サービスでは、ウェブサイトのホスティング、データベース、メール配信、カレンダー管理のために、外部事業者のクラウドサービスを利用しています。これらには米国等の外国に所在する事業者のサービスが含まれ、お客さまの情報が外国のサーバーに保管される場合があります。</p>
      </LegalSection>

      <LegalSection no={5} title="アクセス解析ツール（Google アナリティクス）">
        <p>当ウェブサイトでは、利用状況を把握するために Google LLC の「Google アナリティクス」を利用しています。Google アナリティクスは Cookie を使用してアクセス情報を収集しますが、お名前やメールアドレスなど個人を特定する情報は含まれません。収集された情報は Google 社のプライバシーポリシーに基づいて管理されます。</p>
        <p>
          Cookie はブラウザの設定で無効にできます。また、
          <a href="https://tools.google.com/dlpage/gaoptout?hl=ja" target="_blank" rel="noopener noreferrer" className="text-[#EEA51A] hover:underline">Google アナリティクス オプトアウト アドオン</a>
          を利用して収集を停止することもできます。詳しくは
          <a href="https://policies.google.com/technologies/partner-sites?hl=ja" target="_blank" rel="noopener noreferrer" className="text-[#EEA51A] hover:underline">Google のサービスを使用するサイトやアプリから収集した情報の Google による使用</a>
          をご覧ください。
        </p>
        <p>また、ログイン状態の保持など本サービスの機能のために、ブラウザの保存領域（Cookie、ローカルストレージ）を利用します。</p>
      </LegalSection>

      <LegalSection no={6} title="安全管理措置">
        <p>当社は、個人情報の漏えい、滅失またはき損の防止その他の安全管理のため、次の措置を講じています。</p>
        <LegalList items={[
          '個人情報の取扱いに関する規律の整備と、取扱者への教育',
          '個人情報を取り扱う担当者と、閲覧できる情報の範囲の限定',
          '予約システムへのアクセス制御、通信の暗号化、パスワードの暗号化保管',
          '委託先の選定と、委託先における安全管理の確認',
          '外国にあるクラウドサービスを利用する際の、その国の個人情報保護に関する制度の把握',
        ]} />
      </LegalSection>

      <LegalSection no={7} title="保管期間">
        <p>個人情報は、利用目的の達成に必要な期間保管し、不要となった情報は適切な方法で削除または廃棄します。退会や登録情報の削除をご希望の場合は、お問い合わせ窓口までご連絡ください。</p>
      </LegalSection>

      <LegalSection no={8} title="開示・訂正・利用停止等のご請求">
        <p>ご本人から、保有個人データの利用目的の通知、開示、内容の訂正・追加・削除、利用の停止・消去、第三者提供の停止、または第三者提供記録の開示のご請求があった場合は、ご本人であることを確認のうえ、法令に従い遅滞なく対応します。ご請求はお問い合わせ窓口までメールでご連絡ください。</p>
      </LegalSection>

      <LegalSection no={9} title="本ポリシーの変更">
        <p>当社は、法令の改正や本サービスの変更に応じて、本ポリシーを変更することがあります。変更後の内容は、当ウェブサイトに掲載した時点から効力を生じます。</p>
      </LegalSection>

      <LegalSection title="お問い合わせ窓口">
        <p>個人情報の取扱いに関するお問い合わせ・ご請求は、下記までご連絡ください。</p>
        <div className="bg-[#FDFBF7] p-6 rounded-xl border border-stone-100 text-stone-700 shadow-sm space-y-1">
          <p className="font-bold text-lg mb-2">{LEGAL_OPERATOR}（アナンダヨガ）</p>
          <p>{LEGAL_ADDRESS}</p>
          <p>メール：<MailLink /></p>
        </div>
        <p className="text-sm text-stone-500">ウェブサイトのご利用条件、免責事項、著作権については<Link href="/terms" className="text-[#EEA51A] hover:underline">利用規約</Link>をご覧ください。</p>
      </LegalSection>
    </LegalDocument>
  );
}
