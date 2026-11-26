# 本番リリース手順書（DB migration ＋ Vercel デプロイ）

- 版：2026-11-26（§0.1 に本番の現状「新コード＋旧DB」を追加。ロールバック、R-7 の API 確認、中断条件、利用者への告知条件を見直し）
- 旧版：2026-11-25（§0 に最終確認とリリース対象を追加）
- 対象：migration 7本（`202611170001`〜`0006`、`202611200001_release_hardening`）と、それに対応するアプリのデプロイ
- 位置づけ：[production-migration-runbook.md](production-migration-runbook.md) §5 の実行手順を、この文書で置き換えます。§5.4 の `psql "$PROD_DB_URL"` は接続情報がコマンドの引数に残るため、使いません。

> **この文書は手順の定義です。本番への適用とデプロイには、オーナーの明示的な承認が別に必要です。**

---

## 0. 最終確認（2026-11-25）とリリース対象

### リリース対象

- ブランチ：`release/2026-11-db-hardening`（`main` = `58d12f4` から作成。未 push）
- 含まれるもの：
  - DB の強化（migration 7本）
  - 予約・キャンセルの RPC 化
  - ビジターのメール確認
  - 管理者APIの認証
  - メンテナンスモード（A-3）
  - メール確認の準備
  - スマホヘッダーの追従表示
  - 会員名の表示
  - メニューのアンカー
  - **（2026-11-25 追加）RYT200 指導者養成講座ページ `/program` の Next.js 移植**（[ryt200-program-migration.md](ryt200-program-migration.md)）
  - **（2026-11-25 追加）SEO・OGP の設定**（[seo-metadata.md](seo-metadata.md)）：現行の title・description を引き継ぎ、canonical・OGP・JSON-LD・robots.txt・sitemap.xml・旧 URL の転送を追加。公式ドメイン以外は noindex
  - **（2026-11-25 追加）開催中止の反映（リリースA）**：Google で明示的に削除された予定だけを「開催中止」にする。手動同期のまま。Google への書き込みと自動同期は含まない（次回のリリースB）
  - **（2026-11-25 追加）トップページの養成講座バナー**：`bnr_program2027.jpg` に差し替え（リンク先は `/program` のまま）
  - **（2026-11-26 追加）養成講座ページの料金欄と背景**：料金欄（受講料・税抜・金額・税込）を中央の1つのまとまりに整え、ページの背景をトップページと同じ `bg_main2.jpg` にした（`ryt200-chrome.css` のみ。生成 CSS は変更なし）
- 以前の確定コミット `e54c28b` は変更していません。養成講座の移植は、その上に別のコミットとして追加しました。
- **確定したコミット**は、養成講座の移植と、この更新を含むコミットです（ハッシュは報告時に提示）。ここから先にコミットを足した場合は、確認をやり直します。
- **ドメイン `ananda-yogaschool.com` の切り替えは、このリリースに含めません。** リリースは `anandayoga-booking-2025.vercel.app` で行い、切り替えは別の作業にします（手順は移植の文書の §4。メールの MX の分離が先に必要です）。

### 最終テスト結果（確定したコミットのコードで実施）

| 環境 | テスト | 結果 |
|---|---|---|
| ローカル | 型チェック、単体テスト（`npm test`） | エラー 0、16/16 |
| ローカル | `next build`（本番と同じビルド）＋ phase0 の API テスト（外部・本番には接続しない） | 成功、15/15 |
| ローカル | 同じビルドでメンテナンスモード `writes`／`full` | 6/6、8/8 |
| 開発DB | phase1 16/16、RLS 38/38、管理者API 10/10、会員名 7/7、ビジター 16/16、認証 10/10、ブラウザ 44/44 | 合格 |
| 開発DB | local-app | 26/30。開発用シードの今後のレッスンが残り1件になっているため（コードとは無関係。下の行の環境では 30/30） |
| 検証DB（本番と同じ構造＋架空データ） | `Invoke-ProdRelease.ps1 -Mode Apply`：ツールとバンドルのハッシュが一致、事前4項目・事後7項目すべて合格 | 合格 |
| 検証DB（適用後＋今後のレッスンあり） | 総合 31/31、phase1 16/16、管理者API 10/10、会員名 7/7、ビジター 16/16、認証 10/10、**local-app 30/30**、ブラウザ 44/44 | 合格 |

lint は、既存のエラー6件・警告40件で、11/24 から増えていません（どれも今回の変更とは関係ないファイルです）。

**養成講座の移植を追加した後の再確認（2026-11-25）**

| 環境 | テスト | 結果 |
|---|---|---|
| ローカル | 型チェック、単体テスト | エラー 0、16/16 |
| ローカル | `next build`（`/program` は静的ページ）＋ phase0 | 成功、15/15 |
| ローカル | メンテナンスモード `writes`／`full`（`/program` は `full` の間も表示される。DB を使わない公開ページのため） | 6/6、8/8 |
| 開発DB | phase1 16/16、RLS 38/38、管理者API 10/10、会員名 7/7、ビジター 16/16、認証 10/10、ヘッダーのブラウザテスト 44/44 | 合格 |
| 開発DB | local-app | 26/30（上と同じ、日付ずれが理由） |
| ブラウザ | 養成講座ページと公開中の PHP ページの比較（375・390・430・1280px） | **22/22** |

lint は、エラー6件・警告35件です（どれも既存のもので、増えていません）。DB migration、リリースツール、バンドルのハッシュ（`fdd2e210…`）は変わっていません。

**SEO・OGP の設定を追加した後の再確認（2026-11-25）**

| 環境 | テスト | 結果 |
|---|---|---|
| 本番と同じビルド | SEO・OGP（`tests/seo-metadata.integration.mjs`）：ページごとのタグ、非公開ページの noindex、JSON-LD とページ本文の一致、robots.txt、sitemap.xml、X-Robots-Tag、旧 URL のリダイレクト、OGP 画像、404 | **19/19** |
| 本番と同じビルド | phase0 15/15、メンテナンスモード `writes` 6/6・`full` 8/8（robots.txt と sitemap.xml はメンテナンス中も応答する）、養成講座と公開中のページの比較 22/22 | 合格 |
| ローカル | 型チェック、単体テスト 16/16、変更したファイルの lint はエラー 0 | 合格 |
| 開発DB | phase1 16/16、RLS 38/38、管理者API 10/10、会員名 7/7、ビジター 16/16、認証 10/10、ヘッダーのブラウザテスト 44/44、local-app 26/30（日付ずれが理由。変化なし） | 合格 |

**開催中止の反映（リリースA）と、`c53fc5b` より後の5コミットを含めた再確認（2026-11-25）**

| 環境 | テスト | 結果 |
|---|---|---|
| ローカル | 型チェック、単体テスト（説明欄の除去・中止判定の6項目を追加） | エラー 0、22/22 |
| ローカル | lint | エラー6件・警告35件（既存のもの。増えていない） |
| 本番と同じビルド | `next build`、phase0 の API テスト | 成功、15/15 |
| 本番と同じビルド＋開発DB＋模擬 Google | 開催中止（`tests/calendar-cancel.integration.mjs`）：取得異常・応答の欠け・ID変更の疑いでは中止しない、予約行は不変、新規予約の拒否、説明欄の非公開、復元 | **24/24** |
| 本番と同じビルド＋ブラウザ | 開催中止の表示（`tests/calendar-cancel.browser.mjs`）：マイページ、管理画面、代理予約の停止 | **7/7** |
| 本番と同じビルド | メンテナンスモード `writes` 6/6・`full` 8/8、SEO 21/21、養成講座ページ 32/32、ヘッダー 44/44 | 合格 |
| 開発DB | phase1 16/16、RLS 38/38、管理者API 10/10、会員名 7/7、ビジター 16/16、認証 10/10 | 合格 |
| 開発DB | local-app | 26/30。開発DBでは未解決（原因は下の隔離環境で再現。§7-10） |
| 隔離環境（使い捨ての Supabase＋架空データ。確認後に削除） | local-app **30/30**（2回）、phase1 16/16、RLS 38/38、管理者API 10/10、会員名 7/7、ビジター 16/16、認証 10/10 | 合格 |
| 隔離環境（メール確認オン） | email-confirmation | 12/12 |
| 本番と同じビルド＋ブラウザ（2026-11-26、料金欄と背景の調整後） | 養成講座 32/32（料金欄の大きさだけを比較から外した）、ヘッダー 44/44、SEO 21/21、トップのバナー 8/8・移動 2/2。幅 320〜1920px の8種類で、トップページと外枠（位置と幅）が一致、背景が同じ、横はみ出しなし、4xx/5xx と例外なし。型チェック エラー0、単体 22/22、lint は既存の6エラー・35警告のまま | 合格 |
| 同上（既知・変更前から） | 幅 340px 以下では、右端の固定ボタン（無料相談会・LINE）が受講者特典の画像の右端に重なる。変更前と同じ位置で、今回の変更によるものではない。フッターのメールアドレスにも重なる | 既知 |
| 本番と同じビルド＋ブラウザ | トップページのバナー：幅 320〜1920px の8種類で、画像の読み込み・縦横比・枠内・横はみ出しなし・`/program` への移動、4xx/5xx と例外なし | 8/8、移動 2/2 |
| 未実施 | 検証DBでの `Invoke-ProdRelease.ps1` の再実行（検証用コンテナが今はない）。バンドルとツールのハッシュは §2 と一致し、権限監査は開発DBで PASS | – |

リリースAの注意：

- 中止レッスンへの会員・ビジターの予約は DB（RPC）が拒否します。**代理予約の停止はアプリの画面で行います**（直前に DB の状態を再確認）。管理者が RPC を直接呼んだ場合は止まりません。DB での拒否は、7本とは別の migration が必要なため次回以降に検討します。
- 「要確認」と表示されたレッスンは中止になっていません。管理者が予約者を確認し、予約を移したうえで管理画面から削除します。
- 説明欄の `[[ANANDA-ROSTER-BLOCK-BEGIN]]`〜`[[ANANDA-ROSTER-BLOCK-END]]` は公開側に出ません。リリースBの書き込みは、必ずこの目印を使います。**目印の外に手で書いた氏名は隠せません。**

### 0.1 本番の現状（2026-11-26 確認）：新コード＋旧DB

**本番は「リリースブランチのコード」が「migration 未適用の DB」の上で動いています。** 下の 2026-11-25 の表（旧コードのまま）と §3 の 2026-11-24 の記録は、この時点で古くなりました。

