---
name: investigate-incident
description: CloudWatch LogsとCodeCommitのPRの調査結果を統合して障害レポートを生成する
user-invocable: true
# ユーザーが /スキル名 で明示的に呼び出したときだけ起動する（Claude が自分の判断で呼び出すことはない）。
# ワークショップの Stage 1 で、スキルを使わずに AWS CLI を組み立てる体験を確実にするための設定。
disable-model-invocation: true
allowed-tools: Bash(aws logs describe-log-groups *), Bash(aws logs start-query *), Bash(aws logs get-query-results *), Bash(aws codecommit list-pull-requests *), Bash(aws codecommit get-pull-request *), Bash(aws codecommit describe-pull-request-events *), Bash(aws codecommit get-differences *), Bash(git diff *)
---

CloudWatch Logs のエラーログと CodeCommit の PR の変更履歴を統合的に調査し、障害レポートを生成してください。

## 使用例

```text
/investigate-incident repo=<リポジトリ名> log_group=/aws/lambda/workshop-demo-fn time_range=60
/investigate-incident repo=<リポジトリ名> log_group=/aws/lambda/workshop-demo-fn start="2027-01-15 10:00" end="2027-01-15 11:00"
```

## 引数

- `repo`（必須）: 調査対象リポジトリ（CodeCommit のリポジトリ名）
- `log_group`（任意）: CloudWatch Logs のロググループ名。省略時はロググループ一覧を表示し、ユーザーに選択を促す
- `query`（任意）: CloudWatch Logs Insight のカスタムクエリ。省略時はデフォルトクエリを使用
- `start`（任意）: 検索範囲の開始日時。JST の`YYYY-MM-DD HH:MM`で指定
- `end`（任意）: 検索範囲の終了日時。JST の`YYYY-MM-DD HH:MM`で指定。`start`だけが指定された場合は現在時刻
- `time_range`（任意）: 検索範囲（分単位）。デフォルト: 30。`start`が指定された場合は使わない
- `region`（任意）: AWS リージョン。省略時は`ap-northeast-1`を使用
- `branch`（任意）: マージ先のブランチ。省略時は全ブランチを対象とする
- `pr_limit`（任意）: PR 取得件数。デフォルト: 10
- `pr_state`（任意）: PR の状態フィルタ。デフォルト: merged

## フェーズ 1: CloudWatch Logs 調査

フェーズ 2 と並列で実行できます。

### 1-1. ロググループの決定

`log_group`が指定されている場合はそのまま使用してください。未指定の場合は一覧を取得し、ユーザーに選択を促してください。

```bash
aws logs describe-log-groups --query 'logGroups[].logGroupName' --output table
```

各コマンドに`--region`オプションを付与してください。`region`が省略された場合は`ap-northeast-1`を指定してください。

### 1-2. 時間範囲の計算

`start`が指定されている場合は、`start`と`end`の日時を JST として UNIX タイムスタンプ（秒）に換算してください。

```bash
START_TIME=$(TZ=Asia/Tokyo date -d '2027-01-15 10:00' +%s)
END_TIME=$(TZ=Asia/Tokyo date -d '2027-01-15 11:00' +%s)
```

macOS では`date -d`が使えないので、`TZ=Asia/Tokyo date -j -f '%Y-%m-%d %H:%M:%S' '2027-01-15 10:00:00' +%s`の形にしてください。書式に秒を含めないと、秒が現在時刻の秒で埋まるので、日時の末尾に`:00`を付けて秒まで指定してください。

`start`が指定されていない場合は、`time_range`（デフォルト 30 分）から開始時刻と終了時刻の UNIX タイムスタンプを算出してください。

### 1-3. Insight クエリの実行

デフォルトクエリは以下の通りです。`query`が指定されている場合はそちらを使用してください。

```
fields @timestamp, @message, @logStream
| filter @message like /(?i)(error|exception|fail|timeout|critical)/
| sort @timestamp desc
| limit 100
```

クエリの開始コマンド:

```bash
aws logs start-query \
  --log-group-name "<ロググループ名>" \
  --start-time <開始UNIXタイムスタンプ> \
  --end-time <終了UNIXタイムスタンプ> \
  --query-string '<クエリ文字列>'
```

### 1-4. 結果のポーリング

`start-query`で取得した`queryId`を使い、3 秒間隔・最大 10 回ポーリングしてください。

```bash
aws logs get-query-results --query-id "<クエリID>"
```

`status`が`Complete`になるまで待機してください。

## フェーズ 2: CodeCommit PR 調査

2-1 と 2-2 はフェーズ 1 と並列で実行できます。2-3 は、フェーズ 1 でエラーの初回発生の時刻が分かってから実行してください。

各コマンドに`--region`オプションを付与してください。`region`が省略された場合は`ap-northeast-1`を指定してください。

### 2-1. PR 一覧の取得

CodeCommit の PR の状態は`OPEN`と`CLOSED`の 2 つです。マージ済みの PR は`CLOSED`に含まれます。

以下のコマンドで PR の ID の一覧を取得してください。返るのは ID だけです。

```bash
aws codecommit list-pull-requests --repository-name <リポジトリ名> --pull-request-status CLOSED
```

`pr_state`が`open`の場合は`--pull-request-status OPEN`を指定してください。`all`の場合は`OPEN`と`CLOSED`の両方を実行してください。

