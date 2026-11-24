# 本番DB正常化：事前検証結果と反映手順書

作成：2026-11-20。この文書の作業で本番DB・本番環境は一切変更していません。

## 0. 結論

- 本番のアプリは migration 0001〜0006 を前提にしています。本番DBは11/17のスナップショット時点で、そのどれも適用されていません。
- そのため、本番では次が失敗しているはずです。
  - `profiles` の403
  - 予約・キャンセル（RPCがない）
  - レッスン一覧（`booking_deadline` / `cancel_deadline` がない）
- スナップショットの時点では、`anon`（未ログイン）が `lessons`・`plans`・`announcements` を書き換えられる状態でした。GRANT ALL と `USING (true)` ポリシーが付いているためです。リリースでこれも解消します。
- 0001〜0006 は1トランザクションのバンドルにまとめて適用することを推奨します。ステージングでの結果は次のとおりです。
  - 既存データの指紋（件数とmd5）は適用前後で完全に一致しました。
  - 所要時間は約0.6秒でした。
  - 失敗した場合は、すべて元の状態に戻ることを確認しました。
- 本番の実際の状態はまだ確認できていません。最初に、§1の読み取り専用SQLの結果が必要です。

## 0.1 本番チェックの結果（2026-11-20 07:46 UTC）

### 書き込みの露出

| 対象 | 判定 |
|---|---|
| anon・authenticated の INSERT/UPDATE/DELETE | 全テーブルで **BLOCKED**（GRANTがない） |
| lessons・plans・announcements の SELECT | OPEN（公開情報なので意図どおり） |
| profiles・reservations・user_tickets | anon・authenticated とも、すべての操作が BLOCKED |

### 11/17スナップショットとの差分

- **GRANT**：lessons・plans・announcements の anon・authenticated の権限が、ALL から **SELECT のみ**に縮小されていました。
- **同じだったもの**：
  - 列・制約・インデックス・ポリシー（旧12本）
  - トリガー（`on_auth_user_created`）
  - 関数（`handle_new_user` だけ）
  - シーケンスの権限
  - DEFAULT PRIVILEGES
- この状態をステージングで再現し、9項目すべて本番と一致することを確認しました。

### データ

| 項目 | 結果 |
|---|---|
| 件数 | 会員6・auth.users 6・予約16（すべて confirmed）・レッスン18・回数券1・プラン5・お知らせ3 |
| 未来のレッスン | 0件（レッスンの最終更新は 2026-01-30） |
| 適用前チェック（32） | すべて0 |
| migration の目印（11） | すべて false |
| CLI の migration 履歴 | なし |

### 潜在的なリスク

旧ポリシー（`USING (true)`、`Users can update their own profile.`）は残ったままです。いまはGRANTがないため無効になっていますが、**403を直そうとしてGRANTだけを付けると、次のことが起きます**（ステージングで確認済み。確認後は巻き戻しました）。

- 会員が全員の profiles を読める。
- 会員が自分の role を admin に書き換えられる。

**リリースバンドル以外の方法で権限を戻さないでください。**

### 追加した migration

`202611200001_release_hardening` を追加しました。

- 本番のDEFAULT PRIVILEGESのため、0003・0006 で作る識別子シーケンスに anon・authenticated の権限が付いてしまうので、それを外します。
- `handle_new_user()` に `search_path` を固定します。
- バンドルは7ファイルになりました。

## 1. 本番DBの現状確認（読み取り専用）

ファイル：[supabase/verification/prod_state_check.sql](../supabase/verification/prod_state_check.sql)（2026-11-20b版）

- **SELECT文1つだけ**でできています。データを変更することはできません。
  - 使うのはカタログ・権限の参照関数と、固定のSELECTを渡す `query_to_xml` だけです。
- 結果は1回で出ます（セクションごとに1行。詳細はJSON）。SQL Editorでもpsqlでも使えます。
- 出力は件数・定義・真偽値だけです。氏名・メールアドレス・電話番号・メモ本文は出しません。