| 項目 | 結果（2026-11-26） | 確認した人・方法 |
|---|---|---|
| Vercel Production | **リリースブランチ由来の CLI デプロイ**が稼働（Git 経由ではない）。トップのバナーが旧画像 `bnr_program.jpg` なので、`5e8b112` より前の作業ツリー。作成は 2026-11-25 15時台と推定（この PC の Vercel CLI のログイン記録が 15:12〜15:59）。作成日時と作成者は P-3 で記録する | オーナー（Vercel の画面）、Claude（公開 URL の GET） |
| サイトの応答 | `/api/maintenance` 200（`off`）、`/api/me` 401、`/program` 200、`/robots.txt` は noindex（このブランチで追加したもの） | Claude（公開 URL の GET） |
| 本番DBの関数 | `public.server_now()`、`reserve_lesson(uuid)`、`cancel_reservation(uuid,text)`、`booking_deadline(public.lessons)`、`cancel_deadline(public.lessons)`、`is_admin()` の6つが**すべて存在しない**（`to_regprocedure` がすべて `false`） | オーナー（SQL Editor、SELECT 1文） |
| migration 7本の適用状況 | 上の6関数は 0001・0003・0005 で作られるため、少なくともその部分は未適用。**最終的な判定は Precheck の「migration の目印15項目」で行う** | P-4、R-2 |
| API の応答 | `/rest/v1/lessons` が 400（0005 の計算列 `booking_deadline` がないため。`42703`）、`/rest/v1/rpc/server_now` が 404。アプリはどちらも想定済みで、旧DB用の問い合わせに切り替えるため `/api/lessons` は 200（`server_now` が JavaScript の時刻形式 `…Z` で、`booking_deadline` がない＝切り替え後の応答） | オーナー（Supabase のログ）、Claude（コードと公開 API） |
| 今後のレッスン | **9件**（2026-11-30〜12-06）。予約は0件（公開の `/api/lessons` の集計） | Claude |
| Supabase の状態 | Database は Healthy。**PostgREST は Unhealthy**。PostgREST のログに `Warp server error: Thread killed by timeout manager` が2件。API Gateway の直近の 5xx は0件 | オーナー |
| バックアップ | 最新の日次バックアップは 2026-11-26 04:48 JST。PITR は未記録（P-1） | オーナー |
| 使用量 | **Usage Limits の警告が継続中**（§7-6） | オーナー |
| Production Branch、Preview の環境変数 | 未記録（P-2、P-3） | – |
| 再確認（2026-11-26 14:01 JST） | 変化なし：`/api/maintenance` は `off`、トップのバナーは旧画像、今後のレッスン9件・予約0件、`server_now` は `…Z`（切り替え後の応答）、`origin/main` は `58d12f4` | Claude（公開 URL の GET、`git ls-remote`） |

**今の本番で起きていること（コードからの判断）**

- **会員の予約・キャンセル、ビジター予約、管理画面の操作の大部分は、動いていない可能性が高い**です。必要な RPC が本番DBにないため、画面にはエラー（「予約に失敗しました」など）が出ます。RPC が存在しないので、データは何も書き込まれません。
- レッスン一覧は表示されます。Googleカレンダー同期も動きます（サーバーの service_role で `lessons` に直接書くため）。そのため、**予約できないレッスンが予約ページに出ています**（9件）。
- 管理者API は認証が必要です（401）。2026-02-02 版にある認証のない `/api/admin/users` は、今の本番にはありません。
- PostgREST の Unhealthy は、上の 400・404 とは別の問題と考えられます（400・404 は PostgREST が正しく応答した結果で、5xx は0件）。ただし、**適用後に PostgREST がスキーマを読み直さないと、DB に関数があっても API からは 404 のまま**になるため、リリースの前提条件にします（必須項目9、R-7、§5）。
- 利用者への告知が必要になる条件は §3.1 にまとめました。今の状態は、その条件1に当たる可能性があります。

### 0.2 事前確認（P-1〜P-4）の進み具合（2026-11-26）

| # | 済み | 残っていること |
|---|---|---|
| P-1 | Database が Healthy。最新の日次バックアップ 2026-11-26 04:48 JST。Usage Limits の警告が継続中と確認。6関数の不在を確認（§0.1） | **PostgREST が Unhealthy の原因と解消**（必須項目9）。PITR の有無。使用量で制限（Restricted など）がかかっていないか |
| P-2 | – | Production の環境変数がそろっているか（§0「環境変数」の表）。**Preview に本番の `SUPABASE_SERVICE_ROLE_KEY` が入っていないか** |
| P-3 | Current のデプロイが CLI（リリースブランチ由来）であること | Current の作成日時と作成者。Production Branch が `main` か。Preview のデプロイの有無 |
| P-4 | **合格**（オーナー実施、2026-11-26）：ハッシュ一致、`RESULT: all 4 criteria passed`、migration の目印 0/15、`lessons_future=9`、`reservations_on_future_lessons=0` | 出力フォルダ名の記録 |

**P-4 の前提：結果フォルダの権限**（2026-11-26 に確認）

`C:\Users\okono\anandayoga-verify` に `LAPTOP-HNLF54H7\CodexSandboxUsers` の読み取り権限が付いています（中の項目もすべて継承）。適用ツールは「所有者だけが使えるフォルダ」でないと、本番に接続する前に止まります（`ACL of ... is not owner-only`。本番には何も送られません）。オーナーが自分の PowerShell で次を実行します（ローカルのフォルダだけの変更）。

```powershell
icacls "C:\Users\okono\anandayoga-verify" /remove:g "LAPTOP-HNLF54H7\CodexSandboxUsers"
(Get-Acl C:\Users\okono\anandayoga-verify).Access | % IdentityReference
```

2行目の結果が `LAPTOP-HNLF54H7\okono` の1行だけになれば完了です。

### 0.3 オーナー判断（2026-11-26）：リリースAの本番適用

**承認の範囲**：リリースAの確定コード（開催中止の反映、既存のセキュリティ修正、バナー、養成講座ページの修正を含む）と、検証済みの migration 7本。この手順書のとおりに段階的に行う。正式ドメインは Vercel に切り替えない（公式サイトは Xserver のまま）。目的は、Vercel と Supabase の実環境で予約・認証・管理画面を確かめること。

**禁止**：DNS・MX の変更、公式サイト（Xserver）の変更、7本以外の migration、DB の初期化や既存データの削除、Instant Rollback、Git の force push、リリースBの機能。

**例外：PostgREST が Unhealthy のまま進める**（必須項目9の例外。オーナー判断）

- 根拠：API が 200 を返している、DB の負荷が低い、P-4 の Precheck が合格した。
- **次のどれかを確認したら、その場で中断する**（次の工程に進まない）。
  - Supabase の API（`/rest/v1/`）またはアプリの API で **5xx**、タイムアウト、接続の失敗
  - スキーマキャッシュの異常：R-7 (b) で `rpc/server_now` が 404、または `lessons?select=…booking_deadline` が 400
  - PostgREST のログに `Failed to load the schema cache` や接続エラーが出ている
- **必要な RPC が DB（R-7 (a) の `12 app RPCs`）と Supabase API（R-7 (b)）の両方で確認できるまで、受付を再開しない（R-8 に進まない）。**

**DB 側の直接書き込み対策（メンテナンスの③）について**

- `maintenance_on.sql` は、7本の適用後にしか実行できません（適用前の DB では、ブラウザからの書き込み権限がもともとなく、スクリプトが中止します。Precheck の基準2で確認済み）。
- 適用後（R-6）から受付再開（R-8）までは、R-7 の確認の時間（10分程度）だけです。③を入れると、R-7 の権限監査（PASS を期待）と矛盾し、元に戻す本番操作が2回増えます。
- そのため、**今回は③を使いません**。この間に、ログイン済みの人が API を直接呼んで予約した場合は、RPC が定員・締切・本人確認を判定した正しい予約として扱います（§5 の指紋の行）。

**R-9 の確認で作るテストデータと、その影響**

| 操作 | 使うもの | 影響（記録する） |
|---|---|---|
| ログイン・管理画面 | 管理者 `dev@melonworks.me`（設定済み。権限は変えない） | なし |
| 会員の予約・キャンセル | **専用のテスト会員**（オーナーが受信できるアドレスで新規登録。名前に「テスト」と入れる） | 新規登録で `auth.users`・`profiles` が1件増える。予約1件・キャンセル1件（行は cancelled として残す。削除しない）。**確認メールが、テスト会員と `ADMIN_EMAIL`（スタッフの受信箱）に1通ずつ、予約とキャンセルで計4通届く**。事前にスタッフに伝える |
| 予約に使うレッスン | 定員5のレッスン（定員1の個人レッスンは使わない） | 予約している間、定員が1つ減る。すぐにキャンセルする |
| ビジター予約（任意） | オーナーが受信できる別のアドレス | 確認コードのメールと予約・キャンセルのメール。会員にはならない（`auth.users` は増えない） |
| Googleカレンダー同期 | 管理画面の同期ボタン（1回） | カレンダーは読むだけ。`lessons` が更新される。**Google で明示的に削除された予定は「開催中止」になる**（今後のレッスンの予約は0件なので、予約者への影響はない）。同期の前後で、今後のレッスンの件数と中止の件数を記録する |
| 開催中止の確認（§6.3） | 本番の Google カレンダーにテスト用の予定を作って消す | **本番カレンダーを変更するため、今回は行わない**（オーナーが別に承認した場合だけ） |

### 0.4 再開手順（2026-11-26 夜に見直し）：main は更新済み、DB は未適用

**この節の手順が、下の「当日」の表の R-3〜R-8 に優先します。R-4 の git 操作（merge・push）は実行しません。**

**Redeploy の対象（S-4・S-8）は、「その時点の Current＝最新の Git 由来 Production デプロイ」です。** 2026-11-26 夜の時点では `5e0042c`（GitHub `main`）。

- 古いコミット（`5f8896d`、`e993bd9` など）は Redeploy しません。本番の画像最適化と固定フッター（`19eb277`・`d3c27e6`・`5e0042c`）が消えます。
- S-1 の前にUIの改修が本番に出た場合は、その新しいデプロイが対象になります。**S-2 の直前に Current のコミットを記録し、S-4・S-8 でそれと同じであることを確かめます。** S-3〜S-10 の間は、UIを含め `main` への push・デプロイをしません（作業中に Current が変わると、Redeploy の対象がずれるため）。

**前提（2026-11-26 21:47 JST 時点）**

