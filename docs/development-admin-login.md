# 開発用管理者ログイン

この機能は `next dev` でのみ利用できます。ローカルSupabase、またはサーバー側で明示的に許可した非本番Supabaseに接続できます。本番Supabaseを `DEV_SUPABASE_URL` に指定してはいけません。

## セットアップ

1. Supabase CLIでローカル環境を起動します。
2. Supabase Authに開発専用ユーザーを作成します。
3. 同じユーザーIDの `profiles` 行を作り、`role` を `admin` に設定します。
4. `.env.local` に次の開発専用値を設定します。値はリポジトリへコミットしません。

```dotenv
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<local anon key>
SUPABASE_SERVICE_ROLE_KEY=<local service role key>
```

リモートの非本番Supabaseを使う場合は、その接続先をサーバー側で明示的に許可します。

```dotenv
DEV_SUPABASE_URL=https://<development-project-ref>.supabase.co
```

`NEXT_PUBLIC_SUPABASE_URL`、`SUPABASE_URL`、`DEV_SUPABASE_URL`は同一originでなければなりません。`DEV_SUPABASE_URL`はブラウザへ公開されません。画面で入力したパスワードは認証APIへのリクエストにのみ使用し、レスポンスやログへ出力しません。service role keyもブラウザへ返しません。

## 利用方法

`npm run dev` で起動し、`http://localhost:3000/login` で**入力欄を空のまま**「管理者としてログイン」を押します。サーバーが `.env.local` の `DEV_ADMIN_EMAIL` / `DEV_ADMIN_PASSWORD` で認証します（localhost＋ローカルSupabaseの場合のみ）。別の管理者アカウントを使う場合は、メールアドレスとパスワードを入力してから押します。Supabase Authの正規セッションを作成し、サーバー側で `profiles.role = 'admin'` を確認できた場合だけ `/admin` へ移動します。

設定不足は503、ローカルSupabase以外は403、認証失敗は401、admin以外は403です。productionではAPIもプレビューも404になります。
