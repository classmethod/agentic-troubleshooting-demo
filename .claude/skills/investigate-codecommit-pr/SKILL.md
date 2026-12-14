---
name: investigate-codecommit-pr
description: CodeCommit の PR の一覧と詳細を調査し、変更内容を分析する
user-invocable: true
# ユーザーが /スキル名 で明示的に呼び出したときだけ起動する（Claude が自分の判断で呼び出すことはない）。
# ワークショップの Stage 1 で、スキルを使わずに AWS CLI を組み立てる体験を確実にするための設定。
disable-model-invocation: true
allowed-tools: Bash(aws codecommit list-pull-requests *), Bash(aws codecommit get-pull-request *), Bash(aws codecommit describe-pull-request-events *), Bash(aws codecommit get-differences *), Bash(aws codecommit get-comments-for-pull-request *), Bash(git diff *)
---

CodeCommit リポジトリの PR 一覧を取得し、各 PR の変更内容を分析してレポートを出力してください。

引数としてリポジトリ名を受け取ります。オプションでブランチ、取得件数、PR の状態も指定できます。

## 使用例

```text
/investigate-codecommit-pr repo=<リポジトリ名> limit=5
```

## 引数

- `repo`（必須）: 対象リポジトリ。CodeCommit のリポジトリ名で指定
- `branch`（任意）: マージ先のブランチ。省略時は全ブランチを対象とする
- `limit`（任意）: 取得件数。デフォルト 10
- `state`（任意）: PR の状態（open / closed / merged / all）。デフォルト merged
- `region`（任意）: AWS リージョン。省略時は`ap-northeast-1`を使用

各コマンドに`--region`オプションを付与してください。`region`が省略された場合は`ap-northeast-1`を指定してください。

## ステップ 1: PR 一覧の取得

CodeCommit の PR の状態は`OPEN`と`CLOSED`の 2 つです。マージ済みの PR は`CLOSED`に含まれます。

以下のコマンドで PR の ID の一覧を取得してください。返るのは ID だけです。

```bash
aws codecommit list-pull-requests --repository-name <リポジトリ名> --pull-request-status CLOSED
```

`state`と`--pull-request-status`の対応は次の通りです。

| state  | --pull-request-status      | 絞り込み                                       |
| ------ | -------------------------- | ---------------------------------------------- |
| open   | OPEN                       | なし                                           |
| closed | CLOSED                     | なし                                           |
| merged | CLOSED                     | ステップ 2 で`isMerged`が`true`のものだけ残す |
| all    | OPEN と CLOSED の両方を実行 | なし                                           |

## ステップ 2: PR 詳細の取得

ID ごとに詳細を取得してください。

```bash
aws codecommit get-pull-request --pull-request-id <ID>
```

応答から次の項目を読み取ってください。

- `title`、`description`、`authorArn`、`creationDate`、`pullRequestStatus`
- `pullRequestTargets[0].sourceReference`: マージ元のブランチ
- `pullRequestTargets[0].destinationReference`: マージ先のブランチ（`refs/heads/<ブランチ名>`の形式）
- `pullRequestTargets[0].sourceCommit`: マージ元のコミット
- `pullRequestTargets[0].mergeBase`: マージ元とマージ先の分岐点のコミット
- `pullRequestTargets[0].mergeMetadata.isMerged`: マージ済みかどうか

branch が指定された場合は、`destinationReference`が`refs/heads/<branch>`の PR だけを残してください。

マージ日時は`get-pull-request`の応答に含まれません。以下のコマンドで取得し、`eventDate`をマージ日時として扱ってください。

```bash
aws codecommit describe-pull-request-events --pull-request-id <ID> --pull-request-event-type PULL_REQUEST_MERGE_STATE_CHANGED
```

PR をマージ日時の降順に並べ、`limit`の件数までを対象にしてください。マージされていない PR は、`creationDate`を代わりに使ってください。

レビューコメントは以下のコマンドで取得してください。

```bash
aws codecommit get-comments-for-pull-request --pull-request-id <ID>
```

## ステップ 3: 変更ファイルと差分の確認

変更されたファイルの一覧を取得してください。

```bash
aws codecommit get-differences --repository-name <リポジトリ名> --before-commit-specifier <mergeBase> --after-commit-specifier <sourceCommit>
```

`changeType`は`A`が追加、`M`が変更、`D`が削除です。

差分の内容は、clone 済みのローカルリポジトリで確認してください。

```bash
git diff <mergeBase> <sourceCommit>
```

差分が大規模な場合は、主要なファイルに絞って確認してください。

```bash
git diff <mergeBase> <sourceCommit> -- <ファイルパス>
```

コミットがローカルにない（`bad object`などのエラーになる）場合は、差分を確認できないことを報告し、ユーザーに`git fetch`の実行を依頼してください。

## ステップ 4: レポート出力

以下のフォーマットで結果を出力してください。

```md
## PR 調査レポート

- **リポジトリ:** リポジトリ名
- **対象:** state PRs（branch 指定がある場合はブランチ名を記載）
- **取得件数:** N 件
- **調査日:** YYYY-MM-DD

### PR 一覧

| #   | タイトル | 作者   | マージ日時       | ブランチ    |
| --- | -------- | ------ | ---------------- | ----------- |
| 123 | PR title | author | YYYY-MM-DD HH:MM | feature/xxx |

### 注目 PR 詳細

#### #123 PR title

- **変更ファイル:** N files
- **主な変更ファイル:** file1, file2, ...
- **レビューコメント:** N 件
- **影響範囲:** 影響範囲の説明

**変更概要:**
変更内容の要約

### 所見

- 全体的な変更の傾向
- 注目すべきパターンやリスク
- 推奨事項
```

### 出力ルール

- PR 一覧はマージ日時の降順で表示する。マージされていない PR は、作成日時を使い、マージ日時の欄は「-」とする
- 作者は`authorArn`の末尾（ユーザー名またはセッション名）を記載する
- 時刻はすべて JST で表記する
- 変更ファイル数やレビューコメント数が多い PR を「注目 PR」として詳細を記載する
- 差分の要約は変更の意図が伝わるよう簡潔にまとめる
- レビューコメントは重要なものを抜粋する
- 所見にはリポジトリ全体の変更傾向や注目点を記載する