| 項目 | 状態 | 確認 |
|---|---|---|
| GitHub `main` / Vercel Production | `5e0042c`（リリースAのコード＋画像最適化＋固定フッター）。Git 経由のデプロイ（2026-11-26 21:30 JST、success） | GitHub のデプロイ記録、公開 URL |
| 作業フォルダ | `C:\dev\anandayoga-app`・`C:\dev\anandayoga-release`（`main`）とも未コミットの変更なし。`anandayoga-release` の `main` は `5e0042c` に fast-forward 済み（push なし） | Claude（`git status`） |
| `MAINTENANCE_MODE` | 未登録（＝`off`、受付中） | `/api/maintenance` |
| 本番DB | 必要な6関数がすべて `false`（オーナー、SQL Editor）。この PC の適用ツールの出力は `20261126-142259-precheck` だけで、Apply（S-6）は未実施 | オーナー、出力フォルダ |
| アプリの状態 | `/api/lessons` は旧DB用の問い合わせで応答（`server_now` が `…Z`、`booking_deadline` なし）。**予約・キャンセルは失敗する状態** | 公開 API |
| ビジター予約 | `/api/visitor/verification` が DB に触れる前に 503（`VISITOR_CODE_SECRET` が Production にない、または32文字未満）。DB 適用後も、この変数を入れるまでビジター予約は使えない | 公開 API（空のリクエスト1回） |
| 今後のレッスン | 8件（11/30〜12/05）、予約0件 | 公開 API |
| バンドルとツール | バンドル `fdd2e210…63ac7f12cd`、migration 7本、ツール5つ＋`Invoke-ProdRelease.ps1` のハッシュが §2 と一致（両方の作業フォルダ）。`e993bd9` 以降、`supabase/`・`scripts/release/` の変更なし | Claude |
| PostgREST | Unhealthy（§0.3 の例外。中断条件つき） | オーナー |
| Spend Cap / PITR | Spend Cap 有効、PITR 無効（§7-15・16） | オーナー |

**P-1〜P-3 で未確認の項目**（R-2 の前にオーナーが画面で確認する。どれかが条件を満たさなければ中止）

| # | 項目 | 条件 |
|---|---|---|
| P-1 | Database → Backups：最新の日次バックアップ | 24時間以内（11/26 04:48 JST を確認済み。当日に再確認） |
| P-1 | Database → Backups → Point in time | **無効**（2026-11-26 記録済み）。戻せるのは最新の日次バックアップの時点まで（§7-16） |
| P-1 | Organization → Billing / Usage | 「Restricted」や猶予期間のバナーがない（使用量の警告は了承済み）。Spend Cap は有効（§7-15） |
| P-1 | Logs → PostgREST | `Failed to load the schema cache`・接続エラーがない |
| P-2 | Vercel → Settings → Environment Variables（値は表示しない） | Production に §0「環境変数」の必須の変数がある。**`VISITOR_CODE_SECRET` は未登録（S-3 で追加する）**。`SMTP_FROM` はコードで使っていないので不要 |
| P-2 | 同上：`SUPABASE_SERVICE_ROLE_KEY` の対象環境 | 2026-11-26 は **All Environments**（Preview・Development にも本番のキー）。以前、画面から対象環境を変更できなかったため、**今回は変更・削除しない**。受付再開の後に §0.6 で Production だけに移す（§7-18） |
| P-3 | Vercel → Settings → Environments → Production | Branch Tracking が `main`（push で Production にデプロイされているので、実質的に確認済み） |
| P-3 | Deployments（Production）→ Current | **S-2 の直前に**コミット（2026-11-26 夜は `5e0042c`）と Source が Git であることを記録する |

**手順**（★ は本番の変更。Claude は各工程の直前に案内し、結果を確認してから次に進む）

| # | 操作 | 確認すること | 失敗・中止のとき |
|---|---|---|---|
| S-1 | 利用者とスタッフに案内する（§3.1 の条件1・3。スタッフには管理画面・同期・カレンダー編集の停止と、R-9 のテストメールのこと） | 済んだ | – |
| S-2 | Precheck（読み取り）：`pwsh -File C:\dev\anandayoga-app\scripts\release\Invoke-ProdRelease.ps1 -Mode Precheck` | ハッシュ5つが §2 と一致、`RESULT: all 4 criteria passed`、目印 0/15、`booking window`（`lessons_future=8` 前後・`reservations_on_future_lessons=0`）、出力フォルダ名 | **中止**（何も変わっていない） |
| S-3 ★ | Vercel → Settings → Environment Variables（値はチャットに貼らない）：<br>① **Production** に `MAINTENANCE_MODE` = `full` を追加（Preview・Development には付けない）<br>② `VISITOR_CODE_SECRET` が **Production だけ・Sensitive** で登録されていることを確かめる（**オーナー承認済み 2026-11-26**。前日までに §0.5 の手順で追加してよい。まだなら、ここで追加する）<br>**`SUPABASE_SERVICE_ROLE_KEY` は変更・削除しない**（受付再開の後に §0.6 で行う）<br>①②とも S-4 の Redeploy で反映される | 保存された。① の値が `full`。② の対象が Production だけ | 中止するなら ① を削除する（② は残してよい。動いているデプロイには影響しない） |
| S-4 ★ | Vercel → Deployments → **Current**（S-2 の直前に記録したコミット。2026-11-26 夜は `5e0042c`、Source が Git）→ **Redeploy**（ブランチ・コミットは変えない。「Use existing Build Cache」は外す）。**git の push はしない。`5f8896d` など古いデプロイは選ばない** | Ready。Current が**同じコミット**の新しいデプロイ。トップの画像が `/_next/image` 経由で、画面下に固定フッター（MENU 62px）がある（Claude が確認） | ビルドの失敗：本番は前のデプロイ（`off`）のまま、DB は未変更。原因を確認し、S-5 に進まない |
| S-5 | メンテナンスの確認（Claude が公開 URL で確認） | `/api/maintenance` が `{"mode":"full",...}`、`/booking` がメンテナンス画面、トップにメンテナンスのバナー、`/api/lessons` が 503 | `full` にならなければ S-6 に進まない |
| S-6 ★ | 適用：`pwsh -File C:\dev\anandayoga-app\scripts\release\Invoke-ProdRelease.ps1 -Mode Apply -ExpectedBundleSha256 fdd2e2102cd03c97d14fe04e0e96f45e9ca380c88c9e9c4b22803463ac7f12cd`（最後に `APPLY <project-ref>`） | `RELEASE APPLIED AND VERIFIED`。出力フォルダ名を控える | 自動で元に戻る。`full` のまま原因を調べる（§5） |
| S-7 | (a) `-Mode Postcheck -BaselineDir <S-6 の出力フォルダ>`（読み取り）<br>(b) §4.1 の API 確認（anon キーだけ） | (a) 7項目すべて合格（指紋一致）<br>(b) `rpc/server_now` と `lessons?select=id,booking_deadline,cancel_deadline` がどちらも 200 | **中断**。`full` のまま（§5。スキーマの再読み込みはオーナーの承認が必要） |
| S-8 ★ | `MAINTENANCE_MODE` を `off` にする（または削除）→ Deployments → **Current**（S-4 のデプロイ。コミットは S-2 で記録したもの）→ **Redeploy** | Ready。`/api/maintenance` が `off`、`/api/lessons` の `server_now` が `+00:00` で終わり、レッスンに `booking_deadline` がある。画像最適化と固定フッターが残っている。`/api/visitor/verification` に空のリクエストを1回送ると **400**（入力エラー。503 なら `VISITOR_CODE_SECRET` が反映されていない）（Claude が確認） | `full` に戻して Redeploy |
| S-9 | §6.3 の確認（§0.3 のテストデータの方針。Googleカレンダーの予定は作らない） | 記録する | `writes` または `full` に戻し、§3.1 の条件5 |
| S-10 | 受付の再開を案内する | – | – |

**作業日時（オーナー決定 2026-11-26）**：2026-11-27 の朝。**当日の日次バックアップの完了を確認してから** S-3 以降を行う。S-1 の準備と S-2 の Precheck（読み取り）は前夜に行ってよく、朝にも S-2 をもう一度行う（Apply も内部で同じ確認をするが、`full` にする前に止められるようにするため）。

**S-1 の文例**（オーナーが送る。方法と時刻はオーナーが決める。ほかの利用者の名前や予約の内容は書かない）

利用者向け：

> 【オンライン予約システムのメンテナンスのお知らせ】
> 11月27日（金）[開始時刻]〜[終了時刻]ごろ、システムのメンテナンスを行います。この間は、WEB予約・キャンセル・マイページがご利用いただけません。
> 現在、WEB予約がうまく完了しない状態が続いており、ご不便をおかけしております。メンテナンスの終了後にご利用いただけるようになります。お急ぎのご予約は、[電話・LINE など]で承ります。
> 終了しましたら、改めてお知らせいたします。

スタッフ向け：

> 11/27（金）[開始時刻]〜[終了時刻]に、予約システムのメンテナンスをします。
> ・この間は、管理画面の操作、Googleカレンダーの同期ボタン、Googleカレンダーの予定の追加・変更・削除をしないでください。
> ・電話や LINE で予約を受けた場合は、内容を控えておいてください（再開後に管理画面から代理予約します）。
> ・動作確認のため、テスト会員の予約とキャンセルの確認メールが、スタッフ用の受信箱に2通届きます（件名に予約・キャンセル、名前に「テスト」）。対応は不要です。
> ・終了したら連絡します。

**戻し方の補足**：Instant Rollback は引き続き使いません。受付を止める・戻すのは `MAINTENANCE_MODE` と、**Current（同じコミット）の Redeploy** で行います。`e993bd9`・`5f8896d`・`19eb277` などの古い Git デプロイには戻しません（アプリのコードはリリースAと同じで、戻す利点がなく、画像最適化と固定フッターが消えます）。データは §5.1 のとおりです。

### 0.5 `VISITOR_CODE_SECRET` の追加（オーナー承認済み 2026-11-26）

**登録しても、今の本番には影響しません。** 環境変数は次の Redeploy（S-4）から反映されるからです。前夜に登録した場合、S-4 まで `main` への push・デプロイをしません。

**1. 値を作る**（オーナーが自分の PowerShell 7 で。暗号学的に安全な乱数 32 バイト → 44文字）

```powershell
$b = [byte[]]::new(32); [System.Security.Cryptography.RandomNumberGenerator]::Fill($b); [Convert]::ToBase64String($b) | Set-Clipboard; [Array]::Clear($b, 0, 32); Remove-Variable b
```

- 値は画面に表示されず、クリップボードにだけ入ります。PowerShell の履歴に残るのはコマンドだけで、値は残りません。
- 値をチャット・メモ・ファイル・Git に貼らないでください。保管も不要です（失っても、作り直して Redeploy すればよい。影響は、発行済みで未使用の確認コードが無効になることだけ）。
- Windows のクリップボード履歴（Win + V）が有効な場合、貼り付けた後に Win + V でその項目を削除します。

**2. Vercel に登録する**