| セクション | 内容 |
|---|---|
| 01 / 02 | **書き込みの露出の判定**：テーブル×ロール（anon・authenticated）×操作ごとに、GRANTとRLSポリシーを合わせて判定（OPEN / CONDITIONAL / BLOCKED） |
| 03 | anon・authenticatedが使えるシーケンス |
| 10 / 11 | CLIのmigration履歴と、各migrationの目印となるオブジェクト15個 |
| 12 / 13 | アプリが呼ぶRPCの有無・EXECUTE権限と、`public` の全関数 |
| 14 / 15 | テーブルごとのRLS・GRANTと、すべてのポリシー |
| 16〜20 | 列、制約、インデックス、トリガー（`auth.users`）、DEFAULT PRIVILEGES |
| 30 / 31 | 件数と、データの形（集計値だけ） |
| 32 | 適用前チェック（INFO以外はすべて0であるべき） |
| 33 | 接続の状態 |

データの指紋：[prod_data_fingerprint.sql](../supabase/verification/prod_data_fingerprint.sql)（SELECT文1つ。件数とmd5だけ）

### 判定基準（すべて満たさなければリリースしない）

- **11**：すべて `false` であること。
  - 一部だけ `true` の場合は、途中まで適用された状態です。バンドルは実行前のチェックで中止しますが、個別に検討します。
- **16**：列構成が `supabase/schema_snapshot.sql` と一致すること。
- **19**：`auth.users` に `handle_new_user()` を呼ぶトリガーが1つだけあること。
- **32**：INFO以外がすべて0であること。

**02 で anon に `OPEN` の書き込みがある場合**は、リリースより先に緊急の修正を検討します（[supabase/emergency/20261120_block_public_writes.sql](../supabase/emergency/20261120_block_public_writes.sql)。§1.1を参照）。

### 1.1 緊急の修正（未適用。オーナーの承認後に実行する）

- **内容**：lessons・plans・announcements について、anonとauthenticatedのINSERT/UPDATE/DELETE/TRUNCATEと、シーケンスの権限だけを外します。
  - SELECTは残すので、公開スケジュールは表示されます。
  - データ・ポリシー・RLSは変更しません。
- **ステージングでの確認（11/17スナップショットの状態）**：
  - 適用前は、anonキーだけでお知らせのINSERTとレッスンのUPDATEができました。
  - 適用後は、どちらも42501で拒否されました。SELECTは200のままです。
  - データの指紋は変わりませんでした。
  - この修正の後でも、リリースバンドルは正常に適用でき、データも一致しました。
- **副作用**：リリースまでの間、管理画面からレッスン・プラン・お知らせを編集できなくなります。Google Calendar同期（service_role）は影響を受けません。

## 2. migrationの影響調査

`202611160001_initial_schema.sql` は本番では実行しません。中身は既存テーブルの定義そのものです。履歴に登録したい場合だけ `migration repair` を使います（§5 手順8）。

