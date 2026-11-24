# Phase 1.5：ビジター本人確認・キャンセルリンク

2026-11-17 ローカル環境のみで実施。クラウドSupabaseには適用していない。

## migration

`202611170005_phase15_visitor_verification.sql`（Phase 1の後に適用）

- `visitor_verifications`：確認コードのHMAC、試行回数、送信回数、有効期限、確認日時、消費日時
- `visitor_cancel_tokens`：キャンセル用トークンのSHA-256、対象の予約（1件）、有効期限、使用日時
- 両テーブルともRLSを有効にしている。anonとauthenticatedには権限を一切与えず、service_roleはSELECTだけ（書き込みはRPC経由）。
- 締切は`lesson_booking_deadline()`と`lesson_cancel_deadline()`にまとめた。lessonsの計算列`booking_deadline`・`cancel_deadline`と、`server_now()`を追加した。予約とキャンセルのRPCも同じ関数で判定する。
- Phase 1の`visitor_reserve_lesson`（確認なしでビジター予約できるRPC）は削除した。

## API

| エンドポイント | 内容 |
|---|---|
| `POST /api/visitor/verification` | 入力をサーバー側で検証し、確認コードを発行してメールで送る。アカウントは作成しない |
| `POST /api/visitor/verification/resend` | コードを再送する。送信先はステップ1で登録したアドレスに固定 |
| `POST /api/visitor/verification/confirm` | コードを照合し、成功したらアカウントを作成または再利用し、`visitor_reserve_verified`で予約する |
| `POST /api/visitor/cancel` `{action: 'preview'}` | キャンセル用リンクの内容を表示する（状態は変えない） |
| `POST /api/visitor/cancel` `{action: 'cancel'}` | 1回だけ使えるキャンセル |
| `POST /api/visitor-reserve` | 410（旧方式は廃止） |
| 画面 `/visitor/cancel#token=…` | キャンセル用ページ。トークンはURLのフラグメントにあり、サーバーやリンク先へは送られない。読み込み後にアドレスバーから消す |

## 本人確認の流れ

1. 氏名、メール、電話、レッスンをサーバー側で検証する（形式、制御文字、長さ）。
2. 会員として登録済みのアドレスなら409（`action: 'login'`）を返し、ログインを案内する。コードは送らず、何も保存しない。
3. 6桁のコードをCSPRNGで生成する。保存するのは`HMAC-SHA256(VISITOR_CODE_SECRET, "<verificationId>:<code>")`だけ。
4. 制限
   - コードの有効期限：10分
   - 試行回数：1件の確認手続きにつき5回まで。再送しても回数はリセットしない
   - 再送：3回まで、60秒間隔
   - 確認手続きの開始：同じアドレスにつき1時間に3回まで
   - IPアドレスごとのレート制限
5. 照合に成功したら、ここで初めてアカウントを作成する（または既存のビジター専用アカウントを再利用する）。氏名・メール・電話は、ステップ1で保存した値を使う。照合リクエストの本文に含まれる値は使わない。
6. `visitor_reserve_verified`がレッスン行をロックしてPhase 1の`_reservation_create`を実行し、キャンセル用トークンを登録して、確認手続きを「消費済み」にする。予約が失敗した場合（満員など）は、この時点で作成したアカウントを削除する。
7. 予約完了メールにキャンセル用リンクと期限を記載する。管理者にも通知する。

## キャンセルの流れ

- トークンは256ビットの乱数（base64url、43文字）。DBにはSHA-256だけを保存する。
- トークンの有効期限はレッスンの開始時刻。ただし実際のキャンセル可否は、`lesson_cancel_deadline`（開始1時間前）でDBが判定する。
- 1回だけ使える。キャンセルに失敗した場合（締切後など）はロールバックされ、リンクは未使用のまま残る。
- 対象は、トークンに紐づいた予約1件だけ。
- キャンセル済みや受付済みの予約、使用済み・期限切れのトークンは拒否する。
- 監査ログには`source = 'visitor'`、理由「ビジターによるキャンセル（メールリンク）」で記録する。

## パーソナルレッスン

- これまでどおり問い合わせフォームで受け付けている（メールで日程調整）。予約RPCやビジター予約では、type=`personal`は`NOT_RESERVABLE`として扱う。
- 管理者が代理で予約したパーソナルのキャンセル期限は、他のレッスンと同じく開始1時間前（`lesson_cancel_deadline`）。画面上の「パーソナルは前々日まで」という案内はそのまま残している。**正式なルールは未決定**で、決まったらこの関数だけを変更すればよい。

## マイページ・予約画面の締切表示

- マイページは`lessons(cancel_deadline)`を取得し、`server_now()`との時刻差で補正して判定する。期限を過ぎると「キャンセル不可」になり、ボタンを押せない。
- 予約画面は`/api/lessons`から返される`booking_deadline`、`cancel_deadline`、`server_now`を使う。

## ローカルでのメール

`SMTP_TRANSPORT_MODE=local-smtp`のとき、送信先はSupabaseのMailpit（SMTP 54325、Web UI http://127.0.0.1:54324）だけになる。ループバックアドレス以外のホストが設定されていると送信を拒否する。

## 検証

```bash
node --env-file=.env.local tests/phase15-visitor.integration.mjs   # 16項目（dev server + Mailpit + docker psql）
```