1. Vercel → プロジェクト `anandayoga-booking-2025` → Settings → Environment Variables → Add New（Add Environment Variable）。
2. Key：`VISITOR_CODE_SECRET`、Value：Ctrl + V。
3. Environments：**Production だけ**にチェック（Preview・Development は外す）。
4. **Sensitive をオンにする**。オーナーの言う「Secret」は、今の Vercel では Sensitive のスイッチです（旧方式の「Secret」（`@名前` で参照する仕組み）は廃止済みで、使いません）。Sensitive にすると、保存後は値を画面で読めません。
5. Save。**「Redeploy」を促す表示が出ても押さない**（S-4 で行う）。
6. 一覧で `VISITOR_CODE_SECRET` の対象が Production だけで、Sensitive になっていることを確かめます。
7. PowerShell で `Set-Clipboard -Value ' '` を実行し、クリップボードを消します。

**3. 確認**（S-8 の後に Claude が行う）：`/api/visitor/verification` に空のリクエストを1回送ると 400（今は 503）。DB には何も書き込まれません。

### 0.6 `SUPABASE_SERVICE_ROLE_KEY` を Production だけに移す（受付再開の後。別の承認で行う）

**今回の S-1〜S-10 では、この変数を変更・削除しません。** 予約機能の復旧が先です。この節は、受付再開（S-10）と動作確認が終わった後に、オーナーの承認を得てから行います。

**現状と危険**（§7-18）

- Vercel では All Environments（Production・Preview・Development）が対象です。どのブランチの Preview デプロイも、本番DBを RLS なしで操作できます。`vercel env pull` をすると、本番のキーがローカルの `.env` に書かれます。
- GitHub のデプロイ記録に Preview は1件もありません（2026-11-25）。リモートのブランチは `main` だけです。**`main` 以外のブランチを GitHub に push しない限り、Preview は作られません。** この運用を、移行が終わるまで続けます。
- この PC の `C:\dev\anandayoga-app\.env.local.cloud-backup-20261117`（Git の対象外。コミット履歴なし）に、本番の service_role キーが平文で残っています。Windows の `BUILTIN\Users` が読め、`CodexSandboxUsers` が変更できる権限です（2026-11-26、値は見ずに確認）。

**手順**（★ は本番の変更。オーナーが行い、Claude は各工程の直前に案内する）

| # | 操作 | 確認すること |
|---|---|---|
| K-1 | Vercel → Deployments を Preview で絞り込み、Preview のデプロイが0件であることを記録する。Settings → Environment Variables で、この変数が Sensitive かどうか、Shared（チームの共有変数）と表示されていないかを記録する | 記録した。Shared の場合はチームの設定画面で対象を変える（以下の K-3 の代わり） |
| K-2 | まず編集を試す：変数の「…」→ Edit → Environments で Preview と Development を外して Save | 保存できたら K-4 へ（K-3 は不要） |
| K-3 ★ | 編集できない場合：作り直す。<br>① Supabase → Project Settings → API Keys で service_role（secret）キーをコピーする（チャット・ファイルに貼らない）<br>② Vercel で既存の `SUPABASE_SERVICE_ROLE_KEY` を削除する<br>③ すぐに Add New：Key は同じ名前、Value は ① を貼る、**Production だけ**、**Sensitive** → Save<br>④ クリップボードを消す（§0.5 と同じ） | 一覧で対象が Production だけ。②〜③ の間も、動いている本番は前の設定のまま（環境変数は Redeploy で初めて反映される）。**③ の前に Redeploy しない** |
| K-4 ★ | Deployments → Current（同じコミット）→ Redeploy | Ready。`/api/lessons` が 200 でレッスンを返す（このキーを使う API。失敗すると 500）。管理画面で会員一覧が開く |
| K-5 | 失敗したとき | K-3 の ③ をやり直す（値の貼り間違い）。直るまで `MAINTENANCE_MODE=writes` にして Redeploy してよい |
| K-6 | ローカルの平文のコピーを片付ける：`.env.local.cloud-backup-20261117` を、オーナーだけが読める `C:\Users\okono\anandayoga-verify` に移すか、削除する（**オーナーが判断。Claude は削除しない**） | ファイルがリポジトリのフォルダにない |
| K-7 | （任意。別の承認）キーの入れ替え：Supabase の新しい API キー（`sb_secret_…`）を作り、K-3 と同じ方法で Production に入れて動作を確かめてから、古い service_role キーを無効にする。キーが Preview・Development・平文のファイルにあった期間の危険をなくすため。**JWT シークレットの入れ替えは anon キーとログイン中の全員に影響するので使わない** | ローカル環境で、新しい形式のキーでアプリが動くことを先に確かめる |

### 読み取りで確認した本番の状態（2026-11-25）

> 2026-11-26 の時点で古くなっています。現状は §0.1 を見てください。

| 項目 | 結果 |
|---|---|
| サイト | 200。旧コードのまま（`/api/me` と `/api/maintenance` は 404） |
| 管理者API | 認証なしは 401（安全な状態） |
| Supabase | Auth の health は 200。REST（lessons の公開読み取り）は 200 |
| Auth の設定 | メール確認はオフ（予定どおり）、新規登録は有効 |
| Vercel Preview | GitHub のデプロイ記録に Preview は1件もない。リモートは `main` だけで、リリースブランチは未 push |
| バックアップ・使用量・プロジェクトの状態 | 管理画面でしか確認できない → 手順 P-1 |

### 必須項目（リリースの前に必要）

1. Supabase：プロジェクトが Healthy で、組織の使用量の上限を超えていない（P-1）。**2026-11-26 は Usage Limits の警告が継続中**。制限（Restricted など）がかかっていないことを当日も確認する
2. Supabase：最新の日次バックアップの時刻と、PITR の有無を記録した。**復元テストは未実施のまま進めることを了承した**（§7-1）（P-1）
3. Vercel Production の環境変数がそろっている（P-2）
4. Vercel Preview の環境変数に、本番の service_role キーが入っていない。入っている場合は、少なくともリリースブランチを push しない運用にする（P-2）
5. Vercel の Production Branch が `main` である（P-3）
6. リリース当日の事前チェック（読み取り）が4項目すべて合格（R-2）
7. `dev@melonworks.me` の管理者権限は**設定済み。再設定しない**。適用前後のデータ指紋は、当日の事前チェックの値を基準に比べる
8. 養成講座ページ：一体型下部CTA、専用description、リクエストホスト別OGP画像、外枠480px統一を含む最終コミットをリリース対象として再確定する
9. **Supabase：PostgREST が Healthy**（2026-11-26 は Unhealthy）。Unhealthy が続く場合は、原因が分かるまでリリースしない（P-1、R-2）。**2026-11-26：オーナー判断で例外として進める（§0.3 の中断条件つき）**
10. 本番の現状（§0.1）を当日の朝にもう一度確かめた。とくに Vercel の Current のデプロイが、P-3 で記録したものから変わっていない
11. 利用者への告知の条件（§3.1）を確認し、必要な告知を済ませた

### リリース後でもよい項目

- 養成講座ページの実機確認（R-9 の動作確認に含めてもよい）と、画像の軽量化
- ドメイン `ananda-yogaschool.com` の切り替え（**メールの MX を分離してから**、旧 URL の転送とあわせて別の作業として行う。[ryt200-program-migration.md](ryt200-program-migration.md) §4）

- メール確認（Confirm email）を有効にする（[email-confirmation.md](email-confirmation.md) §5、§7.5）
- Gmail で SPF と DKIM を確認し、DMARC を追加し、送信数の上限を確認する
- iPhone（Safari）と Android（Chrome）の実機でヘッダーを確認する（当日の動作確認でも可）
- `dev@melonworks.me` の `profiles.full_name` を管理画面から登録する（任意。今は Auth の表示名が代わりに表示される）
- 既存の lint エラー、開発用シードの日付ずれ、A-2・A-4 の開発
- （任意）CLI の migration 履歴を合わせる。本番の構造ファイルと集計CSVは、30日後に削除する

### オーナーが1操作ずつ実行する手順

**事前（当日より前でも可。どれも本番を変更しません）**

| # | 操作 | 確認すること |
|---|---|---|
| P-1 | Supabase の管理画面：プロジェクトの状態（Healthy か。**PostgREST を含む各サービス**）、Database → Backups（最新のバックアップ時刻と PITR）、Organization → Usage（上限を超えていないか、制限がかかっていないか）を見る | 結果を記録する。PostgREST が Unhealthy なら、Logs と status.supabase.com で原因を確認する（再起動はしない） |
| P-2 | Vercel → Settings → Environment Variables：**Production** に必要な変数があるか（値は見なくてよい）。**Preview** の対象に本番の `SUPABASE_SERVICE_ROLE_KEY` が含まれていないか | 下の「環境変数」表 |
| P-3 | Vercel → Settings → Environments → Production（古い画面では Settings → Git）：Production Branch が `main` か。Deployments（Production で絞り込み）：**Current** のデプロイの Source（CLI か Git か）、作成日時、作成者を記録する。Redeploy・Promote・Instant Rollback は押さない | 記録する（2026-11-26：リリースブランチ由来の CLI デプロイ。§0.1） |
| P-4 | （先に §0.2 のフォルダの権限を直す）`pwsh -File C:\dev\anandayoga-app\scripts\release\Invoke-ProdRelease.ps1 -Mode Precheck`（読み取りだけ） | 表示されるハッシュが §2 と一致し、`RESULT: all 4 criteria passed` |

**当日**（作業時間の目安は45分。承認が必要な操作は ★）

> **2026-11-26 夕方以降は §0.4 の S-1〜S-10 で行います。** main はすでにリリースAのコードを含む（2026-11-26 夜は `5e0042c`）ため、R-4 の merge・push は実行しません。