| 順 | ファイル | 変更対象 | 既存データへの影響 | 破壊的なSQL | 再実行 |
|---|---|---|---|---|---|
| 1 | `202611170001_phase0_private_member_data` | `is_admin()`（SECURITY DEFINER）を追加。profiles・reservations・user_ticketsでRLSを有効化し、REVOKE/GRANTし、既存ポリシーをすべてDROPして phase0_* を作成 | データの変更なし | DROP POLICY（旧ポリシー「Public profiles are viewable by everyone」などを削除。意図した変更） | 可能。ただし**0003の後に再実行すると、会員による予約の直接INSERTが復活する**（検証済み） |
| 2 | `202611170002_least_privilege_public_tables` | lessons・plans・announcementsの旧ポリシーをDROPし、閲覧は全員・書き込みは管理者だけにする。最終的なGRANTを設定 | データの変更なし | DROP POLICY・REVOKE（anonの書き込み権限を剥奪） | 1と同じ |
| 3 | `202611170003_phase1_reservation_rpc` | reservationsに5列を追加。statusをNOT NULLにし、CHECK制約3つとFK2つを追加。部分UNIQUEインデックス、`user_tickets` の非負CHECK、`reservation_events` 表、RPC 6個（SECURITY DEFINER）、authenticatedとservice_roleの書き込みREVOKE | statusがNULLの行を`confirmed`にする。**今回追加：** status=`cancelled` で `cancelled_at` がない旧データには `created_at` を入れ、理由に「legacy」と記録する（NULLを埋めるだけ） | ALTER COLUMN（SET NOT NULL）。DROP POLICY（phase0の書き込み系） | 不可（ADD CONSTRAINTで失敗する）。トランザクション内なので、失敗してもすべて戻る |
| 4 | `202611170004_phase1_member_admin_notes` | `member_admin_notes` 表（管理者専用）を作成。`profiles.notes` をコピーしてからNULLにし、CHECKで以後もNULLに固定 | メモを移動する。空白だけのメモは捨てる。コピー済みの行だけをNULLにし、残っていればCHECKで失敗して全体が戻る | `profiles.notes` のUPDATE（移動。列は残す） | 不可（ADD CONSTRAINT） |
| 5 | `202611170005_phase15_visitor_verification` | 締切関数、`server_now()`、`booking_deadline`/`cancel_deadline`（計算フィールド）、visitor系の表2つとRPC。`visitor_reserve_lesson` をDROP | なし | DROP FUNCTION（0003で作った旧ビジター用RPC） | 不可（関数の戻り値型の変更で失敗）。トランザクション内なので安全 |
| 6 | `202611170006_phase16_visitor_privacy_conversion` | `visitor_verifications.purpose` 列、`member_events` 表、`admin_convert_visitor_to_member`。visitor関数2つをDROPして再作成 | なし | DROP FUNCTION（同じ定義を再作成） | 不可（CREATE POLICYの重複で失敗） |
| 7 | `202611200001_release_hardening` | public の全シーケンスから anon・authenticated の権限を外す。`handle_new_user()` の `search_path` を固定し、EXECUTE を取り消す。postgres が今後作るテーブル・シーケンス・関数の DEFAULT PRIVILEGES から anon・authenticated を外す | なし | REVOKE・ALTER DEFAULT PRIVILEGES | 可能 |

重点確認した項目：

- **DELETE・TRUNCATE**：migrationの中には一つもありません。`admin_delete_lesson` は、管理者が実行したときに、キャンセル済みの予約とレッスンを削除するだけです。有効な予約があれば拒否します。
- **SECURITY DEFINER**：すべての関数に `set search_path = public, pg_temp` が付いています。
  - 内部関数（`_reservation_*`、`_visitor_*`、`_phase1_raise`）は、どのAPIロールにもEXECUTE権限がありません。
  - 本番のDEFAULT PRIVILEGES（新しい関数にALLをanonへ付与）の下でも、ステージングで確認したEXECUTE権限は、ローカルで設計した表と一致しました。
- **GRANT・REVOKE**：最終的な権限は表のとおりです。ステージングで確認しました。
  - anonは、profiles・reservations・user_tickets・内部表のどれにも権限がありません。
  - authenticatedが書き込めるのは、lessons・plans・announcements・member_admin_notesだけです（RLSで管理者に限定）。
- **失敗したときの復旧**：各ファイルもバンドルも、トランザクション1つです。エラーが起きると、自動的に適用前の状態へ戻ります（§3で確認済み）。
  - COMMITした後に戻す方法は§5-7を参照してください。

## 3. ステージングでの検証結果（2026-11-20）

### 環境

- スクラッチパッド上に、別のSupabaseスタックを作りました（`anandayoga-staging`、ポート55421〜55429）。既存のローカル環境とは独立しています。
- 本番相当のスキーマは、`schema_snapshot.sql` をそのまま投入して作りました。旧ポリシー、DEFAULT PRIVILEGES、GRANT行を含みます。
- 本番と同じく、profiles・reservations・user_ticketsの権限は `service_role` だけに付けました。
- 認証トリガー `on_auth_user_created` を付けました。

### テストデータ（非機密・旧アプリの形）

| 種類 | 内容 |
|---|---|
| 会員 | 12名（管理者1、会員11）。ビジタータグ・スタッフタグ・LINE ID・プランあり |
| メモ | `profiles.notes` に5件。空白だけのメモも1件 |
| レッスン | 21件（-10日〜+10日）。パーソナル・研修・定員2の満席レッスンを含む |
| 予約 | 28件。confirmed 18、attended 8、status NULL 1、旧cancelled 1。`used_ticket_id` 付きの予約も含む |
| その他 | 回数券2件（期限切れ・残り0を含む）、お知らせ2件 |

### 結果

