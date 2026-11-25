# RYT200 指導者養成講座ページ（/program）の Next.js 移植

- 版：2026-11-25
- 移植元：`reference/ryt200/`（リニューアル済みの PHP ページ一式。内容は公開中の `https://ananda-yogaschool.com/program/` と同一であることを確認済み。参照フォルダは編集していない）
- 移植先：`app/(public)/program/`（URL は `/program`。`/program/` は 308 で `/program` に転送）

## 1. 構成

| ファイル | 内容 |
|---|---|
| `app/(public)/program/page.tsx` | ページ本体。SEO 情報（title・description・keywords）、viewport（`viewport-fit=cover`）、Google Fonts、Google アナリティクス（`G-1PEJ0CZ8JH`）、外枠、固定 CTA、フッター |
| `app/(public)/program/Ryt200Landing.tsx` | LP 本文。`index.php` の `<main>` と開催カレンダーのモーダルを**機械的に変換**したもの（文章・画像・日程・料金・特典・申込リンクは手で書き換えていない） |
| `app/(public)/program/Ryt200Interactions.tsx` | `program-lp.js` の動作（表示アニメーション、カレンダーのモーダル）と、右端の固定 CTA（LINE のクリックイベント付き） |
| `app/(public)/program/ryt200-lp.generated.css` | `program-lp.css` を、このページの外枠の内側だけに効くように変換したもの（**手で編集しない**） |
| `app/(public)/program/ryt200-chrome.css` | 旧サイト共通部分のうち LP が前提とする部分（外枠・本文の基本スタイル、右端の固定 CTA、フッター、アイコンフォント）と、Next.js 側との調整 |
| `scripts/ryt200/build-program-css.mjs` | CSS の変換スクリプト。`node scripts/ryt200/build-program-css.mjs` |
| `public/program/images/` | LP の画像44点（参照フォルダの `images/` と同一）＋フッターの SNS アイコン2点 |
| `public/img/calendar1.png`、`calendar2.png` | 開催カレンダー（公開中のサイトの `/img/` から取得。木曜・日曜コースの 2027 年日程であることを確認） |
| `public/program/vendor/` | Bootstrap Icons 1.13.1 のフォント（MIT、ライセンス同梱）。CDN は使わない |

### CSS のグローバル汚染対策

- 元の CSS は `.hero` や `.page` のように、クラス名だけのセレクターが大半です。
- そこで、すべてのセレクターを `:where(#ryt200-content-wrapper)` の内側に限定しました。`:where()` は詳細度を加えないので、元の CSS の優先順位はそのままです。
- 旧サイトの `#content-wrapper`／`#content` は、`#ryt200-content-wrapper`／`#ryt200-content` に置き換えました。ID を残しているので、詳細度も元と同じです。
- `html`・`body` に対するルールは、外枠に移しました。`body` の `overflow-x: hidden` は、追従ヘッダーを壊すので使いません（外枠で `clip` にしました）。
- 全体に効くのは、モーダル表示中のスクロール固定（`body.is-calendar-modal-open`）だけです。
- Tailwind が LP のクラス名 `contents` を自分のユーティリティ（`display: contents`）と見なしてしまうため、打ち消しています。参照フォルダからは、Tailwind が CSS を生成しないようにしました（`@source not`）。
- 確認：`/program` を表示した後にトップページへ移動しても、トップページのスタイルが変わらないことを、ブラウザテストで確かめています。

## 2. 旧サイトの共通部分の扱い

| 旧サイト（header.php・footer.php） | 移植後 |
|---|---|
| ヘッダー（ロゴ・蓮の MENU） | アプリ共通の追従ヘッダー（ログイン状態の表示付き）と MENU ボタン。PC はアプリ共通のサイドバー |
| 右端の固定 CTA「養成講座無料相談会」「LINEで無料相談」 | **そのまま移植**（リンク先・色・縦書き・位置・LINE のクリックイベントも同じ） |
| 下部の固定バー「体験レッスン」「WEB予約（`/cms/reserve/`）」 | **移植しない**。下部中央の MENU ボタンと重なるため。予約は MENU、ヘッダー、PC サイドバーの「予約カレンダー／レッスン予約」（`/booking`）から行う。体験レッスンは MENU の「体験レッスン」（`/#trial`）から |
| フッター（問い合わせメール、Facebook・Instagram、プライバシーポリシー、コピーライト） | 移植。プライバシーポリシーは `/privacy` へ。下部の MENU ボタンと重ならないよう、下の余白を 70px から 110px に増やした |
| PC の背景画像（`/img/pc-bg.jpg`） | 同じ画像（アプリの `/img/bg_main.jpg` と同一ファイル） |
| ヒーローの上余白（旧ヘッダーの高さ） | スマホ：ヒーローをアプリのヘッダーの裏側から始め、FV の写真と本文の位置関係を旧ページと同じにした。PC：旧ヘッダーの高さ（46px）を同じ余白として確保 |

旧ページの JS が抱えていた問題を1つ直しました。カレンダーのモーダルを開いたときに、閉じるボタンにフォーカスが移っていませんでした（表示が始まる前にフォーカスしていたため）。見た目は変わりません。

## 3. 比較テスト（`tests/ryt200-program.browser.mjs`）

