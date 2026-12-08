# agentic-troubleshooting-demo

AI Ops 研修「Claude Code でアプリ障害の一次調査を行う」用のデモ環境を構築する CDK プロジェクト。

## ディレクトリ構成

```text
.
├── bin/
│   └── sample-code.ts                 # CDK エントリーポイント
├── lib/
│   ├── sample-code-stack.ts           # Lambda などのスタック（SampleCodeStack-<userId>）
│   ├── workshop-shared-stack.ts       # 参加者用の読み取り専用ポリシーのスタック
│   └── constructs/
│       ├── workshop-lambda.ts         # workshop-<id>-fn の Lambda + Alarm
│       ├── workshop-ssm-parameters.ts # typo SSM パラメータ
│       ├── workshop-participant-policy.ts # 参加者用の読み取り専用ポリシー
│       └── ai-agent-incident-investigator-role.ts # AI Agent 用調査ポリシー
├── lambda/
│   └── workshop-function/             # Lambda 本体ソース
│       └── index.ts
├── docs/                              # 設計メモ
├── cdk.json
├── package.json
└── tsconfig.json
```

## 前提（CodeCommit 版）

- リポジトリは AWS CodeCommit に置く。参加者は code-server から git-remote-codecommit で clone する。
- スタックは講師が事前に 1 つだけデプロイし、全参加者が共用する。参加者はデプロイしない。
- 参加者にアクセスキーは払い出さない。参加者は code-server のロールの認証情報を使う。
- 関数は講師が事前に実行してログを残す。参加者は関数を実行せず、その期間を指定して調査だけを行う。
- 参加者が行うのは、clone からローカルのコードの修正まで。AWS 上のリソースは変更しない。

## スタック構成

| スタック | 内容 |
| --- | --- |
| `WorkshopSharedStack` | 参加者用の読み取り専用ポリシー `WorkshopParticipantPolicy` |
| `SampleCodeStack-<userId>` | Lambda / SSM パラメータ / CloudWatch Alarm |

`<userId>` は、指定しなければ `demo` になる。共用する場合は指定せずにデプロイする。

### `SampleCodeStack-<userId>` が作成するリソース

| リソース | 名前/値 |
| --- | --- |
| Lambda | `workshop-<userId>-fn` |
| Lambda 環境変数 `SSM_PARAM_NAME` | `/workshop/<userId>/test-key`（ハイフン。SSM に存在しない） |
| SSM Parameter | `/workshop/<userId>/test_key`（アンダースコア） |
| CloudWatch Alarm | `workshop-<userId>-fn-error-alarm` |
| ロググループ | `/aws/lambda/workshop-<userId>-fn`（保持期間 1 年） |

### 参加者の権限

`WorkshopParticipantPolicy` は、次の読み取りだけを許可する。code-server のロールにアタッチして使う。

- CodeCommit のリポジトリの clone と、PR の読み取り（`codeCommitRepositoryName` を指定した場合）
- ロググループの一覧、Logs Insights、`/aws/lambda/workshop-<userId>-fn` のログの検索
- `workshop-<userId>-fn` の設定の参照
- `/workshop/<userId>/*` の SSM パラメータの参照

## 講師の事前の作業

次の順に行う。リージョンは `ap-northeast-1` 固定。

### 1. CodeCommit への持ち込み

空の CodeCommit のリポジトリに、障害の原因となる PR がマージ済みの状態を作る。最後の push はコミット済みの内容だけを送るので、`feat/codecommit` の変更をすべてコミットしてから始める。git-remote-codecommit（`pip install git-remote-codecommit`）を使う。

```bash
REPO=<CodeCommit のリポジトリ名>
REGION=ap-northeast-1

git remote add codecommit "codecommit::${REGION}://${REPO}"

# 不具合の 1 つ前のコミットまでを main に push する
git push codecommit 2954da3:refs/heads/main

# 不具合のコミットをブランチに push し、PR を作ってマージする
git push codecommit 83ad834:refs/heads/feat/param-change
PR_ID=$(aws codecommit create-pull-request \
  --title "feat: パラメータの変更" \
  --targets "repositoryName=${REPO},sourceReference=feat/param-change,destinationReference=main" \
  --region "$REGION" \
  --query 'pullRequest.pullRequestId' --output text)
aws codecommit merge-pull-request-by-fast-forward \
  --pull-request-id "$PR_ID" \
  --repository-name "$REPO" \
  --region "$REGION"

# 残りのコミット（CodeCommit 版のスキルと手順）を main に push する
git push codecommit feat/codecommit:refs/heads/main
```

### 2. デプロイ

```bash
# 初回のみ
pnpm cdk bootstrap

pnpm cdk deploy --all --context codeCommitRepositoryName=<CodeCommit のリポジトリ名>
```

`codeCommitRepositoryName` を付けずにデプロイすると、参加者ポリシーから CodeCommit の権限が外れる。デプロイし直すときも同じ値を付ける。

`WorkshopSharedStack` の出力 `WorkshopParticipantPolicyArn` のポリシーを、code-server のロールにアタッチする。

### 3. Lambda の実行

関数を実行してエラーのログを残す。実行した日時（開始と終了）を控え、参加者に伝える。

```bash
# 1 分おきに 10 回実行
for i in $(seq 1 10); do ./auto-invoke-lambda.sh demo; sleep 60; done
```

## 参加者の作業

code-server に git-remote-codecommit が入っている必要がある。

```bash
git clone codecommit::ap-northeast-1://<CodeCommit のリポジトリ名>
```

Claude Code で、講師が関数を実行した期間を指定して調査する。

```text
/investigate-incident repo=<CodeCommit のリポジトリ名> log_group=/aws/lambda/workshop-demo-fn start="YYYY-MM-DD HH:MM" end="YYYY-MM-DD HH:MM"
```

詳細は `docs/scenario.md` を参照。

## CodeCommit 版で使わないもの

- `ak-create.sh`、`ak-delete.sh`: 参加者ごとの IAM ユーザーとアクセスキーは作らない。
- `toggle-experimental.sh`: Stage 6（間欠障害）は、関数を共用し参加者が AWS 上のリソースを変更しない構成では行わない見込み。

## 主要コマンド

| コマンド | 用途 |
| --- | --- |
| `pnpm build` | TypeScript ビルド |
| `pnpm cdk synth` | CloudFormation テンプレート合成 |
| `pnpm cdk deploy` | デプロイ |
| `pnpm cdk diff` | 差分確認 |
| `pnpm test` | Jest テスト実行 |
