# 本番リリース手順書（DB migration ＋ Vercel デプロイ）

- 版：2026-11-25（§0 に最終確認とリリース対象を追加）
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
| 開発DB | local-app 26/30（4件は開発用シードの日付が過去になったため。以前と同じ件数） | 既知 |
| 未実施 | email-confirmation（ローカルの Auth がメール確認オフのため、テスト自身が実行を拒否する） | – |
| 未実施 | 検証DBでの `Invoke-ProdRelease.ps1` の再実行（検証用コンテナが今はない）。バンドルとツールのハッシュは §2 と一致し、権限監査は開発DBで PASS | – |

リリースAの注意：

- 中止レッスンへの会員・ビジターの予約は DB（RPC）が拒否します。**代理予約の停止はアプリの画面で行います**（直前に DB の状態を再確認）。管理者が RPC を直接呼んだ場合は止まりません。DB での拒否は、7本とは別の migration が必要なため次回以降に検討します。
- 「要確認」と表示されたレッスンは中止になっていません。管理者が予約者を確認し、予約を移したうえで管理画面から削除します。
- 説明欄の `[[ANANDA-ROSTER-BLOCK-BEGIN]]`〜`[[ANANDA-ROSTER-BLOCK-END]]` は公開側に出ません。リリースBの書き込みは、必ずこの目印を使います。**目印の外に手で書いた氏名は隠せません。**

### 読み取りで確認した本番の状態（2026-11-25）

| 項目 | 結果 |
|---|---|
| サイト | 200。旧コードのまま（`/api/me` と `/api/maintenance` は 404） |
| 管理者API | 認証なしは 401（安全な状態） |
| Supabase | Auth の health は 200。REST（lessons の公開読み取り）は 200 |
| Auth の設定 | メール確認はオフ（予定どおり）、新規登録は有効 |
| Vercel Preview | GitHub のデプロイ記録に Preview は1件もない。リモートは `main` だけで、リリースブランチは未 push |
| バックアップ・使用量・プロジェクトの状態 | 管理画面でしか確認できない → 手順 P-1 |

### 必須項目（リリースの前に必要）

1. Supabase：プロジェクトが Healthy で、組織の使用量の上限を超えていない（P-1）
2. Supabase：最新の日次バックアップの時刻と、PITR の有無を記録した。**復元テストは未実施のまま進めることを了承した**（§7-1）（P-1）
3. Vercel Production の環境変数がそろっている（P-2）
4. Vercel Preview の環境変数に、本番の service_role キーが入っていない。入っている場合は、少なくともリリースブランチを push しない運用にする（P-2）
5. Vercel の Production Branch が `main` である（P-3）
6. リリース当日の事前チェック（読み取り）が4項目すべて合格（R-2）
7. `dev@melonworks.me` の管理者権限は**設定済み。再設定しない**。適用前後のデータ指紋は、当日の事前チェックの値を基準に比べる
8. 養成講座ページ：一体型下部CTA、専用description、リクエストホスト別OGP画像、外枠480px統一を含む最終コミットをリリース対象として再確定する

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
| P-1 | Supabase の管理画面：プロジェクトの状態（Healthy か）、Database → Backups（最新のバックアップ時刻と PITR）、Organization → Usage（上限を超えていないか）を見る | 結果を記録する |
| P-2 | Vercel → Settings → Environment Variables：**Production** に必要な変数があるか（値は見なくてよい）。**Preview** の対象に本番の `SUPABASE_SERVICE_ROLE_KEY` が含まれていないか | 下の「環境変数」表 |
| P-3 | Vercel → Settings → Git：Production Branch が `main` か。Deployments：今の本番デプロイ（CLI で作られたもの）の日時を記録する | 記録する |
| P-4 | `pwsh -File C:\dev\anandayoga-app\scripts\release\Invoke-ProdRelease.ps1 -Mode Precheck`（読み取りだけ） | 表示されるハッシュが §2 と一致し、`RESULT: all 4 criteria passed` |

**当日**（作業時間の目安は45分。承認が必要な操作は ★）