| 項目 | 結果 |
|---|---|
| 読み取り専用チェックSQL（適用前・適用後） | 正常に動作。適用前は目印15個がすべてf、適用後はすべてt |
| データ指紋（profiles、メモ、予約、レッスン、回数券、プラン、お知らせ、auth.users） | 個別適用でもバンドルでも、**適用前後で完全に一致** |
| バンドルの適用時間 | 約0.6秒（データ数十件の場合） |
| 失敗時の巻き戻し（有効な予約の重複を混ぜて実行） | 0003で失敗し、**0001・0002の変更も含めてすべて戻った**（旧ポリシー12個、メモ6件がそのまま） |
| ロック競合（別セッションがreservationsを12秒間読み続ける） | `lock_timeout=3s` で3.6秒後に中止し、全体が戻った。再実行できる |
| 適用済みのDBへバンドルを再実行 | 実行前のチェックで中止し、何も変更しない |
| 会員ログインと本人情報だけの取得 | OK（RLSで本人の1行だけ） |
| 管理者ログイン（既存の管理者） | OK（`/admin` へ移動） |
| 予約確定（RPC） | OK |
| キャンセル | OK（行は残り、status=cancelled、監査ログ1件） |
| 締切後のキャンセル | `CANCEL_DEADLINE_PASSED` で拒否 |
| 定員制御（既存の満席レッスン） | `LESSON_FULL` で拒否。管理者は明示的なoverrideでのみ予約でき、監査ログに記録される |
| 二重予約の防止（旧データの予約と重複） | `ALREADY_RESERVED` で拒否 |
| 会員一覧（管理者の画面） | 既存会員がすべて表示され、RESTエラーなし |
| マイページ（既存会員の画面） | 名前と既存予約が表示され、RESTエラーなし |
| 出席登録と取り消し（既存の予約） | OK |
| 権限外アクセス | 会員による管理RPCは `FORBIDDEN`。予約の直接INSERTと自分の権限変更は 42501。anonによるprofiles・reservationsの読み取りは 42501。会員から管理者メモは見えない |
| 既存の結合テスト（ステージングに対して実行） | RLS 38/38、local-app 30/30、phase0 15/15、phase1 15/16、phase1.5 16/16、phase1.6 10/10 |

phase1で失敗した1件は、テストの前提によるものです。このテストは「`used_ticket_id` の付いた予約が0件」であることを確認しますが、旧データには回数券を使った予約があり、それがそのまま残っているためです。本番でも同じになるはずなので、問題ではありません。

再現に使ったファイルはスクラッチパッドにあり、リポジトリには入れていません。`fixtures.mjs`、`legacy-e2e.mjs`、`staging.env`、`supabase/config.toml` です。

## 4. profiles を直接参照している残りの箇所：実装方針

### 残っている箇所

管理画面の [app/(admin)/admin/page.tsx](../app/(admin)/admin/page.tsx) に2か所あります。

- 会員一覧：`profiles.select('*')`
- レッスンの予約者名：`lessons → reservations → profiles(full_name, email, member_number, tags)`

リリース後は、RLS（`is_admin()`）で管理者だけが読める状態になり、動作もします。ただし、`select('*')` は電話番号・LINE ID・ポイントなども管理者のブラウザへ返してしまいます。

### 方針（段階的に移行）

1. **リリース直後（変更なし）**
   - RLSとGRANTで「本人の行」か「管理者は全員」に限られます。
   - 一般会員がこれを使って他人の行を読めないことは、ステージングで確認済みです。
2. **次の改修：管理者向けの読み取りAPIを作る**
   - `GET /api/admin/members`
     - `requireAdmin` で認証と認可をし、サーバー内で `service_role` を使います。
     - 返す列は一覧に必要なものだけに絞ります（id、member_number、full_name、email、plan_id、tags、training_status、role、created_at）。
     - phoneとline_user_idは、詳細画面を開いたときだけ返します。
   - `GET /api/admin/lessons/:id/roster`（予約者一覧）
     - 返すのは予約ID、status、会員番号、氏名、タグだけです。メールアドレスは必要な画面だけにします。
     - SECURITY DEFINERのRPC `admin_lesson_roster(p_lesson_id)` にする案もあります。その場合は、関数の中で `is_admin()` を確認し、返す列を固定します。
   - ページングと `Cache-Control: private, no-store` を付けます。
   - 管理メモは `member_admin_notes` から、詳細画面を開いたときだけ取得します。
