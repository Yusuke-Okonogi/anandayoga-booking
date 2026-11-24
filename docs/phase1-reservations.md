# Phase 1：予約処理の安全化

2026-11-17 ローカル環境のみで実施。クラウドSupabaseには適用していない。

## migration

| 順 | ファイル | 内容 |
|---|---|---|
| 4 | `202611170003_phase1_reservation_rpc.sql` | 予約RPC、論理キャンセル、制約、監査ログ、直接書き込みの禁止 |
| 5 | `202611170004_phase1_member_admin_notes.sql` | 管理者メモを`member_admin_notes`へ分離 |

本番へ適用する前に、`supabase/verification/phase1_preflight.sql`（読み取り専用）を実行する。未知のstatus、有効な予約の重複、マイナス残数のいずれかがあると、migrationは意図的に失敗する。

## 予約データ

- `status`：`confirmed` / `attended` / `cancelled`（NOT NULL、CHECK制約）
- 追加した列：`cancelled_at`、`cancelled_by`、`cancellation_reason`（500字以内）、`attended_at`、`created_by`
- `status = 'cancelled'`と`cancelled_at`の有無が必ず一致する（CHECK制約）。
- 同じ会員とレッスンの組み合わせで有効な予約は1件だけ（部分UNIQUEインデックス。対象は`confirmed`と`attended`）。キャンセル済みの行は対象外なので、キャンセル後に再予約でき、履歴も残る。
- 定員の計算は`confirmed`と`attended`だけで行い、キャンセル済みの予約は含めない。
- `reservation_events`：予約、キャンセル、チェックイン、チェックイン取消を記録する。`admin_override`は、実際にルールを超えた操作のときだけtrueになる。

## RPCと権限

| RPC | 実行できるロール | 内容 |
|---|---|---|
| `reserve_lesson(lesson)` | authenticated | 本人の予約（`auth.uid()`を使い、他人の名義は指定できない） |
| `cancel_reservation(reservation, reason)` | authenticated | 本人の予約だけ。他人の予約は「存在しない」と同じエラーを返す |
| `admin_reserve_lesson(lesson, user, override)` | authenticated + `is_admin()` | 代理予約 |
| `admin_cancel_reservation(reservation, reason, override)` | authenticated + `is_admin()` | 代理キャンセル |
| `admin_set_attendance(reservation, attended)` | authenticated + `is_admin()` | チェックインと取消 |
| `admin_delete_lesson(lesson)` | authenticated + `is_admin()` | 有効な予約があるレッスンは削除を拒否 |
| `visitor_reserve_lesson(user, lesson)` | service_roleのみ | 同じリクエストで作成した、未予約のビジターアカウントだけ |

- 予約の作成では、レッスン行を`FOR UPDATE`でロックしてから、重複、締切、定員を判定してINSERTする。1回のRPC呼び出しが1つのトランザクションなので、途中で失敗すると予約も監査ログもロールバックされる。
- キャンセルとチェックインでは、予約行を`FOR UPDATE`でロックする。
- reservationsへの直接のINSERT・UPDATE・DELETEは、anonとauthenticatedのどちらにも許可しない。service_roleにもINSERTとUPDATEを許可しない（会員削除APIで使うDELETEだけ残す）。
- 内部関数（`_reservation_create`、`_reservation_cancel`、`_phase1_raise`）は、どのAPIロールからも実行できない。
- エラーは`P0001`とコード文字列で返す。画面に表示する文言は`lib/shared/reservation-errors.ts`で変換する。

### 共通ルール

| ルール | 会員 | ビジター | 管理者（通常） | 管理者（override） |
|---|---|---|---|---|
| 予約できるレッスン種別 | normalのみ | normalのみ | 全種別 | 全種別 |
| 予約締切（開始1時間前） | 適用 | 適用 | 適用 | 超えて予約できる（記録される） |
| 定員 | 適用 | 適用 | 適用 | 超えて予約できる（記録される） |
| 重複予約 | 禁止 | 禁止 | 禁止 | 禁止 |
| キャンセル締切（開始1時間前） | 適用 | （キャンセル手段なし） | 適用 | 超えてキャンセルできる（記録される） |
| 受付済み予約のキャンセル | 不可 | ― | 不可 | 可（記録される） |

管理画面では、まずoverrideなしで実行する。満員や締切後のエラーになったときだけ確認ダイアログを表示し、承認された場合に`p_override = true`で再実行する。

定員を変更しても既存の予約は残る。定員を下げた場合、有効な予約数が新しい定員を下回るまで新規予約は満員として扱われる。

## 回数券（設計のみ・未実装）

現状は次のとおり。`user_tickets`（`remaining_count`、`expires_at`、`is_active`）はマイページに表示されるだけで、残数を変更するコードはない。`reservations.used_ticket_id`は存在するが使われていない。Phase 1では、残数がマイナスにならない制約だけを追加した。

消化のタイミングを確定するまで実装しない。案は次のとおり。

- **履歴**：`ticket_ledger(id, ticket_id, reservation_id, delta, reason[consume|refund|grant|expire|adjust], actor_id, created_at)`。残数は台帳の合計とし、`remaining_count`は台帳と同じトランザクションで更新するキャッシュとして扱う。
- **消化**：A案は予約時、B案はチェックイン時。どちらの場合も`_reservation_create`または`admin_set_attendance`の中で`FOR UPDATE`ロックを取って消化し、`used_ticket_id`を設定する。
- **返却**：A案では、締切前のキャンセルなら返却する。締切後のキャンセルや無断欠席で返却しないかどうかは運用で決める。管理者のoverrideによるキャンセルで返却するかも決める必要がある。
- **有効期限**：予約時点で有効か、レッスン日時点で有効かを決める。期限切れになった残数を台帳に`expire`として記録するかも決める。
- **複数枚を持っている場合**：有効期限が近いものから使うかを決める。
- **会員プランとの関係**：月額プランの会員が回数券を使わずに予約できるかを決める。

決定が必要な事項は、消化のタイミング、返却の条件、有効期限の判定日、複数枚の消化順、プランとの優先関係の5つ。

## 管理者メモ

- `member_admin_notes(member_id, notes, updated_at, updated_by)`：管理者だけが読み書きできる。管理APIはservice roleで書き込む。
- 既存の`profiles.notes`はコピーしてからNULLにし、`CHECK (notes is null)`で再び書き込めないようにした。列自体は削除していない（本番で確認したあと、別のmigrationで削除する）。
- 管理API（PUT）は、`notes`がリクエストに含まれるときだけメモを更新する。以前は、フォームから`notes`が送られないため、保存するたびにメモがNULLで上書きされていた。
- 会員画面への影響：`profiles.notes`は常にNULLになる。会員画面ではメモを表示していないため、見た目は変わらない。
- 管理画面への影響：現在の管理画面はメモを表示も編集もしていない（APIだけが対応）。

## 検証

```bash
node --env-file=.env.local tests/phase1-reservations.integration.mjs   # 16項目（同時予約など）
node --env-file=.env.local tests/local-supabase-rls.integration.mjs    # 38項目
node --env-file=.env.local tests/local-app.integration.mjs             # 28項目（dev server起動中）
```