### 2-2. PR 詳細の取得

ID ごとに詳細を取得してください。

```bash
aws codecommit get-pull-request --pull-request-id <ID>
```

応答から次の項目を読み取ってください。

- `title`、`description`、`authorArn`
- `pullRequestTargets[0].destinationReference`: マージ先のブランチ（`refs/heads/<ブランチ名>`の形式）
- `pullRequestTargets[0].sourceCommit`: マージ元のコミット
- `pullRequestTargets[0].mergeBase`: マージ元とマージ先の分岐点のコミット
- `pullRequestTargets[0].mergeMetadata.isMerged`: マージ済みかどうか

`pr_state`が`merged`の場合は、`isMerged`が`true`の PR だけを残してください。`closed`と`all`の場合は、`isMerged`で絞り込まないでください。

`branch`が指定されている場合は、`destinationReference`が`refs/heads/<branch>`の PR だけを残してください。

マージ日時は`get-pull-request`の応答に含まれません。以下のコマンドで取得し、`eventDate`をマージ日時として扱ってください。

```bash
aws codecommit describe-pull-request-events --pull-request-id <ID> --pull-request-event-type PULL_REQUEST_MERGE_STATE_CHANGED
```

PR をマージ日時の降順に並べ、`pr_limit`の件数までを対象にしてください。マージされていない PR は、`creationDate`を代わりに使ってください。

### 2-3. 変更ファイルと差分の確認

エラーの初回発生より前にマージされた PR は原因の候補です。候補の PR は、変更ファイルと差分を必ず確認してください。

変更されたファイルの一覧は以下のコマンドで取得してください。

```bash
aws codecommit get-differences --repository-name <リポジトリ名> --before-commit-specifier <mergeBase> --after-commit-specifier <sourceCommit>
```

差分の内容は、clone 済みのローカルリポジトリで確認してください。

```bash
git diff <mergeBase> <sourceCommit>
```

コミットがローカルにない（`bad object`などのエラーになる）場合は、差分を確認できないことを報告し、ユーザーに`git fetch`の実行を依頼してください。

## フェーズ 3: 統合分析

フェーズ 1・2 の結果を突合し、以下の観点で分析してください。

1. **前後関係**: エラーの初回発生より前にマージされた PR を、原因の候補にする。マージからエラーまでの間隔が長くても、候補から外さない
2. **内容の一致**: 候補の PR の差分と、エラーメッセージに含まれる値（リソース名、パラメータ名、設定値、モジュール名）を照合する
3. **タイムライン作成**: PR マージとエラー発生を、日付を含めて時系列で整理する

## フェーズ 4: 障害レポート出力

以下のフォーマットで障害レポートを出力してください。

```md
## 障害調査レポート

**調査日時:** YYYY-MM-DD HH:MM
**対象リポジトリ:** リポジトリ名
**対象ロググループ:** ロググループ名
**調査範囲:** YYYY-MM-DD HH:MM ~ YYYY-MM-DD HH:MM

---

### 1. 障害概要

| 項目         | 値                         |
| ------------ | -------------------------- |
| 発生時刻     | YYYY-MM-DD HH:MM:SS（調査範囲内での初回） |
| 影響範囲     | サービス名・コンポーネント |
| エラー件数   | N 件                       |
| エラー種別数 | N 種類                     |

### 2. エラー分析

#### エラーサマリ

| エラー種別 | 件数 | 初回発生            | 最終発生            |
| ---------- | ---- | ------------------- | ------------------- |
| ErrorType1 | N 件 | YYYY-MM-DD HH:MM:SS | YYYY-MM-DD HH:MM:SS |
| ErrorType2 | N 件 | YYYY-MM-DD HH:MM:SS | YYYY-MM-DD HH:MM:SS |

#### パターン分析

- エラーの傾向や特徴を記載

### 3. 関連 PR 分析

#### PR 一覧

| PR   | タイトル | マージ日時       | 変更ファイル数 |
| ---- | -------- | ---------------- | -------------- |
| #123 | PR 名    | YYYY-MM-DD HH:MM | N files        |

#### 注目 PR

- **#123 PR 名**: 変更内容の要約と、エラーとの関連性の説明

### 4. タイムライン

| 時刻                | イベント       | 種別   |
| ------------------- | -------------- | ------ |
| YYYY-MM-DD HH:MM:SS | PR #123 マージ | PR     |
| YYYY-MM-DD HH:MM:SS | エラー初回検出 | エラー |

### 5. 根本原因の推測

調査結果に基づく根本原因の推測を記載する。

### 6. 推奨アクション

- [ ] 対応アクション 1
- [ ] 対応アクション 2
- [ ] 対応アクション 3
```

### 出力ルール

- 推測と事実を明確に区別して記載する
- エラーログの原文は必要に応じて引用する
- 差分の内容とエラーの内容が対応する PR がない場合は「関連性なし」と明記する
- マージからエラーの初回発生までの間隔は事実として記載し、間隔の長さだけを理由に「関連性なし」としない
- エラーの初回発生は、調査範囲内での初回であることを明記する
- 根本原因が特定できない場合は「調査継続が必要」と記載する
- 時刻はすべて JST で表記する
- テーブル内のデータは件数が多い場合、上位を抜粋して記載する