3. **移行が終わったら**
   - `phase0_profiles_select` から `or public.is_admin()` を外し、ブラウザから読めるのは本人の行だけにします。
   - 本人の行も `/api/me` 経由にすれば、authenticatedのSELECT権限そのものを外せます。

守ること：

- RLSは無効にしません。
- `service_role` はサーバーのルートの中でだけ使います。
- APIのレスポンスに含める列は、必ず明示して絞ります。`*` は使いません。

## 5. 本番反映の手順書（2026-11-21 確定版）

> **2026-11-24 更新：** 実行手順は [production-release-procedure.md](production-release-procedure.md) に置き換えました。
> - §5.4 の `psql "$PROD_DB_URL"` は、接続情報がコマンドの引数に残るため使いません。代わりに `scripts/release/Invoke-ProdRelease.ps1` を使います。
> - §5.1 のデータダンプと §5.2／§5.2B の復元テストは、費用と個人情報保護の方針により実施しません。代わりに、本番のスキーマと架空データで検証しました。そのため、**バックアップからの復元テストは未実施**です（残存リスク）。

保護の最優先対象は、本番の予約16件、会員6件、Authユーザー6件、回数券1件です（11/20時点）。

### 5.0 データを守る仕組み（すべてステージングで動作確認済み）

| 仕組み | 内容 |
|---|---|
| 1トランザクション | バンドル全体が1つのトランザクションです。途中でエラーが起きると、すべて元に戻ります。 |
| 適用前ガード | 適用済みのオブジェクトがあると、何も変更せずに中止します。 |
| **データ保護アサーション** | 開始時に、会員・Authユーザー（id・メール・パスワードハッシュ）・予約・回数券・レッスン・メモの件数とmd5を記録し、COMMIT直前にもう一度比較します。1件でも違えば中止し、すべて元に戻します。<br>予約を1件削除する改変版のバンドルで確認し、「28→27」を検出して全体が戻りました。 |
| 権限の最終確認 | 想定外の権限、シーケンスの権限、DEFAULT PRIVILEGES、`search_path` が1つでも異常なら中止します。 |
| ロック待ちの上限 | `lock_timeout=5s` を設定しています。長いクエリと競合した場合は中止して元に戻るので、再実行できます。 |

### 5.1 バックアップ（本番に対しては読み取りだけ）

前提：DockerとSupabase CLIが使えるPCで作業します。

1. ダッシュボード → Database → Backups で、日次バックアップとPITRの有無を記録します。プランによっては使えません。
2. 接続文字列を確認します（Project Settings → Database → **Session pooler** または Direct connection）。
   - パスワードはシェル履歴に残らない方法で入力してください。
   - 例：PowerShellなら `$env:PROD_DB_URL = Read-Host -MaskInput`
3. 3つのダンプを取ります。いずれも読み取りだけです。
   ```bash
   npx supabase db dump --db-url "$PROD_DB_URL" --role-only -f roles.sql
   npx supabase db dump --db-url "$PROD_DB_URL" -f schema.sql
   npx supabase db dump --db-url "$PROD_DB_URL" --data-only --use-copy --schema public,auth -f data.sql
   ```
   - データは `--schema public,auth` に限定します。Storageは使っていません。全スキーマを含めると、復元先のstorage表で権限エラーになります（ステージングで確認済み）。
   - `data.sql` に `profiles_member_number_seq` の `setval` があることを確認します。
4. `sha256sum roles.sql schema.sql data.sql > SHA256SUMS` でハッシュを残します。
5. ファイルは本番の個人情報（パスワードハッシュを含む）です。暗号化した場所に保管し、リポジトリやチャットには置かないでください。保管期限（例：リリース後30日）を決めておきます。
6. ダンプ直後に `prod_data_fingerprint.sql` を実行し、`fingerprint_backup.csv` として保存します。

### 5.2 別環境への復元と確認（本番とは別の、新しいSupabaseプロジェクト）