| # | 操作 | 確認すること |
|---|---|---|
| R-1 | 利用者に作業時間を案内し、スタッフに管理画面・同期・カレンダー編集を止めてもらう | 完了 |
| R-2 | P-4 と同じ事前チェック（読み取り）をもう一度実行する。Supabase の画面で **PostgREST が Healthy** であることも見る | 4項目すべて合格。`booking window` の値を記録する（2026-11-26 は `lessons_future=9`）。`reservations_on_future_lessons` が0でない場合は §3.1 の条件2。PostgREST が Unhealthy なら、ここで中止（何も変わっていない） |
| R-3 | ★ Vercel → Environment Variables → **Production** に `MAINTENANCE_MODE` = `full` を追加して保存する（再デプロイはまだしない） | 保存された。**R-4 に進まずに中止する場合は、この変数を削除する**（残すと、次の Redeploy で本番がメンテナンス画面になる） |
| R-4 | ★ リリースブランチを `main` に取り込み、push する（→ Vercel が本番を自動デプロイ）：<br>`git -C C:\dev\anandayoga-app switch main`<br>`git -C C:\dev\anandayoga-app merge --ff-only release/2026-11-db-hardening`<br>`git -C C:\dev\anandayoga-app push origin main` | push が成功し、`main` が確定したコミットになっている |
| R-5 | Vercel のデプロイが Ready になるまで待つ。Deployments の Current が、**Source が Git（`main`、確定したコミット）**の新しいデプロイに替わったことを確認する（CLI デプロイのままではない）。次の3点を確認する：<br>・`https://anandayoga-booking-2025.vercel.app/api/maintenance` が `{"mode":"full",...}` を返す<br>・`/booking` がメンテナンス画面になる<br>・トップページにメンテナンスのバナーが出る | 3点とも確認できた |
| R-6 | ★ 適用：`pwsh -File C:\dev\anandayoga-app\scripts\release\Invoke-ProdRelease.ps1 -Mode Apply -ExpectedBundleSha256 fdd2e2102cd03c97d14fe04e0e96f45e9ca380c88c9e9c4b22803463ac7f12cd`（最後に `APPLY <project-ref>` を入力） | `RELEASE APPLIED AND VERIFIED`（7項目すべて合格）。出力フォルダ名を控える |
| R-7 | **`MAINTENANCE_MODE=full` のまま**、(a) DB のカタログと (b) API の両方を確認する。同期・予約・受付再開はまだ行わない。<br>(a) `-Mode Postcheck -BaselineDir <R-6 の出力フォルダ>`（読み取りだけ）<br>(b) **API 経由の確認**（§4.1。読み取りだけ）：PostgREST が新しい関数を認識しているか | (a) 7項目すべて合格（データ指紋は R-6 の適用前と一致）<br>(b) `rpc/server_now` が 200 で時刻を返し、`lessons?select=id,booking_deadline,cancel_deadline` が 200。**404・400 のままなら R-8 に進まない**（§5「API が新しい関数を認識しない」） |
| R-8 | ★ Vercel：`MAINTENANCE_MODE` を `off` にする（または削除する）→ Deployments → 最新の本番デプロイ（**R-4 の Git デプロイ**。CLI デプロイではない）→ Redeploy | Ready になったら、`/api/maintenance` が `off` を返す。`/api/lessons` の `server_now` が `+00:00` で終わり（DB の時刻）、レッスンに `booking_deadline` がある |
| R-9 | §6.3 の動作確認をする。Googleカレンダー同期を1回実行し、テスト会員で予約とキャンセルを行い、実機でヘッダーを確認する。**ここから先は lessons・reservations などが正しく変わるため、データ指紋の比較はしない** | すべて問題ない |
| R-10 | 利用者とスタッフに、受付の再開を案内する | 完了 |

**途中で止まった場合**は §5 に従います。R-6 で失敗した場合は自動で元に戻るので、**`full` のまま**原因を調べます。Instant Rollback は使いません（戻し方は §5.1）。`full` が予定の時間を超えて続く場合は、§3.1 の条件4で利用者に案内します。

### 環境変数（Vercel Production）

| 必要 | 変数 |
|---|---|
| 必須 | `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`（`NEXT_PUBLIC_` を付けない）、`NEXT_PUBLIC_APP_URL`（`https://anandayoga-booking-2025.vercel.app`） |
| 必須 | `VISITOR_CODE_SECRET`（32文字以上のランダム値。ないとビジター予約は 503）。**2026-11-26 は未登録**（公開 API の 503 で確認） |
| 必須 | `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`ADMIN_EMAIL`（Xserver） |
| 機能ごと | `GOOGLE_CALENDAR_API_KEY`、`GOOGLE_CALENDAR_ID`（同期）、`MICROCMS_API_KEY`（ニュース）、Instagram 関連 |
| 当日だけ | `MAINTENANCE_MODE`：R-3（S-3）で `full`、R-8（S-8）で `off` または削除 |
| **設定しない** | `SMTP_TRANSPORT_MODE`、`DEV_ADMIN_*`、`DEV_MEMBER_*`、`DEV_SUPABASE_URL`、`GOOGLE_CALENDAR_API_BASE_URL` |
| 不要 | `SMTP_FROM`（コードで使っていない。送信元は `SMTP_USER`。Xserver では認証ユーザーと送信元を同じにするのが安全なので、このままでよい） |

**コードから確認した、未設定のときの動き**（2026-11-26）

| 変数 | 読む場所 | 未設定・不正なとき |
|---|---|---|
| `VISITOR_CODE_SECRET` | `lib/server/visitor.ts`（32文字未満は無効） | ビジター予約の開始・確認・再送の3つの API が、DB に触れる前に 503。会員の予約には影響しない。値を変えると、発行済みの確認コード（10分程度で失効）が使えなくなるだけ |
| `MAINTENANCE_MODE` | `lib/server/maintenance.ts`（リクエストごと） | 未設定・空・`off` は通常どおり。**知らない値は `full` 扱い**（安全側に止まる）。変更は Redeploy で反映 |
| `SMTP_FROM` | なし | 影響なし |
| `SUPABASE_SERVICE_ROLE_KEY` | `lib/server/supabase-admin.ts`（サーバーだけ） | 未設定だと管理 API・同期・ビジターの API がエラー。**Preview・Development に入っていると、どのブランチのプレビューでも本番DBを全権限で操作できる** |
| `NEXT_PUBLIC_APP_URL` | `lib/server/visitor.ts` の `appUrl()` | 未設定だと、ビジターのキャンセルリンクが `http://127.0.0.1:3000` になる。登録済みか P-2 で確認する |

- `VISITOR_CODE_SECRET` の作り方と登録：§0.5。
- `SUPABASE_SERVICE_ROLE_KEY` を Production だけに移す手順：§0.6（受付再開の後。今回のリリースでは変更しない）。

---

## 1. 検証済みの内容（2026-11-24）

| 項目 | 結果 |
|---|---|
| 本番スキーマの再現 | 本番の構造とロールを取得し（読み取りのみ・個人情報なし）、隔離したローカルDBに復元しました。構造・権限の14項目が本番と完全に一致しました |
| データ | 本番と同じ件数・内訳の架空データに、古いデータの特殊ケースを加えました |
| 適用 | `data protection OK`。データ指紋の9項目が前後で一致しました |
| 権限監査 | `PASS \| 0 finding(s); 42 privileges checked` |
| テスト | 総合テスト 31/31、phase1 16/16、local-app 30/30、phase15 16/16、phase16 10/10、単体テスト 6/6 |
| 適用ツール | §2 のツールを、ローカルDBで試しました（下の表） |
| メンテナンスモード | 旧DB＋新コード＋`full` で書き込み0件、画面はメンテナンス表示（8/8）。そのまま適用して7項目 合格。DB側の停止で、ブラウザからの直接の書き込みも 42501 で拒否（[maintenance-mode.md](maintenance-mode.md) §5） |

適用ツールで試した内容（すべて想定どおりに動作しました）：

| 状況 | 結果 |
|---|---|
| ハッシュが違う | DBに接続する前に停止しました |
| 確認入力を間違えた | 何も適用せずに中止しました |
| 有効な予約が重複している | 事前チェックで停止しました |
| 通常の適用 | 合格条件7項目がすべて合格しました |
| 2回目の適用 | 事前チェックで停止しました |
| 長いクエリがロックを持っている | `lock timeout` で全体が元に戻り、データ指紋は一致したままでした。原因を取り除いて再実行すると、合格しました |

---

## 2. 使うファイルとハッシュ

### migration バンドル

バンドルは `node scripts/build-migration-bundle.mjs` で毎回作り直します。中身が同じなら、同じハッシュになります。

| 対象 | SHA-256 |
|---|---|
| **バンドル全体** | `fdd2e2102cd03c97d14fe04e0e96f45e9ca380c88c9e9c4b22803463ac7f12cd` |
| 202611170001_phase0_private_member_data.sql | `e27ef591d867dbad…` |
| 202611170002_least_privilege_public_tables.sql | `85a734b76796fa14…` |
| 202611170003_phase1_reservation_rpc.sql | `4609352d502ab191…` |
| 202611170004_phase1_member_admin_notes.sql | `993499a635a1fe34…` |
| 202611170005_phase15_visitor_verification.sql | `a0d345e6e1651f1c…` |
| 202611170006_phase16_visitor_privacy_conversion.sql | `a4c8362ffe8382d0…` |
| 202611200001_release_hardening.sql | `7c66a57ca84932b2…` |

migration を1文字でも変えると、バンドルのハッシュが変わります。その場合は、ローカル検証からやり直して値を更新します。

### ツール（実行時に表示される先頭16桁と照合します）

| ファイル | SHA-256（先頭16桁） |
|---|---|
| `scripts/release/release-db.sh` | `0bfeff609ce2dd99` |
| `scripts/release/evaluate-release.mjs` | `1d6b2a96ea4a34e4` |
| `supabase/verification/prod_state_check.sql` | `c72b87fdb2540095` |
| `supabase/verification/prod_data_fingerprint.sql` | `54a22afa4254a694` |
| `supabase/verification/release_privilege_audit.sql` | `b437c926a826895c` |
| `scripts/release/Invoke-ProdRelease.ps1`（起動するスクリプト。実行時には表示されない） | `c55c6809fad87de9` |

2026-11-26 21:40 JST に、`C:\dev\anandayoga-app` と `C:\dev\anandayoga-release`（どちらも `5e0042c` 以降）で、バンドル全体・migration 7本・上の6ファイルのハッシュがすべて一致することを再確認しました。

`.gitattributes` で改行コードを LF に固定しているので、チェックアウトしてもハッシュは変わりません。

### ツールの安全設計（`scripts/release/Invoke-ProdRelease.ps1`）

