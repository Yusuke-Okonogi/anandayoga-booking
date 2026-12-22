# SEO・OGP 設定（Next.js 版）

- 版：2026-11-25
- 公式ドメイン：`https://ananda-yogaschool.com`（www なし・https）。canonical、og:url、サイトマップは、常にこのドメインを指します。

## 1. 現行サイトの設定（2026-11-25 に HTML を取得して確認）

| 項目 | トップページ `/` | 養成講座 `/program/` |
|---|---|---|
| title | 全米ヨガアライアンスRYT200正式認定校アナンダヨガ (Ananda yoga) 前橋店 | 養成講座 \| 全米ヨガアライアンスRYT200正式認定校アナンダヨガ (Ananda yoga) 前橋店 |
| meta description | インド政府公認の国際資格全米ヨガアライアンスRYT200を取得できます。E−RYT500リードトレーナー。…ヨガ初心者の方も安心。 | 前橋で伝統的な古典インドヨーガを実践しているヨガスタジオ。…パーソナルクラスも実施しています。（スタジオ全体の説明文） |
| meta keywords | 前橋,群馬,ヨガ,YOGA | 同じ |
| canonical | **なし** | **なし** |
| og:title / og:description / og:image / og:url / og:type | **なし** | **なし** |
| twitter:card | **なし** | **なし** |
| robots（meta・X-Robots-Tag） | なし（インデックス可） | なし |
| 構造化データ（JSON-LD） | **なし** | **なし** |
| favicon | `/favicon.ico`（16〜256px の7サイズ） | 同じ |
| apple-touch-icon | `/apple-touch-icon.png`。**中身は PNG ではなく `favicon.ico` と同じ ICO ファイル**（iOS では正しく表示されない可能性） | 同じ |
| robots.txt | **なし**（404） | — |
| sitemap.xml | **なし**（404）。WordPress（`/cms/`）に All in One SEO のサイトマップがあり、148 URL を掲載 | — |
| www・http | `www` と `http` は、すべて `https://ananda-yogaschool.com/` に 301 | — |
| 末尾のスラッシュ | — | `/program` → `/program/` に 301（スラッシュありが正） |

## 2. Next.js 側の設定

| 項目 | 内容 |
|---|---|
| 共通（`app/layout.tsx`） | `metadataBase` は公式ドメイン。title の初期値はトップページの title で、サブページは「`○○ \| `トップページの title」（現行と同じ形）。description・keywords は現行の値。OGP（website、ja_JP、サイト名、画像）、Twitter Card（summary_large_image）、`format-detection: telephone=no`、アイコン |
| 値の一元管理 | `lib/seo/site.ts`（現行サイトの文言のまま。新しい宣伝文句は加えていない） |
| ページごと | `lib/seo/metadata.ts` の `publicPageMetadata()` を使う。Next.js は openGraph などを丸ごと置き換えるため、毎回すべての項目を出力し、抜けと重複を防ぐ |
| `/` | title・description は現行と同じ。canonical は `https://ananda-yogaschool.com`。OGP 画像は `og/home.png`。JSON-LD は `LocalBusiness` と `WebSite`（ページのアクセス欄にある住所、地図の座標、メール、Instagram・Facebook だけを使う） |
| `/program` | 養成講座専用description。canonical は公式ドメインの `/program`。OGP 画像は `og/program.png`。JSON-LD は `Course`（ページに書かれている 2 コースの曜日・時間・期間、税込 481,800 円、FAQ の RYT200 の説明） |
| `/booking`、`/terms`、`/privacy`、`/tokushoho` | 「レッスン予約」「利用規約」「プライバシーポリシー」「特定商取引法に基づく表記」。インデックス可。canonical あり |
| `/news/[id]` | 記事のタイトル、本文の冒頭 110 文字、canonical |
| 非公開のページ | `/login`、`/mypage`、`/admin`・`/admin/checkin`、`/auth/update-password`、`/visitor/cancel`、`/ui-preview` は **noindex, nofollow**、canonical なし。robots.txt では Disallow にしない（Disallow にすると、noindex が読まれず、URL だけが検索結果に残ることがあるため） |
| 存在しないページ | トップページ `/` へ307リダイレクト。存在しないニュース記事も自動転送（ストリーミング開始後はHTML内の転送）。APIが明示的に返す404は維持 |
| `<head>` への出力 | `htmlLimitedBots: /.*/`。JavaScript を実行しない LINE・Facebook・X の取得プログラムにも、OGP が `<head>` で届く |
| アイコン | `/favicon.ico` は現行のファイル。`/icon.png` は 512px。`/apple-touch-icon.png` は 180px の正しい PNG（現行の壊れたファイルを置き換え）。パスは現行と同じ |
| robots.txt | 公式ドメインのときは、全体を許可（`/api/` だけ除外）し、サイトマップを記載。それ以外のホスト（vercel.app、Preview、ローカル）では `Disallow: /` |
| sitemap.xml | `/`、`/program`、`/booking`、`/terms`、`/privacy`、`/tokushoho`（公式ドメインの URL） |
| X-Robots-Tag | **公式ドメイン以外のすべての応答**（ページ・画像・ファイル）に `noindex, nofollow` |
| リダイレクト（308） | 次の表のとおり。すべて1回の転送で済む |