| # | 操作 | 確認すること |
|---|---|---|
| R-1 | 利用者に作業時間を案内し、スタッフに管理画面・同期・カレンダー編集を止めてもらう | 完了 |
| R-2 | P-4 と同じ事前チェック（読み取り）をもう一度実行する | 4項目すべて合格。`booking window` の値を記録する |
| R-3 | ★ Vercel → Environment Variables → **Production** に `MAINTENANCE_MODE` = `full` を追加して保存する（再デプロイはまだしない） | 保存された |
| R-4 | ★ リリースブランチを `main` に取り込み、push する（→ Vercel が本番を自動デプロイ）：<br>`git -C C:\dev\anandayoga-app switch main`<br>`git -C C:\dev\anandayoga-app merge --ff-only release/2026-11-db-hardening`<br>`git -C C:\dev\anandayoga-app push origin main` | push が成功し、`main` が確定したコミットになっている |
| R-5 | Vercel のデプロイが Ready になるまで待つ。次の3点を確認する：<br>・`https://anandayoga-booking-2025.vercel.app/api/maintenance` が `{"mode":"full",...}` を返す<br>・`/booking` がメンテナンス画面になる<br>・トップページにメンテナンスのバナーが出る | 3点とも確認できた |
| R-6 | ★ 適用：`pwsh -File C:\dev\anandayoga-app\scripts\release\Invoke-ProdRelease.ps1 -Mode Apply -ExpectedBundleSha256 fdd2e2102cd03c97d14fe04e0e96f45e9ca380c88c9e9c4b22803463ac7f12cd`（最後に `APPLY <project-ref>` を入力） | `RELEASE APPLIED AND VERIFIED`（7項目すべて合格）。出力フォルダ名を控える |
| R-7 | **`MAINTENANCE_MODE=full` のまま** `-Mode Postcheck -BaselineDir <R-6 の出力フォルダ>`（読み取りだけ）。同期・予約・受付再開はまだ行わない | 7項目すべて合格（データ指紋は R-6 の適用前と一致） |
| R-8 | ★ Vercel：`MAINTENANCE_MODE` を `off` にする（または削除する）→ Deployments → 最新の本番デプロイ → Redeploy | Ready になったら、`/api/maintenance` が `off` を返す |
| R-9 | §6.3 の動作確認をする。Googleカレンダー同期を1回実行し、テスト会員で予約とキャンセルを行い、実機でヘッダーを確認する。**ここから先は lessons・reservations などが正しく変わるため、データ指紋の比較はしない** | すべて問題ない |
| R-10 | 利用者とスタッフに、受付の再開を案内する | 完了 |

**途中で止まった場合**は §5 に従います。R-6 で失敗した場合は自動で元に戻るので、**`full` のまま**原因を調べます。Instant Rollback は使いません。

### 環境変数（Vercel Production）

| 必要 | 変数 |
|---|---|
| 必須 | `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`（`NEXT_PUBLIC_` を付けない）、`NEXT_PUBLIC_APP_URL`（`https://anandayoga-booking-2025.vercel.app`） |
| 必須 | `VISITOR_CODE_SECRET`（32文字以上のランダム値。ないとビジター予約は 503） |
| 必須 | `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`ADMIN_EMAIL`（Xserver） |
| 機能ごと | `GOOGLE_CALENDAR_API_KEY`、`GOOGLE_CALENDAR_ID`（同期）、`MICROCMS_API_KEY`（ニュース）、Instagram 関連 |
| 当日だけ | `MAINTENANCE_MODE`：R-3 で `full`、R-8 で `off` または削除 |
| **設定しない** | `SMTP_TRANSPORT_MODE`、`DEV_ADMIN_*`、`DEV_MEMBER_*`、`DEV_SUPABASE_URL`、`GOOGLE_CALENDAR_API_BASE_URL` |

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
   - 0 であれば、予約できる枠がありません。
   - 0 でない場合は、その予約者に影響しないかを確認してから進めます。
5. **適用中**（実測は1秒未満）：バンドルが1つのトランザクションでロックを取るため、同時に来た書き込みは待つか、5秒で中止されます。中途半端な状態は外から見えません。
6. **適用してから `off` に戻すまでの間**：アプリは `full` のままです。
   - ログイン済みの人が Supabase の API を直接呼ぶと、新しい RPC は実行できます。
   - ただし、RPC が定員・締切・本人確認をすべて判定するので、不整合なデータは作られません。
   - 今後のレッスンが0件のため、予約できる枠もありません。

以前の手順（旧コードのまま適用し、すぐにデプロイする）と比べて、旧コードと新しいDBが混ざる時間がなくなります。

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
| データ指紋が一致しない（理論上は起きない） | 適用済み | 受付をすべて止める。§7 の「復元テストは未実施」を前提に、Supabase の日次バックアップからの復元を判断する |

逆方向の migration（旧ポリシーに戻す）は用意していません。旧状態は、ブラウザからの書き込みがすべて拒否される状態なので、戻す利点もありません。

---

## 6. チェックリスト

### 6.1 リリースの前（数日前〜当日の朝）

- [ ] Supabase：プロジェクトの状態が Healthy で、組織の使用量の超過警告が解消している。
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
3. **メンテナンスモードには限界があります**（[maintenance-mode.md](maintenance-mode.md) §1）。
   - `full` の間も、ログイン済みの人が Supabase の API を直接呼べば、新しい RPC は実行できます。RPC が定員・締切・本人確認を判定し、今後のレッスンは0件なので、実害はないと判断しています。
   - Supabase Auth を直接呼ぶ新規登録も、アプリ側では止められません。
   - Vercel で環境変数を切り替えるたびに、再デプロイ（1〜3分）が必要です。
4. **本番の PostgreSQL は 17.6、検証環境は 17.12** です。Auth・Storage の内部のバージョンも違う可能性があります。
5. **migration の後に追加される関数は、PUBLIC 経由で anon が実行できます**（runbook §6-1）。今後の migration では、関数ごとに権限を外す必要があります。
6. **Supabase 組織の使用量超過の警告**が続いているため、プロジェクトが制限を受けると作業が中断する可能性があります。
7. **本番の Auth は、メールアドレスの確認なしで新規登録できる設定**です（`mailer_autoconfirm=true`、新規登録は有効）。リリース後は、確認されていないアドレスでも登録して予約できます。メール確認を有効にするかどうかは、運用と合わせて判断します（本番の設定変更なので承認が必要）。