1. 本番と同じ組織に、空の新しいプロジェクト（例：`anandayoga-restore-test`）を作ります。そのプロジェクトのURLとキーは、どこにも設定しないでください。
2. 復元します。**必ず `restore_prelude.sql` を最初に入れてください。**
   ```bash
   psql "$RESTORE_DB_URL" -X --single-transaction -v ON_ERROR_STOP=1 \
     -f supabase/verification/restore_prelude.sql -f roles.sql -f schema.sql \
     -c "SET session_replication_role = replica" -f data.sql
   psql "$RESTORE_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/verification/restore_postcheck.sql
   ```
   - psqlがない場合は、SupabaseのSQL Editorではなく `docker run --rm -i postgres:17 psql ...` を使います。ファイルが大きく、SQL Editorには向きません。
   - **prelude がない場合**：新しいプロジェクトの初期権限のせいで、anonが `profiles`・`reservations` などに全権限を持った状態で復元されます。旧ポリシーの `USING (true)` と組み合わさって、全データが誰でも読み書きできる状態になります（ステージングで再現済み）。
   - **postcheck の内容**：`auth.users` のトリガーはダンプに含まれないので、ここで作り直します。あわせて、会員番号のシーケンスが既存データより後ろにあるかを確認します。
3. 復元先で `prod_data_fingerprint.sql` を実行します。**`fingerprint_backup.csv` と9行すべてが一致すること。**
4. 復元先で `prod_state_check.sql` を実行し、02・03・13〜20・30〜32 が本番の結果と一致することを確認します（`00_meta` と `33_activity` は除く）。
5. 復元先で、本番用のバンドルを実際に適用します（最終リハーサル）。
   - `NOTICE: data protection OK` が出ること。
   - 適用後の指紋がバックアップ時と一致すること。
   - `release_privilege_audit.sql` が `PASS` になること。
6. 確認が終わったら、復元先のプロジェクトを削除します。復旧手段は5.6を参照してください。

### 5.2B 復元テスト：Supabase「Restore to new project」（2026-11-21 確定版 rev.2）

5.2（pg_dumpとpsqlで手動復元）の代わりに使います。

**原則**

1. **自動ジョブの事前確認を必須にします。**
   - Data API をオフにしても、pg_cron・pg_net・Webhook・FDW などのDB内部の処理は外部と通信できます。
   - 本番で `restore_safety_check.sql` の 2〜8・11・12 がすべて OK であることが、復元の前提です。
   - 使うバックアップは、その確認結果と同じ状態のものに限ります。バックアップを取った後に拡張機能やジョブを変更していないことを、オーナーが確認します（本番は2月以降更新なし）。
2. **照合より先に、外部アクセスを遮断します。**
   - 復元直後に、まず次の2つを行います。照合SQLはその後です。
     - ダッシュボードで Data API をオフにする（新規登録もオフにする）。
     - `restore_copy_marker.sql` → `restore_copy_lockdown.sql` を実行する。
   - lockdown は、同じトランザクションの中で「復元直後の状態と指紋の保存」と「権限の全面剥奪」を行います。照合は保存した値を使うので、遮断が照合より後になることはありません。
   - ステージングでは、目印の作成からロックダウン完了まで約1秒でした。
3. **APIが閉じたことは、2つの方法で確認します。**
   - 1つ目：ダッシュボードで Data API がオフになっていること。
   - 2つ目：`scripts/check-copy-api-closed.mjs` で、REST のルート・REST のテーブル・GraphQL の3つすべてが `NOT SERVING` であること。
   - ステータスコードが200かどうかでは判定しません。PostgREST は、動いていても 401/404 と独自のエラー本文を返すためです。
   - 判定に使う手がかりは、PGRST や 42501 などのエラーコード、OpenAPI の本文、PostgREST 固有のヘッダー、配列やデータの本文です。
4. **データ保持の判定基準は、COPY 自身の指紋です。**
   - 基準：復元直後の指紋（lockdown が保存した `captured_fp`）。
   - 合否：COPY に適用した後の指紋が、基準と9行すべて一致すること。
   - 本番と COPY の指紋の比較は参考情報です。差がある場合は、バックアップを取った時刻より後の本番の更新で説明できるかを確認します。
5. **誤実行の防止**
   - 目印のスキーマ `zz_restore_copy` は、COPY にだけ作ります。
   - lockdown・relock・リハーサル用バンドルは、目印がないDBでは実行を拒否します。
   - 本番用バンドルは、目印があるDBでは実行を拒否します。
   - 本番で実行するのは、SELECT 1文だけの読み取りSQLに限ります。

