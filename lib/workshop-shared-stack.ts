import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { WorkshopParticipantPolicy } from './constructs/workshop-participant-policy';

export interface WorkshopSharedStackProps extends cdk.StackProps {
  /** 参加者が調査するリソースの ID */
  readonly participantIds: string[];
  /** 参加者が使う CodeCommit のリポジトリ名。省略時は CodeCommit の権限を含めない */
  readonly codeCommitRepositoryName?: string;
}

/**
 * 全参加者で共有するスタック。
 *
 * 参加者用の読み取り専用ポリシーを 1 つだけ作る。code-server のロールにアタッチして使う。
 */
export class WorkshopSharedStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: WorkshopSharedStackProps) {
    super(scope, id, props);

    const participantPolicy = new WorkshopParticipantPolicy(this, 'WorkshopParticipantPolicy', {
      userIds: props.participantIds,
      codeCommitRepositoryName: props.codeCommitRepositoryName,
    });
    new cdk.CfnOutput(this, 'WorkshopParticipantPolicyArn', {
      value: participantPolicy.policy.managedPolicyArn,
      description: 'Policy ARN for workshop participants (attach to the code-server role)',
    });
  }
}
