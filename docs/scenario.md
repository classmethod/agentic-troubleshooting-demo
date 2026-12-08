# 障害シナリオ（CodeCommit 版）

Lambda でエラーが発生するため調査を行う。

関数 `workshop-demo-fn` は、環境変数 `SSM_PARAM_NAME` の SSM パラメータを取得する。PR でパラメータ名が `/workshop/demo/test_key` から `/workshop/demo/test-key` に変わり、存在しないパラメータを参照して失敗するようになった。

## 前提

- 講師が事前に、CodeCommit への持ち込み、デプロイ、関数の実行を済ませている（手順は `README.md`）。
- 参加者は code-server のロールの認証情報を使う。アクセスキーの設定（`aws configure`）は行わない。
- code-server に git-remote-codecommit が入っている。
- 参加者は関数を実行しない。講師が関数を実行した期間を、開始と終了の日時で指定して調べる。
- 参加者は AWS 上のリソースを変更しない。

## 準備

```bash
git clone codecommit::ap-northeast-1://<CodeCommit のリポジトリ名>
```

疎通確認

```bash
aws logs describe-log-groups \
  --log-group-name-prefix /aws/lambda/workshop-demo-fn \
  --region ap-northeast-1
```

## 調査

講師から伝えられた期間を `start` と `end` に指定する。

```text
/investigate-incident repo=<CodeCommit のリポジトリ名> log_group=/aws/lambda/workshop-demo-fn start="YYYY-MM-DD HH:MM" end="YYYY-MM-DD HH:MM"
```

調査する日は、PR のマージとエラーの発生から日数が空いている。原因の PR は、時刻の近さではなく、差分の内容とエラーメッセージの内容の対応で特定する。

## Stage 4: 修正

ローカルのコードでパラメータ名を直し、差分を確かめるところまでを行う。push とデプロイは行わない。

```bash
# lib/constructs/workshop-lambda.ts の SSM_PARAM_NAME を test_key に戻したあと
git diff
```

## Stage 6: 間欠障害

CodeCommit 版では行わない見込み。関数を共用し、参加者が AWS 上のリソースを変更しないので、SSM パラメータの取得の失敗が解消されない。この状態では `EXPERIMENTAL_MODE` による間欠的な失敗は現れないと推測している（未検証）。
