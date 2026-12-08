#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { SampleCodeStack } from '../lib/sample-code-stack';
import { WorkshopSharedStack } from '../lib/workshop-shared-stack';

const app = new cdk.App();

// ユーザー指定の参加者 ID をコンテキストから取得。指定がない場合は 'demo' を使用（司会側でデモを行う想定）
// CLI の `--context participantIds='["alice","bob"]'` では文字列で渡るため JSON パースする。
// cdk.json の context に配列で直接書いた場合はそのまま使う。
const rawParticipantIds = app.node.tryGetContext('participantIds') as string[] | string | undefined;
const participantIds: string[] =
  rawParticipantIds === undefined
    ? ['demo']
    : Array.isArray(rawParticipantIds)
      ? rawParticipantIds
      : (JSON.parse(rawParticipantIds) as string[]);

const env = {
  region: 'ap-northeast-1',
  account: process.env.CDK_DEFAULT_ACCOUNT,
};

// 参加者が clone と PR の調査を行う CodeCommit のリポジトリ名。
// `--context codeCommitRepositoryName=<リポジトリ名>` で渡す。省略時は参加者ポリシーに CodeCommit の権限を含めない。
const codeCommitRepositoryName = app.node.tryGetContext('codeCommitRepositoryName') as string | undefined;

// 全参加者で共有するスタック（参加者用の読み取り専用ポリシー）
new WorkshopSharedStack(app, 'WorkshopSharedStack', { env, participantIds, codeCommitRepositoryName });

// 参加者ごとに独立したスタックを生成（別々のログ・Lambda を持つ）
for (const userId of participantIds) {
  new SampleCodeStack(app, `SampleCodeStack-${userId}`, {
    env,
    participantId: userId,
  });
}