**ステージングでの確認（API が開いた状態から開始）**

| 段階 | 結果 |
|---|---|
| 遮断の前 | 3つとも SERVING。テーブルのデータが返る |
| 目印とロックダウン（約1秒） | REST のテーブルが SERVING-DENIED（42501）になる |
| 保存した状態 vs 本番 | 全セクション SAME |
| 保存した指紋 vs 本番 | 一致 |
| リハーサル | `data protection OK` |
| データ保持（COPY の復元直後 vs 適用後） | 一致 |
| 権限監査 | PASS |
| relock 後 | REST のテーブルが再び DENIED |
| ロックダウンの二重実行 | 実行を拒否 |

**本番と COPY の比較に使うもの**

| 対象 | 本番 | COPY |
|---|---|---|
| 構造・権限 | `prod_state_check.sql` | `restore_copy_captured_state.sql`（ロックダウン前の値。全セクションを比較できる） |
| データ指紋 | `prod_data_fingerprint.sql` | `restore_copy_captured_fp.sql`（復元直後の値） |
| 自動処理 | `restore_safety_check.sql` | `restore_safety_check.sql`（ロックダウンの影響を受けない） |

ロックダウン中の COPY で `prod_state_check.sql` をそのまま実行すると、01・02・03・13・14 が本番と違って出ます。これは想定どおりで、比較スクリプトにもその旨の注記が出ます。

### 5.3 適用直前のチェック（本番・読み取りのみ）

1. `prod_state_check.sql` を実行します。
   - 11 がすべて false であること。
   - 32 がINFO以外すべて0であること。
   - 02 で anon の書き込みがすべて BLOCKED であること。
   - 33 に `idle in transaction` が残っていないこと。
2. `prod_data_fingerprint.sql` を実行し、`fingerprint_before.csv` として保存します。
   - `fingerprint_backup.csv` と違う場合は、バックアップの後にデータが変わっています。バックアップを取り直してください。
3. スタッフに作業開始を連絡します。Googleカレンダー同期と、管理画面での編集を止めます。

### 5.4 適用（承認を得てから実行）

```bash
node scripts/build-migration-bundle.mjs > release-202611.sql
# 先頭の sha256 を、レビュー済みの値と照合する
psql "$PROD_DB_URL" -X -v ON_ERROR_STOP=1 -f release-202611.sql
```

- 成功すると、`NOTICE: data protection OK: {...件数...}` が出て `COMMIT` します。
- `RELEASE ABORTED`、`lock timeout` などのエラーが出た場合は、何も変更されていません。結果を保存し、原因を確認してから判断します。

### 5.5 前後比較と合格条件（すべて満たすこと）

| 確認 | SQL | 合格条件 |
|---|---|---|
| データ | `prod_data_fingerprint.sql` | `fingerprint_before.csv` と**9行すべて完全に一致**（予約16、会員6、auth.users 6、回数券1、レッスン18、プラン5、お知らせ3、メモ0） |
| migration | `prod_state_check.sql` の 11・12 | 11 がすべて true。12 に MISSING がない |
| 書き込みの露出 | 同じく 02 | anon は lessons・plans・announcements の SELECT だけが OPEN、それ以外はすべて BLOCKED。<br>authenticated の profiles・reservations・user_tickets は SELECT が CONDITIONAL、書き込みは BLOCKED |
| 権限の全体 | `release_privilege_audit.sql` | 先頭行が `PASS \| 0 finding(s); 42 privileges checked` |
| 整合性 | `prod_state_check.sql` の 32 | INFO以外すべて0 |

ステージングでは、復元したコピーへの適用も含めて、このすべてを満たしました。

### 5.6 異常時の判断

| 状況 | 対応 |
|---|---|
| 適用中のエラー | 自動で元に戻る。何も変わっていないので、原因を確認して再判断する |
| 指紋の不一致（理論上は起きない） | 予約・管理画面の受付を止め、差分のデータを特定する。復元が必要な場合は、5.2で検証した手順で新しいプロジェクトに復元し、Vercelの接続先を切り替える。<br>切り替えるのはURL・anonキー・service_roleキーの3つ。パスワードハッシュも復元されるので、ログインはそのまま使えるが、全員がもう一度ログインする必要がある |
| 機能だけの不具合 | アプリ側で修正する（データは保持されている）。予約だけを止める場合は `revoke execute on function public.reserve_lesson(uuid) from authenticated;` |