リダイレクトの一覧：

| 転送元 | 転送先 |
|---|---|
| `www.ananda-yogaschool.com/*` | `ananda-yogaschool.com/*` |
| `/index.php` | `/` |
| `/cms/reserve/`、`/cms/booking-form/`、`/cms/booking-thanks/` | `/booking` |
| `/cms/privacy/` | `/privacy` |
| `/cms/teachers_training/`、`/cms/養成講座/`、`/cms/category/養成講座/` | `/program` |
| `/cms/trial/` | `/#trial` |
| `/cms/price/` | `/#price` |
| `/cms/access/` | `/#access` |
| `/cms/instructor/` | `/#instructor` |
| `/cms/lesson/` | `/#class` |
| その他の `/cms/*`（記事・カテゴリなど）、`/cms`、`/cms/` | トップページ `/` へ308リダイレクト（個別の転送設定を優先） |
| その他の存在しないページ | トップページ `/` へ307リダイレクト |
| 末尾スラッシュ付きの URL（例：`/program/`） | スラッシュなし（例：`/program`） |

## 3. OGP 画像

- 現行サイトには OGP 画像がありません。そのため、**サイト内の既存の写真と、既存の文言だけ**を組み合わせて、1200×630px の案を作りました。
  - `public/og/home.png`：トップページの写真（`fv-bg.jpg`）、ロゴ、現行の title の文言
  - `public/og/program.png`：養成講座の FV の写真・背景・RYT200 のマーク、「ヨガの本質を学び、自分らしい生き方へ」「全米ヨガアライアンス RYT200取得」「群馬・前橋開催」「初心者歓迎」
- 作り直す場合は `node scripts/seo/render-og-images.mjs` を実行します（ローカルの Chrome で描画します）。**最終的な画像は、オーナーの確認を経て決めてください。**
- canonical と `og:url` は常に公式ドメインです。`og:image` と `twitter:image` だけはリクエスト元を使い、Vercel仮ドメインで共有した場合は同じVercelホストの `/og/*.png`、公式ドメイン移行後は公式ホストの画像を返します。

## 4. ドメインと公開時期の整理

| 時期 | 挙動 |
|---|---|
| 今〜ドメイン切り替え前（本番は `anandayoga-booking-2025.vercel.app`） | すべての応答が noindex で、robots.txt は Disallow。canonical は公式ドメインを指すが、noindex なので、vercel.app が検索結果に出ることはない。現行の PHP サイトの検索評価には影響しない |
| Vercel Preview | 同上（ホストが公式ドメインではないため） |
| ドメイン切り替え後 | 公式ドメインだけがインデックス可。旧 URL は 308 で新しい URL へ。`/program/` → `/program` は1回の転送で、評価は引き継がれる |

**canonical が未公開の URL を指す問題について：** 切り替え前に vercel.app で返す canonical（例：`https://ananda-yogaschool.com/booking`）は、今は PHP サイト側に存在しない URL です。ただし、vercel.app 側の全ページが noindex なので、検索エンジンがこの canonical を使う場面はありません。切り替えた後は、canonical はすべて実在するページになります。

**切り替え後にオーナーが行うこと：**
- Google Search Console で、`https://ananda-yogaschool.com/sitemap.xml` を送信する。
- `/program` と `/` の URL 検査で、インデックスに登録できることを確認する。
- 旧 WordPress のサイトマップ（`/cms/sitemap.xml`）は、リダイレクトでトップページに転送されるので、Search Console から削除する。

## 5. テスト（`tests/seo-metadata.integration.mjs`）

本番と同じビルド（`next start`）で実行します。Host ヘッダーを公式ドメインに変えた場合と、変えない場合の両方で確認します。

- 公開ページ4つ：title・description・keywords・canonical・og（url・title・description・type・site_name・locale・image・幅と高さ）・twitter が、**それぞれ1つだけ**、`<head>` の中に、期待どおりの値で出ていること。robots の noindex がないこと
- アイコン：3種類が配信されていること。apple-touch-icon が PNG であること
- 非公開ページ6つ：noindex と nofollow、それぞれの title があり、canonical がないこと
- JSON-LD：住所・メール・コース名・期間・時間・税込料金が、**ページの本文に実際に表示されていること**
- robots.txt：ホストによって内容が切り替わること
- sitemap.xml：公開ページ6つが載っていること
- X-Robots-Tag：公式ドメイン以外ではすべての応答に付き、公式ドメインでは付かないこと
- 旧 URL のリダイレクト：16パターン＋www
- OGP 画像：1200×630px であること
- 旧WordPressの未対応URLはトップへ308、その他の存在しないページはトップへ307で移動し、存在しないニュース記事もトップへ自動転送され、トップ自体は200を返すこと