- **パスワード**：画面に表示しない入力で受け取り、プロセスの環境変数にだけ置きます。`docker run` には変数名だけを渡すので、コマンドラインに秘密情報は出ません。
- **実行環境**：Docker イメージは ID で固定しています。リポジトリの SQL とスクリプトは、読み取り専用でマウントします。
- **暗号化**：TLS が必須です。CA 証明書がある場合は、接続先が本物かどうかまで検証します（`verify-full`）。
- **読み取りのモード**：すべて `BEGIN TRANSACTION READ ONLY` の中で実行します（接続プーラーが接続時の読み取り専用指定を中継しないため）。
- **適用の前提**：バンドルのハッシュの照合、事前チェックの全項目合格、`APPLY <project-ref>` の入力がそろったときだけ実行します。
- **出力**：毎回新しいフォルダ `C:\Users\okono\anandayoga-verify\release\<日時>-<モード>\` に書き出します。このフォルダはリポジトリの外で、あなただけが読み書きできます。中身は件数・md5・定義・判定だけです。

---

## 3. 予約受付の停止

### 本番の現状（2026-11-24 の読み取り結果）

> **2026-11-26 に変わりました。** 本番はリリースブランチの CLI デプロイ（新コード）になり、今後のレッスンは9件です。現状は §0.1 を見てください。下の記録は、当時の状態として残します。

- ブラウザ（anon・authenticated）からの書き込みは、全テーブルで GRANT がなく、拒否されます。
- その結果、**今の本番アプリ（旧コード）では、会員の予約・キャンセル、管理画面でのレッスンとお知らせの編集、Googleカレンダー同期が、すでに動いていない可能性が高い**状態です。
- 今後のレッスンは0件です（`lessons_future=0`）。最後の予約は 2026-02-02 です。
- **2026-11-24 の追加調査で、本番は Git の HEAD（58d12f4）ではないことが分かりました。** 本番で動いているのは、Phase 1.5 時点の作業ツリーを Git を通さずにデプロイしたものと推定されます。
  - 推定の根拠：`/api/visitor-reserve` が 410 を返す、`/api/me` がない、`/api/admin/users` が認証を要求する。
  - このコードは、本番DBにまだない RPC と列を前提にしています。そのため、レッスン一覧（`/api/lessons` が 502）、予約、キャンセル、ビジター予約、管理画面の大部分が動きません。
  - `/api/admin/users` は認証を要求します（401）。認証のない旧版が動いているのは HEAD だけで、本番ではありません。

### 当日の止め方：メンテナンスモード（A-3、追加の費用なし）

詳しくは [maintenance-mode.md](maintenance-mode.md) を参照してください。

1. **前日までに**、お知らせや Instagram などで作業時間（30〜45分程度）を案内します。
2. **作業の直前に**、スタッフに伝えます。
   - 管理画面を操作しない。
   - Googleカレンダー同期を実行しない。
   - カレンダーに新しい予定を入れない。
3. **新しいコードを `MAINTENANCE_MODE=full` で先にデプロイします**（§4 の手順2〜3）。
   - アプリ画面はメンテナンス画面になり、Next.js のAPIへの書き込みはすべて 503 になります。管理者も例外ではありません。
   - 旧DBへのブラウザからの書き込みは、もともと権限がなく拒否されます。
   - ローカルで「旧DB＋新コード＋`full`」を確認し、書き込みが0件であることを確かめました。
4. **事前チェック**の表示 `booking window: lessons_future=… reservations_on_future_lessons=…` を確認します。
   - 2026-11-26 は `lessons_future=9`、予約は0件です。今の本番では RPC がないため、会員は予約できません。
   - `reservations_on_future_lessons` が0でない場合は、その予約者に影響しないかを確認してから進めます（§3.1 の条件2）。
5. **適用中**（実測は1秒未満）：バンドルが1つのトランザクションでロックを取るため、同時に来た書き込みは待つか、5秒で中止されます。中途半端な状態は外から見えません。
6. **適用してから `off` に戻すまでの間**：アプリは `full` のままです。
   - ログイン済みの人が Supabase の API を直接呼ぶと、新しい RPC は実行できます。
   - ただし、RPC が定員・締切・本人確認をすべて判定するので、不整合なデータは作られません。
   - **2026-11-26 時点では今後のレッスンが9件あるため、この間に本物の予約が入る可能性があります**（正しい予約として扱います）。その場合、R-7 のデータ指紋は `reservations` と `reservations_active` だけが変わります。変わった項目がそれだけで、予約の内容が正しければ、適用の失敗ではありません。

以前の手順（旧コードのまま適用し、すぐにデプロイする）と比べて、旧コードと新しいDBが混ざる時間がなくなります。

2026-11-26 の時点では、本番はすでに「新コード＋旧DB」です。新コードは旧DBでも、レッスン一覧と同期は動くように作ってあります（予約などは失敗し、データは書き込まれません）。R-4 で同じ系統のコードを `full` でデプロイし直すので、R-4〜R-6 の間に新しい組み合わせの危険は増えません。

### 3.1 利用者への告知が必要になる条件

告知の文面と方法（お知らせ、Instagram、LINE など）はオーナーが決めます。告知の文面に、ほかの利用者の名前や予約の内容は書きません。

| # | 条件 | 対応 |
|---|---|---|
| 1 | **リリース前に、本番で予約・キャンセルができない状態だと確認できたとき**（§0.1 の関数の確認、または P-4 の目印が未適用）。今後のレッスンが表示されている間は、利用者が予約を試みて失敗します | 「オンライン予約を一時停止中。予約は電話・LINE などで受け付ける」と案内する。アプリ側で止める場合は `MAINTENANCE_MODE=writes` または `full` と Redeploy が必要で、本番の変更なのでオーナーが判断する |
| 2 | 今後のレッスンに予約がある（`reservations_on_future_lessons` が0でない）、または「予約できない」という問い合わせがあったとき | 該当する予約者・問い合わせた人に個別に連絡し、予約の有無を確認する（管理画面が使えない場合は、電話・LINE で受け付けた内容を控えておき、リリース後に代理予約する） |
| 3 | リリース日が決まったとき | **前日まで**に作業時間（30〜45分）を案内する（R-1） |
| 4 | R-3 以降で中断し、`full` のまま予定の終了時刻を過ぎるとき | 「作業を延長している。再開時刻は改めて案内する」と案内する |
| 5 | R-9 で、予約・キャンセル・ビジター予約のどれかが動かないと分かったとき | `writes` または `full` に戻し（§5）、「予約機能を一時停止している」と案内する |
| 6 | Google カレンダーの削除が反映され、予約者がいるレッスンが「開催中止」になったとき | 管理者が予約者に個別に連絡する（自動のメールはない） |
| 7 | バックアップからの復元を決めたとき | バックアップ時刻より後の予約・登録が失われるため、該当しうる利用者に連絡する。復元の前に、管理画面で予約の一覧を控えておく（本番の個人情報をファイルに保存しない方針は守る） |

---

## 4. 当日の手順

| # | 作業 | 実行する人 | 本番への影響 |
|---|---|---|---|
| 0 | §6.1 の事前確認をすべて終える | オーナー | なし |
| 1 | 事前チェック（読み取り）：`pwsh -File scripts\release\Invoke-ProdRelease.ps1 -Mode Precheck` | オーナー | 読み取りだけ |
| 2 | Vercel → Settings → Environment Variables（**Production**）に `MAINTENANCE_MODE=full` を追加する | オーナー | なし（次のデプロイから有効） |
| 3 | **メンテナンス版のデプロイ**：リリースブランチを `main` に取り込み、本番にデプロイする。完了したら確認する：`/api/maintenance` が `full`、`/booking` がメンテナンス画面（503）、ログインせずに `POST /api/admin/users` を呼ぶと 503 | オーナー（承認後） | **デプロイ** |
| 4 | **適用**：`pwsh -File scripts\release\Invoke-ProdRelease.ps1 -Mode Apply -ExpectedBundleSha256 fdd2e2102cd03c97d14fe04e0e96f45e9ca380c88c9e9c4b22803463ac7f12cd` | オーナー（承認後） | **書き込み** |
| 5 | 表示が `RELEASE APPLIED AND VERIFIED`（7項目すべて PASS）であることを確認する | オーナー | なし |
| 6 | **`full` のまま**もう一度確認：`-Mode Postcheck -BaselineDir <手順4の出力フォルダ>` | オーナー | 読み取りだけ |
| 7 | **受付を再開する**：`MAINTENANCE_MODE=off` にして（または変数を削除して）Redeploy する。完了したら `/api/maintenance` が `off` を返すことを確認する（反映には1〜3分かかる。§6.2） | オーナー（承認後） | **デプロイ** |
| 8 | デプロイ後の確認（§6.3）。Googleカレンダー同期を1回実行する | オーナー | 通常の利用 |

**データ指紋を比べるのは手順4と6だけです。** 指紋は全件の内容（md5）を比べるため、手順7で受付を再開した後は、同期（lessons）、テスト予約（reservations）、新規登録（profiles・auth.users）で正しく変わり、`Postcheck` の指紋の項目は FAIL になります（残り6項目は再開後も確認できます）。手順6で指紋だけが FAIL のときは、`full` の間に Supabase を直接使った変更（新規登録など。§7-3）かどうかを、変わった項目名と件数で確認し、原因が分かるまで再開しません。

**手順6の時点では、R-7 の (b) API の確認も行います**（§4.1）。

手順4は、内部で次の順に進みます。

1. 事前チェックを読み取りだけで行い、4項目を判定します。
2. `APPLY <project-ref>` の入力を求めます。
3. バンドルを適用します。
4. 事後チェックを読み取りだけで行い、7項目を判定します。

### 合格条件

**事前チェック（4項目）**

1. migration の目印15項目が、すべて false（まだ何も適用されていない）。
2. 整合性チェック（セクション32）が、INFO を除いてすべて0。
3. anon は書き込みがすべて拒否され、読めるのは lessons・plans・announcements だけ。
4. `idle in transaction` のセッションがない。

### 4.1 API 経由の確認（R-7 の (b)。読み取りだけ）

Postcheck は DB のカタログ（`pg_proc` など）を見るので、**PostgREST がスキーマを読み直していなくても合格します**。そこで、PostgREST を通して新しい関数が見えるかを、別に確かめます。`full` の間は `/api/lessons` が 503 になるため、Supabase の API を直接呼びます。

使うのは **anon キー**だけです（公開してよい値。Vercel の `NEXT_PUBLIC_SUPABASE_ANON_KEY`、または Supabase → Project Settings → API Keys）。service_role キーやパスワードは使いません。`server_now` は `stable` で anon に実行権限があるため、GET で呼べます（何も書き込みません）。

```powershell
$u = 'https://<project-ref>.supabase.co'
$k = Read-Host 'anon key'
Invoke-WebRequest "$u/rest/v1/rpc/server_now" -Headers @{ apikey = $k } | Select-Object StatusCode, Content
Invoke-WebRequest "$u/rest/v1/lessons?select=id,booking_deadline,cancel_deadline&limit=1" -Headers @{ apikey = $k } | Select-Object StatusCode, Content
```

| 結果 | 意味 | 次 |
|---|---|---|
| 2つとも 200（時刻と、締切の付いた1行） | PostgREST が新しい関数を認識している | R-8 へ |
| `rpc/server_now` が 404（`PGRST202`）、または `lessons` が 400（`42703`） | **DB には関数があるが、API のスキーマキャッシュが古い** | **R-8 に進まない**。§5「API が新しい関数を認識しない」 |
| 5xx、またはタイムアウト | PostgREST 自体の障害 | **R-8 に進まない**。§5 の同じ行 |

`reserve_lesson` などの書き込み用の RPC は、ここでは呼びません（anon には権限がなく、呼べても予約が作られるため）。予約の確認は R-9 でテスト会員を使って行います。

**事後チェック（7項目）**

1. migration の目印15項目が、すべて true。
2. アプリが使う RPC に、欠けているものがない。
3. 整合性チェックが、すべて0。
4. 新しく作るオブジェクトが5つそろっている。
5. 書き込みの露出：anon は事前チェックと同じ。authenticated は profiles・reservations・user_tickets の読み取りが「本人の行だけ」で、書き込みはすべて拒否。
6. データ指紋の9項目が、適用前と完全に一致。
7. 権限監査が PASS。

---

## 5. 異常時の判断

| 状況 | 状態 | 対応 |
|---|---|---|
| 事前チェックが FAIL | 何も変わっていない | 原因を調べる。整合性チェックで0でない項目があれば、データを確認する（本番データは変更しない） |
| 手順3のメンテナンス版デプロイが失敗 | DB は変わっていない。本番は前のデプロイのまま | ビルドログを確認する。DB の適用には進まない |
| `lock timeout` などでバンドルが失敗（exit≠0） | **自動で元に戻っている**（ローカルで確認済み） | **`full` のまま**にする（新しいコードは旧DBでは動かない）。出力フォルダを保存し、セッション一覧（セクション33）を確認して、時間をおいて手順4からやり直す |
| 適用は成功したが、事後チェックが FAIL | 適用済み | **`full` のまま**にする。出力フォルダを保存し、FAIL の項目を確認する。データ指紋が一致していれば、データは無事 |
| `off` に戻した後、機能だけ不具合がある | データは無事 | `MAINTENANCE_MODE=writes` または `full` にして Redeploy し、修正版をデプロイする。ブラウザからの直接の書き込みもすぐ止めたい場合は、`supabase/maintenance/maintenance_on.sql` を使う（オーナーの承認が必要）。Instant Rollback は使わない（旧コードは新しいDBで動かない。2026-02-02 のデプロイには認証のない管理者APIが残っている） |
| 当日の事前確認で、PostgREST が Unhealthy、または Supabase の使用量の制限がかかっている | 何も変わっていない | **R-3 に進まない（延期）**。原因を確認する。再起動やプランの変更は本番の操作なので、オーナーが別に判断する |
| **API が新しい関数を認識しない**：R-7 の (a) は合格だが、(b) が 404・400、または 5xx | 適用済み。DB は正しいが、アプリからは新しい関数が見えない（このまま `off` にすると、予約がすべて失敗する） | **`full` のまま**にして、R-8 に進まない。数分おいて (b) をもう一度行う。それでも直らない場合の選択肢は、SQL Editor で `notify pgrst, 'reload schema';` を1回実行する、または Supabase の画面から再起動する、のどちらか。**どちらも本番の操作なので、オーナーの承認を得てから行う**。直るまで受付を再開しない。予定の終了時刻を過ぎる場合は §3.1 の条件4 |
| R-7 のデータ指紋で、`reservations` と `reservations_active` だけが変わった | 適用済み | `full` の間に本物の予約が入った可能性がある（今後のレッスンが9件あるため。§3 の手順6）。変わった項目と件数を確認し、正しい予約であれば失敗ではない。ほかの項目も変わった場合は、原因が分かるまで受付を再開しない |
| データ指紋が一致しない（理論上は起きない） | 適用済み | 受付をすべて止める。§7 の「復元テストは未実施」を前提に、Supabase の日次バックアップからの復元を判断する |

逆方向の migration（旧ポリシーに戻す）は用意していません。旧状態は、ブラウザからの書き込みがすべて拒否される状態なので、戻す利点もありません。

### 5.1 戻し方（2026-11-26 の本番の状態に合わせて見直し）

**Vercel の Instant Rollback は、どの段階でも使いません。** 戻り先になりうるデプロイは、どれも安全ではありません。

| 戻り先の候補 | 使わない理由 |
|---|---|
| 今の Current（2026-11-25 の CLI デプロイ。リリースブランチ由来） | Git のコミットと対応しないため、中身を確かめられない。開催中止の反映（リリースA）とバナー差し替えを含まない |
| それより前の CLI デプロイ（2026-11-24 頃の Phase 1.5 時点） | 旧DBではレッスン一覧が 502 になる。新しいDBとの組み合わせは検証していない |
| 2026-02-02 のデプロイ（`main` = `58d12f4` 相当） | 認証のない `/api/admin/users` が残っている（§7-2） |

段階ごとの戻し方：

| 段階 | 状態 | 戻し方 |
|---|---|---|
| R-3 の前に中止 | 何も変えていない | 何もしない。今の本番（新コード＋旧DB）のままで、予約は動かない（§0.1）。§3.1 の条件1を確認する |
| R-3 の後、R-4 の前に中止 | Production に `MAINTENANCE_MODE=full` があるだけ | 変数を削除する（Redeploy はしない）。今の CLI デプロイがそのまま動く |
| R-4・R-5 で失敗（デプロイの失敗） | DB は変わっていない。本番は前の CLI デプロイのまま | ビルドログを確認する。DB の適用には進まない。`main` は push 済みなので、修正版を `main` に追加して再デプロイする。**`main` の巻き戻し（force push）はしない** |
| R-6 の失敗 | 自動で元に戻っている。本番は `full` | `full` のまま原因を調べる（§5 の表） |
| R-6 の後（R-7 の失敗、API のキャッシュなど） | 適用済み。本番は `full` | `full` のまま。アプリを戻す必要はない（`full` の間、利用者は操作できない） |
| R-8 の後に、アプリの不具合 | 適用済み。受付中 | `MAINTENANCE_MODE=writes` または `full` にして、**Current（S-4・S-8 と同じコミットの Git デプロイ）を** Redeploy する。修正版を `main` に追加してデプロイする。古いコミットには戻さない |
| データに重大な問題 | 適用済み | 受付をすべて止める（`full`）。Supabase の日次バックアップからの復元を判断する（§7-1。§3.1 の条件7） |

---

## 6. チェックリスト

### 6.1 リリースの前（数日前〜当日の朝）

- [ ] Supabase：プロジェクトの状態が Healthy で、組織の使用量の超過警告が解消している（2026-11-26 は警告が継続中。少なくとも制限がかかっていないこと）。
- [ ] Supabase：**PostgREST が Healthy**（2026-11-26 は Unhealthy）。
- [ ] 本番の現状（§0.1）を確認し、利用者への告知の条件（§3.1）に当たるものがあれば対応した。
- [ ] Supabase → Database → Backups：最新の日次バックアップの時刻と、PITR が使えるかを記録した。
- [ ] Vercel：本番で今動いているデプロイ（Git 経由か CLI か）と作成日時を記録した。
- [ ] Vercel：プロジェクトが `anandayoga-booking-2025` の1つだけであることを確認した。GitHub には、ほかに3つのプロジェクトのデプロイ記録があり、今はどれも `DEPLOYMENT_NOT_FOUND` を返します。
- [ ] Vercel：`main` への push で本番に自動デプロイされることを前提に、リリースブランチを取り込む時刻を、DB の適用直後に合わせた。
- [ ] Vercel：**Preview 環境の環境変数が、本番の Supabase（とくに service_role キー）を指していない**。指している場合は、ブランチを push する前に止めるか、変数を分ける。
- [ ] リリースするコミットが決まっている：`npm run typecheck`、`npm test`、ローカルの結合テスト（phase1・local-app・phase15・phase16）がすべて合格している。
- [ ] `npm run build` が成功する。
- [ ] Vercel Production の環境変数（runbook §5.7 の表）を確認した。
  - `SUPABASE_SERVICE_ROLE_KEY` に `NEXT_PUBLIC_` が付いていない。
  - `VISITOR_CODE_SECRET` は32文字以上。
  - `SMTP_TRANSPORT_MODE` と `DEV_*` は設定されていない。
- [x] Supabase Auth の Site URL が `https://anandayoga-booking-2025.vercel.app` である。同じドメインの `/auth/update-password` と `/mypage` へ移動できる（2026-11-24 確認）。
- [x] Supabase Auth の独自 SMTP（Xserver）でメールが届く：パスワード再設定メールが Gmail の受信トレイに届き、`/auth/update-password` に移動した（2026-11-25、本番のログイン画面から送信、パスワードは未変更。[email-confirmation.md](email-confirmation.md) §7.4.1）
- [ ] （推奨）Gmail で SPF と DKIM が PASS であることを確認し、DMARC のレコード（`p=none`）を追加した
- [ ] Authentication → Rate Limits のメール送信数の上限と、Xserver の送信上限を確認した（アプリのメールも同じアカウントから送る）
- [ ] スタッフと利用者への作業時間の案内が済んでいる。
- [ ] `C:\Users\okono\anandayoga-verify\certs\prod-ca-2021.crt` がある。