逆方向のmigration（旧ポリシーに戻す）は行いません。

### 5.7 デプロイ時の確認項目

**環境変数（Vercel Production）**

| 変数 | 確認内容 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY` | 本番プロジェクトの値であること |
| `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` | サーバー専用。`NEXT_PUBLIC_` を付けないこと（コードが使う公開変数はURL・anonキー・APP_URLの3つだけ） |
| `NEXT_PUBLIC_APP_URL` | `https://anandayoga-booking-2025.vercel.app` |
| `VISITOR_CODE_SECRET` | 32文字以上のランダム値。ないとビジター予約は503 |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`ADMIN_EMAIL` | 本番の値。`SMTP_TRANSPORT_MODE` は**未設定** |
| `GOOGLE_CALENDAR_*`、`MICROCMS_API_KEY` | 既存の値 |
| `DEV_*`、`DEV_SUPABASE_URL` | **未設定** |

**Supabase Auth の設定**

- Site URL と Redirect URLs に本番ドメイン（`/auth/update-password` を含む）が入っていること。
- 新規登録とメール確認の設定が、運用方針どおりであること。

**動作確認**

- テスト用の会員を1名、管理画面から作成します。テストの予約はキャンセルしておきます。キャンセル済みの行として残り、削除はしません。
- 本番のレッスンは今後の予定が0件です。DBの適用とデプロイが終わってから、Googleカレンダー同期を1回実行します。

| 区分 | 確認項目 |
|---|---|
| 認証 | 会員のログイン・ログアウト／管理者のログイン（`/admin` へ移動）／ログアウト後に管理者バーが消える／パスワード再設定メールのリンクが開く／`/api/dev/admin-login` が404 |
| 予約 | 一覧に今後のレッスンが出る（同期後）／予約→マイページに表示／同じレッスンの二重予約は拒否／満席は拒否 |
| キャンセル | マイページからキャンセルできる（行は cancelled で残る）／締切（開始1時間前）を過ぎるとボタンが無効 |
| 管理操作 | 会員一覧（6名＋テスト会員）／予約者一覧／出席登録と取消／代理予約（定員超過は override のときだけ）／代理キャンセル／お知らせの作成・編集・削除／予約があるレッスンは削除が拒否される |
| 権限 | 会員が `/admin` を開くと拒否される／Networkタブに `/rest/v1/` の4xx/5xxが出ない／Vercelのログで5xxが増えていない |
| ビジター | 確認コードのメールが届く／キャンセルリンクが動く（使うなら） |

### 5.8 後処理

- CLIの履歴を合わせる（任意）：`supabase migration repair --status applied 202611160001 202611170001 202611170002 202611170003 202611170004 202611170005 202611170006 202611200001 --db-url "$PROD_DB_URL"`
  - 本番への書き込みになるので、承認を取ってから実行します。
- バックアップファイルは、保管期限が来たら削除します。

## 6. 残っているリスク

1. **新しく作る関数は、PUBLIC経由でanonが実行できる：** PostgreSQL本来の初期設定です。スキーマ単位では外せません。今後のmigrationでは、関数ごとに `revoke all on function ... from public, anon` を書く必要があります（ステージングで確認済み。`release_privilege_audit.sql` で検出できます）。テーブルとシーケンスは、追加したmigrationで初期設定から外れました。
2. **`supabase_admin` が所有するDEFAULT PRIVILEGESは変更できない：** Supabaseのプラットフォームが作るオブジェクトだけが対象で、アプリのmigrationには影響しません。
3. **今後、ダッシュボードのTable Editorで作ったテーブルはAPIから見えない：** 必要な場合は、migrationで明示的にGRANTしてRLSを付けます（意図した変更）。
4. **`lessons.zoom_url` を誰でも読める**（現状と同じ）。
5. **管理画面にメモの表示・編集欄がない／会員一覧と予約者名がブラウザから直接読んでいる：** §4の方針で次に改修します。
