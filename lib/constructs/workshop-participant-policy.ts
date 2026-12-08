import * as cdk from 'aws-cdk-lib/core';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface WorkshopParticipantPolicyProps {
  /** 参加者が調査するリソースの ID（workshop-<userId>-fn / /workshop/<userId>/*） */
  readonly userIds: string[];
  /** 参加者が clone と PR の調査を行う CodeCommit のリポジトリ名。省略時は CodeCommit の権限を含めない */
  readonly codeCommitRepositoryName?: string;
}

/**
 * 参加者用の最小権限ポリシー。
 *
 * 参加者は IAM ロール（code-server のロール）の認証情報を使う。IAM ロールのリクエストには
 * `aws:username` が含まれないので、リソースは固定の名前で指定する。
 * 参加者は調査（読み取り）だけを行うので、更新と関数の実行は許可しない。
 */
export class WorkshopParticipantPolicy extends Construct {
  public readonly policy: iam.ManagedPolicy;

  constructor(scope: Construct, id: string, props: WorkshopParticipantPolicyProps) {
    super(scope, id);

    const stack = cdk.Stack.of(this);
    const arnPrefix = (service: string) => `arn:aws:${service}:${stack.region}:${stack.account}`;

    const statements: iam.PolicyStatement[] = [
      // ロググループの一覧とクエリ結果の取得は、リソースを絞らずに許可する（読み取りのみ）
      new iam.PolicyStatement({
        sid: 'ListLogGroupsAndGetQueryResults',
        effect: iam.Effect.ALLOW,
        actions: ['logs:DescribeLogGroups', 'logs:GetQueryResults'],
        resources: ['*'],
      }),
      // ログの検索と Logs Insights のクエリは対象の Lambda のロググループに限定
      new iam.PolicyStatement({
        sid: 'ReadWorkshopLogs',
        effect: iam.Effect.ALLOW,
        actions: ['logs:FilterLogEvents', 'logs:StartQuery'],
        resources: props.userIds.map(
          (userId) => `${arnPrefix('logs')}:log-group:/aws/lambda/workshop-${userId}-fn:*`,
        ),
      }),
      // Lambda は設定の参照だけを許可する
      new iam.PolicyStatement({
        sid: 'ReadWorkshopLambda',
        effect: iam.Effect.ALLOW,
        actions: ['lambda:GetFunction', 'lambda:GetFunctionConfiguration'],
        resources: props.userIds.map((userId) => `${arnPrefix('lambda')}:function:workshop-${userId}-fn`),
      }),
      // SSM はパラメータの参照だけを許可する
      new iam.PolicyStatement({
        sid: 'ReadWorkshopSsm',
        effect: iam.Effect.ALLOW,
        actions: ['ssm:GetParameter'],
        resources: props.userIds.map((userId) => `${arnPrefix('ssm')}:parameter/workshop/${userId}/*`),
      }),
    ];

    if (props.codeCommitRepositoryName !== undefined) {
      // clone（GitPull）と PR の調査（読み取り）だけを許可する。push は許可しない
      statements.push(
        new iam.PolicyStatement({
          sid: 'ReadWorkshopRepository',
          effect: iam.Effect.ALLOW,
          actions: [
            'codecommit:GitPull',
            'codecommit:ListPullRequests',
            'codecommit:GetPullRequest',
            'codecommit:DescribePullRequestEvents',
            'codecommit:GetCommentsForPullRequest',
            'codecommit:GetDifferences',
          ],
          resources: [`${arnPrefix('codecommit')}:${props.codeCommitRepositoryName}`],
        }),
      );
    }

    this.policy = new iam.ManagedPolicy(this, 'Policy', {
      managedPolicyName: 'WorkshopParticipantPolicy',
      description: 'Read-only policy for workshop participants (attach to the code-server role)',
      statements,
    });
  }
}
