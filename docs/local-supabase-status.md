# ローカルSupabase構築状況

2026-11-17時点で、クラウドSupabaseから独立したローカル環境で、管理者ログイン・予約・会員管理・チェックインを検証できます。

## migration（適用順）

| 順 | ファイル | 内容 |
|---|---|---|
| 1 | `202611160001_initial_schema.sql` | `schema_snapshot.sql`から6テーブル、PK・FK・UNIQUE、会員番号IDENTITY（10001開始）、`handle_new_user()`を抽出。旧Policy・旧GRANTはコピーせず、anon・authenticatedの権限を全て剥奪した状態から始める |
| 2 | `202611170001_phase0_private_member_data.sql` | 既存のまま。profiles・reservations・user_ticketsのRLSと`is_admin()` |
| 3 | `202611170002_least_privilege_public_tables.sql` | lessons・plans・announcementsは誰でも閲覧でき、書き込みは管理者のみ。会員の予約INSERTは「本人・confirmed・回数券なし」に限定。最終的なGRANTを明示 |

クラウドに対しては、1を実行せず`supabase migration repair --status applied`で登録済み扱いにする想定です。`supabase db push`は使用しません。

### 本番で未確認の事項

- `auth.users`のトリガー：ダンプはpublicスキーマだけを対象にしているため、本番でトリガーがあるか、名前は何かを確認できていません。アプリはユーザー作成直後にprofiles行が存在する前提で動くため、ローカルでは`on_auth_user_created`を作成します。ただし、`handle_new_user()`を呼ぶトリガーが既にある場合は作成しません。本番では次のSQLで確認してください。

  ```sql
  select tgname, pg_get_triggerdef(oid) from pg_trigger
  where tgrelid = 'auth.users'::regclass and not tgisinternal;
  ```

### 暫定措置（Phase 1で解消）

会員はブラウザから自分の予約を直接INSERT・DELETEしています。DBは定員、開始1時間前の締切、重複予約を検証していません。Phase 1でRPCに移行したら、authenticatedからreservationsのINSERT・DELETE権限を外します。

## 起動手順

```bash
node scripts/local-supabase.mjs start      # ローカルのみ。Mailpitは127.0.0.1だけに公開（docs/phase16-auth.md）
npx supabase status -o env | node scripts/write-local-env.mjs   # .env.local をローカル用に生成（値は表示しない）
node --env-file=.env.local scripts/seed-local-users.mjs          # 開発用ユーザー、会員、回数券、予約
npm run dev
```

停止は`node scripts/local-supabase.mjs stop`。DBを作り直す場合は`npx supabase db reset`（`--linked`は付けない）を実行し、その後seedスクリプトを再実行します。`seed.sql`とseedスクリプトは繰り返し実行しても重複しません。

## .env.local

- 元の設定は`.env.local.cloud-backup-20261117`にそのまま保管しています（gitignore対象）。クラウドに戻すときはこのファイルを`.env.local`にコピーします。
- ローカル用の`.env.local`では次のように設定しています。
  - メールは`SMTP_TRANSPORT_MODE=local-smtp`で、ローカルのMailpit（127.0.0.1:54325）にだけ送ります。ループバック以外のホストへの送信は拒否します。受信したメールは http://127.0.0.1:54324 で確認できます。
  - LINEとGoogle Calendarは設定していません。
  - `MICROCMS_API_KEY`（読み取り専用のお知らせ取得）だけを引き継いでいます。
- 開発用アカウントは`DEV_ADMIN_EMAIL`/`DEV_ADMIN_PASSWORD`と`DEV_MEMBER_EMAIL`/`DEV_MEMBER_PASSWORD`です。パスワードは生成時にランダムに作られ、`.env.local`にだけ保存されます。

## 検証

```bash
node --env-file=.env.local tests/local-supabase-rls.integration.mjs   # RLS・GRANT（31項目）
node --env-file=.env.local tests/local-app.integration.mjs            # API・ページ（dev server起動中、23項目）
```

## 開発データの変更記録

### 2026-11-24：開発用管理者アカウントと予約1件を誤って削除

- **経緯**
  - 管理者APIの権限テスト（`tests/admin-api-authz.integration.mjs`）が脆弱性を検出できるかを確かめるため、一時的に旧版（58d12f4）の `/api/admin/users` に差し替えて実行しました。
  - テストの「管理者は自分自身を削除できない」という確認で、共用の開発用管理者に対して削除を送りました。旧版にはこの防止がないため、削除が実行されました。
- **失われたもの**
  - 開発用管理者の Auth ユーザーと profiles の行
  - その管理者の予約1件（有効な予約）
  - 回数券とメモには影響がありませんでした（データ指紋で確認）。
- **対応**
  - 管理者アカウントは、シード（`scripts/seed-local-users.mjs`）と同じ内容で作り直しました（メールアドレス・パスワード・管理者権限・タグ）。会員番号は新しい番号に変わりました。
  - **予約1件は復元していません。** シードにない、開発中に作られた予約で、元の内容が分からないためです。オーナーの判断で再作成は不要としました。
- **再発防止**
  - 削除などの破壊的な確認は、テストの中で作るテスト専用のユーザーとデータだけで行います。
    - 例：自分自身の削除の確認は、使い捨ての管理者で行うように修正しました。
  - 共用の開発用アカウント（`DEV_ADMIN_*`、`DEV_MEMBER_*`）は、ログインなど読み取り中心の確認にだけ使います。
  - 脆弱な版でテストを試すときは、その版でリクエストが通ってしまっても、テストが作ったデータしか変わらないことを先に確かめます。

### 注意：シードのレッスンの日付

- シードのレッスン（`local-seed-01`〜`15`）は、2026-11-17〜11-26 の日付で作られています。日にちが経つと、今後のレッスンが減ります。
- そのため、`tests/local-app.integration.mjs` の一部（今後のレッスンが14件以上あることを前提とする3件）が失敗します。
  - 2026-11-24 の開発DBでは、今後のレッスンは3件で、27/30 でした。今後のレッスンがある検証DBでは 30/30 です。
- 開発DBは初期化しない方針なので、必要になったら、シードのレッスンの日付だけを更新する方法を別途検討します。