### 6.2 デプロイ（2回）

- [ ] 1回目（手順3）：`MAINTENANCE_MODE=full` を Production に設定してからデプロイする。完了後に `/api/maintenance` が `full` を返すことを確認するまで、DB の適用には進まない。
- [ ] 2回目（手順7）：手順4で `RELEASE APPLIED AND VERIFIED`、手順6で7項目合格を確認したあとで、`MAINTENANCE_MODE=off` にして Redeploy する。
- [ ] 環境変数の変更は、**再デプロイしないと反映されない**（Vercel の仕様）。Redeploy が完了するまでは前の設定のまま動く。
- [ ] Vercel の Build Logs にエラーがない。
- [ ] デプロイの URL とコミットを記録した。

### 6.3 デプロイの後

| 区分 | 確認項目 |
|---|---|
| 認証 | 会員のログイン・ログアウトができる／管理者のログイン後 `/admin` に移動する／パスワード再設定メールのリンクが開く／`/api/dev/admin-login` と `/ui-preview` が 404 になる |
| 管理API | ログインせずに `/api/admin/users` を呼ぶと 401 になる（旧コードの穴が閉じていることの確認） |
| メンテナンス | `/api/maintenance` が `off`／画面上部にメンテナンスのバナーが出ていない／`supabase/maintenance/maintenance_status.sql` が `OFF (normal)` |
| 同期 | 管理画面から Googleカレンダー同期を1回実行し、今後のレッスンが表示される |
| 開催中止 | テスト用の予定を作って同期 → テスト会員で予約 → Google で予定を削除 → 同期。予約ページから消え、マイページと管理画面に「開催中止」が出て、予約の行が残る。**削除が反映されない場合は、APIキーでは削除情報を取得できていない**（レッスンは残るだけで、誤中止は起きない）。結果を記録する |
| 予約 | テスト会員で予約するとマイページに表示される／同じレッスンへの二重予約は拒否される／満席は拒否される |
| キャンセル | マイページからキャンセルできる（行は cancelled として残る）／締切後はボタンが無効になる |
| 管理操作 | 会員一覧／予約者一覧／出席の登録と取消／代理予約（定員超過は確認のうえ）／代理キャンセル／お知らせの作成・編集・削除／予約があるレッスンは削除が拒否される |
| ビジター | 確認コードのメールが届く／予約できる／キャンセルリンクが動く |
| 養成講座 `/program` | スマホと PC で FV・2コース・料金・特典が表示される／開催カレンダーのモーダルが開閉する／右端の「養成講座無料相談会」が Google フォームを、「LINEで無料相談」が LINE を開く／申込ボタンがフォームを開く／ヘッダーと MENU がほかのページと同じように動く |
| SEO | ページのソースで、title と canonical（`https://ananda-yogaschool.com/...`）を確認する／`/robots.txt` が `Disallow: /`（vercel.app ではこれが正しい）／レスポンスヘッダーに `X-Robots-Tag: noindex, nofollow`／LINE などで共有したとき、ページの title と description が出る（画像はドメインを切り替えるまで出ない） |
| 権限 | 会員で `/admin` を開くと拒否される／ブラウザの Network タブに `/rest/v1/` の 4xx・5xx が出ない |
| ログ | Vercel のログで 5xx が増えていない／Supabase の API ログで 401・403 が急に増えていない |
| データ | データ指紋は受付再開前（手順6）に確認済み。ここでは比べない／`auth.users` と profiles の件数差が0（ビジター用アカウントだけが残っていないか） |

