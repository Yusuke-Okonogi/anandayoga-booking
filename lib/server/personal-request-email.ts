import { escapeHtml } from '../shared/security-utils.ts';

type PersonalRequestEmail = {
  userName: string;
  lessonStart: string;
  time1: string;
  time2: string | null;
  remarks: string | null;
};

export function personalRequestEmail({ userName, lessonStart, time1, time2, remarks }: PersonalRequestEmail) {
  const date = new Date(lessonStart).toLocaleDateString('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric',
  });
  const text = `${userName}様

この度は、Ananda Yogaのパーソナルレッスンに予約リクエストをいただき、誠にありがとうございます。

以下の内容で予約リクエストを受け付けいたしました。

━━━━━━━━━━━━━━
■ ご予約リクエスト内容

お名前：${userName}様
レッスン：パーソナル
第一希望：${date} ${time1}
第二希望：${time2 ? `${date} ${time2}` : 'なし'}
備考：${remarks || 'なし'}
━━━━━━━━━━━━━━

ご希望の日時を確認のうえ、担当者より追ってご連絡させていただきます。

なお、現時点ではご予約は確定しておりませんので、今しばらくお待ちくださいますようお願いいたします。

お会いできることを楽しみにしております。

Ananda Yoga

※こちらのメールは、予約リクエストの送信に伴い自動配信されております。`;

  return {
    subject: '【Ananda Yoga】パーソナル予約リクエスト受付のお知らせ',
    text,
    html: `<div style="font-family: sans-serif; color: #333; line-height: 1.6;">${escapeHtml(text).replaceAll('\n', '<br>')}</div>`,
  };
}