公開中の PHP ページと移植版を、ヘッドレス Chrome で同じ画面幅にして比べます。
- 公開中のページは GET で読むだけです。
- Google アナリティクスへの送信は、どちらのページでもブロックします（計測に記録が残らないようにするため）。

| 確認内容 | 375px | 390px | 430px | 1280px |
|---|---|---|---|---|
| 本文テキスト、画像の並び、外部リンク（申込フォーム・LINE）が一致する | ✅ | ✅ | ✅ | ✅ |
| LP 内の全要素の大きさ（誤差2〜3px以内）、文字サイズ、フォント、文字色が一致する。FV の写真の位置も一致する | ✅ | ✅ | ✅ | ✅ |
| Web フォントの読み込み、横スクロールがない、すべての表示アニメーションが完了する | ✅ | ✅ | ✅ | ✅ |
| アプリのヘッダーが追従し、MENU ボタンと固定 CTA が共存する | ✅ | ✅ | ✅ | ✅ |
| 開催カレンダー：開く／スクロールを固定する／×・背景・Esc で閉じる／フォーカスが戻る | ✅ | ✅ | ✅ | ✅ |

あわせて、次も確認しています。
- 他のページのスタイルが変わらない
- `/program/` が表示できる
- SEO 情報（title・description・keywords）が元と同じ

結果は 22/22 です。

実行方法：
```
node tests/ryt200-program.browser.mjs http://127.0.0.1:3000 https://ananda-yogaschool.com/program/ <スクリーンショットの保存先>
```

## 4. 本番ドメイン `ananda-yogaschool.com` の切り替え（まだ実行しない）

### 現状（2026-11-25、DNS を読み取りで確認）

- **DNS：** Xserver（`ns1`〜`ns5.xserver.jp`）
- **Web：** `ananda-yogaschool.com` と `www` が、どちらも A レコードで `183.181.85.149`（Xserver）を指している
- **メール：** MX が `ananda-yogaschool.com` 自身を指している。つまり、メールの配送先は A レコードで決まる
- **SPF：** `+a:sv8788.xserver.jp +a:ananda-yogaschool.com +mx include:spf.sender.xserver.jp ~all`
- **旧サイトの URL：** `/program/` のほか、WordPress の `/cms/reserve/`（WEB予約）、`/cms/privacy/` などがある

### 注意：A レコードを変えるだけでは、メールが止まります

MX がドメイン自身を指しているので、A レコードを Vercel に向けると、**受信メールが Vercel 側に届こうとして失敗します。** 切り替えの前に、メール用のホスト名を分けます。

### 手順の案（オーナーの承認後。Web とメールで影響が大きい作業）

1. **事前準備（数日前）**
   - Xserver の DNS で、関係するレコードの TTL を短くする（例：300秒）。
   - **メールを分離する：**
     - `mail.ananda-yogaschool.com` の A レコード（`183.181.85.149`）を追加する。
     - MX を `mail.ananda-yogaschool.com` に変える。
     - 変えた後、送受信をテストする。
   - SPF から `+a:ananda-yogaschool.com` を外す。残りの指定（`+a:sv8788.xserver.jp`、`include:spf.sender.xserver.jp`）で送信は認証されます。
   - アプリ（Vercel）と Supabase Auth の SMTP ホストが、`sv8788.xserver.jp` を指していることを確認する（`ananda-yogaschool.com` ではないこと）。
   - **旧 URL の転送を設定する**（アプリの変更として、別途リリースする）。旧サイトの URL を一覧にして、`next.config.ts` の `redirects` に追加する。例：
     - `/cms/reserve/` → `/booking`
     - `/cms/privacy/` → `/privacy`
     - その他の `/cms/*` → `/`
2. **Vercel：** プロジェクトにドメイン `ananda-yogaschool.com` と `www.ananda-yogaschool.com` を追加し、表示された DNS の設定値を控える（追加は無料）。
3. **設定の更新（新しいドメインを追加し、移行中は `vercel.app` も残す）**
   - Vercel の環境変数 `NEXT_PUBLIC_APP_URL` を新しいドメインにする（再デプロイが必要）。
   - Supabase Auth の Site URL と Redirect URLs に、新しいドメインを追加する。
4. **切り替え：** Xserver の DNS で、ルート（`@`）と `www` の A／CNAME を、Vercel の指定値に変える。
5. **確認：**
   - SSL 証明書が自動で発行されること
   - `/`、`/program`、`/booking`、ログイン、メール（予約通知・確認コード・パスワード再設定）が動くこと
   - 旧 URL が転送されること
6. **戻し方：** DNS の A／CNAME を `183.181.85.149` に戻すだけです。旧 PHP サイトは変更しないので、そのまま残ります。

DB のリリース（migration とデプロイ）とドメインの切り替えは、**別の日の別の作業**として行うことを勧めます。まず `anandayoga-booking-2025.vercel.app` でリリースを完了し、安定してからドメインを切り替えます。

## 5. 未確定・要確認

- 下部の固定バー（体験レッスン・WEB予約）を移植しないことで問題ないか（オーナーの確認待ち）
- 旧サイトの URL の一覧と、転送先の決定
- 画像の最適化：旧ページと同じ画像をそのまま配信しています（合計 約4.6MB、カレンダーは各約1.5MB）。軽量化は今後の課題です
- 実機（iOS Safari・Android Chrome）での表示確認