テスト会員とテスト予約は、キャンセル済みとして残します（削除しません）。

### 6.4 後処理

- [ ] **リリースの後に**、メール確認（Confirm email）を有効にする。手順は [email-confirmation.md](email-confirmation.md) の §5 と §7.5。
  - 本番の設定変更なので、オーナーの承認が必要。
  - リリース前に有効にすると、今の本番のコードでは新規登録の後に「登録が完了しました」と表示されてしまう。

- [ ] 受付の再開をスタッフと利用者に案内した。
- [ ] `C:\Users\okono\anandayoga-verify\prod-schema`・`prod-state`・`release` を、保管期限（例：30日）が来たら削除する。
- [ ] （任意。承認が必要）CLI の migration 履歴を合わせる：runbook §5.8。

---

## 7. 残っているリスク

1. **本番バックアップからの復元テストは、実施していません。**
   - 費用をかけない方針のため、「Restore to new project」（月額 $10.18）は使っていません。本番の個人情報をローカルに保存しない方針のため、データの論理バックアップも取っていません。
   - 検証したのは「本番と同じ構造と権限、架空データ」での適用です。本番データそのものでの適用と復元は検証していません。
   - 適用後に重大な問題が見つかった場合の戻し方は、Supabase の日次バックアップからの復元（プロジェクト全体を巻き戻す）だけです。**実際に戻せるか、どれくらい時間がかかるかは確認していません。** バックアップ時点より後の変更は失われます。
   - この危険を小さくするための対策：適用は1つのトランザクションで、失敗すれば自動で元に戻ります。COMMIT の前にデータ保護（件数と md5）を確認します。本番の件数は少なく（予約16件、会員6名）、最後の予約は2月です。適用の直前に日次バックアップの時刻を確認します。
2. **`main` の HEAD（58d12f4）の `/api/admin/users` には認証のチェックがありません。** 今の本番には該当しません（2026-11-24 に、書き込みが起きない方法で 401 を確認しました）。ただし、次の操作をすると、この版が本番に戻ります。
   - Vercel で 2026-02-02 のデプロイに Instant Rollback する、または Redeploy する。
   - リリースブランチを取り込まずに `main` へ push する。

   これらの操作は行わないでください。修正済みのコードは `release/2026-11-db-hardening` ブランチにあります（未 push）。
   - 2026-11-26 追記：今の Current は 2026-11-25 の CLI デプロイ（リリースブランチ由来）です。Instant Rollback の戻り先は、どれも安全ではありません（§5.1）。
3. **メンテナンスモードには限界があります**（[maintenance-mode.md](maintenance-mode.md) §1）。
   - `full` の間も、ログイン済みの人が Supabase の API を直接呼べば、新しい RPC は実行できます。RPC が定員・締切・本人確認を判定するので、不整合なデータは作られません。2026-11-24 は今後のレッスンが0件でしたが、**2026-11-26 は9件あり、`full` の間に本物の予約が入る可能性があります**（§3 の手順6、§5）。
   - Supabase Auth を直接呼ぶ新規登録も、アプリ側では止められません。
   - Vercel で環境変数を切り替えるたびに、再デプロイ（1〜3分）が必要です。
4. **本番の PostgreSQL は 17.6、検証環境は 17.12** です。Auth・Storage の内部のバージョンも違う可能性があります。
5. **migration の後に追加される関数は、PUBLIC 経由で anon が実行できます**（runbook §6-1）。今後の migration では、関数ごとに権限を外す必要があります。
6. **Supabase 組織の使用量超過の警告**が続いているため、プロジェクトが制限を受けると作業が中断する可能性があります（2026-11-26 も警告が継続中）。
7. **本番の Auth は、メールアドレスの確認なしで新規登録できる設定**です（`mailer_autoconfirm=true`、新規登録は有効）。リリース後は、確認されていないアドレスでも登録して予約できます。メール確認を有効にするかどうかは、運用と合わせて判断します（本番の設定変更なので承認が必要）。
8. **Google カレンダーの削除通知は、本番で未検証です。** APIキーで削除済みの予定（`showDeleted`）を取得できるかは、R-9 で初めて確認します。取得できない場合、削除したレッスンが予約ページに残り、予約もできます（誤って中止になることはありません）。その間は、管理画面でレッスンを削除するか、予約者に連絡して対応します。
9. **管理者が RPC（`admin_reserve_lesson`）を直接呼ぶと、中止レッスンへの代理予約を完全には防げません。** 画面では、直前に DB の状態を確認して止めますが、確認と予約の間に同期が走る場合も含めて、DB では拒否しません。会員とビジターの予約は DB が拒否します。DB で防ぐには8本目の migration が必要です（7本の適用後に検討）。
10. **`local-app` の4件は、開発DBでは失敗したままで、未解決です。** 既存の開発データが原因と考えられます。2026-11-25 に隔離環境で、次のことを確かめました。
    - 同じコードで、日付の新しいシードでは 30/30。
    - レッスンの日付を8日前にずらすと、レッスン一覧の2件と「キャンセルメール」（`DEADLINE_PASSED`）が同じ理由で失敗する。
    - 日付を戻して開発会員の予約をキャンセル済みにすると、「予約メール」（`Reservation not found`）が失敗する。テストが並び順を指定せずに1件を選ぶためで、開発DBで選ばれる行もキャンセル済みであることを、読み取りだけで確認した。
    - 今回の変更による不具合を示す結果はありません。テストがシードの日付に依存する問題は残っています。
11. **検証DB（本番と同じ構造）での適用ツール `Invoke-ProdRelease.ps1` の再実行は未実施です。** バンドルとツールのハッシュは検証済みの値（§2）と一致し、隔離環境では migration 一式の適用に成功しました（適用ツールは使っていません）。メール確認のテストは、開発環境では設定がオフのため未実施ですが、隔離環境で 12/12 でした。**本番の Auth でのメール確認は未検証です。**
12. **今の本番は「新コード＋旧DB」で、予約・キャンセルなどが動いていない可能性が高い状態です**（§0.1）。リリースが終わるまで続きます。今後のレッスンが9件表示されているので、利用者が予約を試みて失敗します（データは書き込まれません）。告知の判断は §3.1 の条件1。
13. **PostgREST が Unhealthy です**（2026-11-26）。今の 400・404 とは別の問題と考えられますが、適用後にスキーマを読み直さないと、新しい関数が API から見えません。バンドルには `notify pgrst` を入れていません（Supabase の自動の読み直しに頼っています）。R-7 の (b) で確かめ、直らない場合は受付を再開しません（§5）。
14. **今の本番デプロイは、Git を通さずに CLI で作られました。** 中身はコミットと対応しないため、確かめられません。R-4 の Git デプロイで置き換えます。この PC には Vercel CLI のログイン情報が残っているので、**リリースが終わるまで `vercel --prod` などで本番にデプロイしない**でください。
    - 2026-11-26 追記：解消済み。本番は Git 由来のデプロイ（夜の時点で `5e0042c`）です。`vercel --prod` を使わない方針は続けます。
15. **Supabase の Spend Cap が有効です**（2026-11-26）。費用は増えませんが、無料枠・プランの上限を超えると、プロジェクトが制限（Restricted）され、API や DB が止まる可能性があります。Usage Limits の警告も続いています（§7-6）。**S-6 の途中で制限がかかると、適用ツールは失敗して自動で元に戻り、本番は `full` のままになります**（データは壊れません）。S-2 の直前に Billing / Usage で制限がないことを確かめます。
16. **PITR（ポイントインタイム復元）は無効です**（2026-11-26）。戻せるのは最新の日次バックアップ（毎日 04:48 JST ごろ）の時点だけで、それ以降の変更は失われます。対策：
    - 適用は1トランザクションで、失敗すれば自動で元に戻ります。COMMIT の前にデータ保護を確認します。
    - S-2 の直前に、最新の日次バックアップが24時間以内であることを確かめます。日次バックアップの**直後**（朝）に作業すると、失われうる範囲が最小になります。
    - 今後のレッスンの予約は0件で、`full` の間はアプリからの書き込みが止まります。
    - 復元テストは未実施のままです（§7-1）。
17. **PostgREST が Unhealthy のまま進めます**（§7-13、§0.3 の例外）。S-7 (b) で新しい関数が API から見えなければ、受付を再開しません。スキーマの再読み込み・PostgREST の再起動は、オーナーの承認が必要な本番操作です。
18. **本番の service_role キーが、Production 以外にもあります**（2026-11-26）。リリースAの後も、§0.6 が終わるまで残ります。
    - Vercel の `SUPABASE_SERVICE_ROLE_KEY` が All Environments。Preview のデプロイと `vercel env pull` に本番のキーが渡ります。以前、画面から対象環境を変更できず、今回のリリースでは変更しません（オーナー判断）。
    - この PC の `.env.local.cloud-backup-20261117` に平文のコピーがあり、PC のほかのユーザーとサンドボックスが読める権限です。
    - 当面の対策：`main` 以外のブランチを GitHub に push しない（Preview を作らない）、`vercel env pull` をしない。
    - 根本の対策：§0.6（Production だけに移す、平文のコピーを片付ける。任意でキーを入れ替える）。
