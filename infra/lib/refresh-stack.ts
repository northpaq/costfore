/**
 * HauntingRefresh (spec: aws-platform, design "Infrastructure"): the nightly refresh Lambda and its role,
 * the 06:00 UTC schedule, two alarms that email the owner, and a monthly budget alert.
 * The Amplify app itself (hosting, database, firewall) is created by the owner in the Amplify console.
 */
import { Duration, Stack, TimeZone, type StackProps } from "aws-cdk-lib";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as actions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as targets from "aws-cdk-lib/aws-scheduler-targets";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";

export interface RefreshConfig {
  /** The production backend branch: arn:aws:amplifygen3:<region>:<account>:app/<app>/environment/production/branch/<branch>. */
  branchArn: string;
  /** The branch's Postgres relay, from `aws amplifygen3 deployment get` (not secrets). */
  databaseHost: string;
  databasePort: number;
  databaseName: string;
  /** Where alarms and budget alerts go. */
  alertEmail: string;
  /** SSM SecureString holding the Socrata app token, created by the owner. */
  tokenParameterName: string;
  /** Folder holding lambda.cjs (apps/refresh/dist/lambda). */
  codeDir: string;
  monthlyBudgetUsd: number;
}

const BRANCH_ARN = /^arn:aws:amplifygen3:([a-z0-9-]+):(\d{12}):app\/[^/]+\/environment\/[^/]+\/branch\/[^/]+$/;

/** Throws with every problem listed, so a missing `cdk.json` value fails synth instead of deploying something broken. */
export function checkConfig(c: Partial<RefreshConfig>, account: string, region: string): RefreshConfig {
  const problems: string[] = [];
  const m = BRANCH_ARN.exec(c.branchArn ?? "");
  if (!m) problems.push("branchArn must be an Amplify backend branch ARN");
  else if (m[1] !== region || m[2] !== account) problems.push(`branchArn must be in ${account} ${region}`);
  if (!c.databaseHost || !/^[a-z0-9.-]+$/i.test(c.databaseHost)) problems.push("databaseHost is required");
  if (!Number.isInteger(c.databasePort) || (c.databasePort as number) < 1 || (c.databasePort as number) > 65535) problems.push("databasePort must be a port number");
  if (!c.databaseName || !/^[a-z0-9_-]+$/i.test(c.databaseName)) problems.push("databaseName is required");
  if (!c.alertEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.alertEmail)) problems.push("alertEmail must be an email address");
  if (!c.tokenParameterName?.startsWith("/")) problems.push("tokenParameterName must be an SSM parameter path");
  if (!c.codeDir) problems.push("codeDir is required");
  if (!(Number(c.monthlyBudgetUsd) > 0)) problems.push("monthlyBudgetUsd must be positive");
  if (problems.length > 0) throw new Error(`HauntingRefresh config: ${problems.join("; ")}`);
  return c as RefreshConfig;
}

export class RefreshStack extends Stack {
  readonly fn: lambda.Function;

  constructor(scope: Construct, id: string, config: RefreshConfig, props: StackProps & { env: { account: string; region: string } }) {
    super(scope, id, props);
    const { account, region } = props.env;
    const c = checkConfig(config, account, region);
    const parameterArn = `arn:aws:ssm:${region}:${account}:parameter${c.tokenParameterName}`;

    const logGroup = new logs.LogGroup(this, "RefreshLogs", { retention: logs.RetentionDays.ONE_MONTH });

    this.fn = new lambda.Function(this, "Refresh", {
      description: "Nightly neighborhood-rankings refresh (aws-platform D3)",
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      code: lambda.Code.fromAsset(c.codeDir),
      handler: "lambda.handler",
      memorySize: 2048,
      timeout: Duration.minutes(15),
      logGroup,
      environment: {
        AMPLIFY_BACKEND_BRANCH_ARN: c.branchArn,
        AMPLIFY_DATABASE_HOST: c.databaseHost,
        AMPLIFY_DATABASE_PORT: String(c.databasePort),
        AMPLIFY_DATABASE_NAME: c.databaseName,
        DB_SCHEMA: "haunting",
        SOCRATA_TOKEN_PARAMETER: c.tokenParameterName,
      },
    });
    // No retries: a failed run leaves yesterday's rankings live and the alarm fires.
    this.fn.configureAsyncInvoke({ retryAttempts: 0, maxEventAge: Duration.hours(1) });

    // Database access, as the Amplify permissions guide lists it: this one branch, in this account only.
    this.fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BackendConnect",
        actions: ["amplifygen3:Connect"],
        resources: [c.branchArn],
        conditions: { StringEquals: { "aws:ResourceAccount": account } },
      }),
    );
    this.fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BackendDatabaseToken",
        actions: ["signin:CreateOAuth2Token"],
        resources: ["arn:aws:signin:*:*:service-principal/amplifygen3.amazonaws.com"],
      }),
    );
    this.fn.addToRolePolicy(new iam.PolicyStatement({ sid: "SocrataToken", actions: ["ssm:GetParameter"], resources: [parameterArn] }));
    // SecureString decryption with the AWS-managed key, only through SSM and only for that parameter.
    this.fn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "SocrataTokenDecrypt",
        actions: ["kms:Decrypt"],
        resources: [`arn:aws:kms:${region}:${account}:key/*`],
        conditions: {
          StringEquals: { "kms:ViaService": `ssm.${region}.amazonaws.com`, "kms:EncryptionContext:PARAMETER_ARN": parameterArn },
        },
      }),
    );

    new scheduler.Schedule(this, "Nightly", {
      description: "Refresh neighborhood rankings after midnight in New York",
      schedule: scheduler.ScheduleExpression.cron({ minute: "0", hour: "6", timeZone: TimeZone.ETC_UTC }),
      target: new targets.LambdaInvoke(this.fn, { retryAttempts: 0, maxEventAge: Duration.hours(1) }),
    });

    const topic = new sns.Topic(this, "Alerts", { displayName: "Haunting Report alerts" });
    topic.addSubscription(new subs.EmailSubscription(c.alertEmail));
    const notify = new actions.SnsAction(topic);

    const errors = this.fn.metricErrors({ period: Duration.hours(1), statistic: "Sum" });
    const failed = new cloudwatch.Alarm(this, "RefreshFailed", {
      alarmDescription: "The nightly refresh failed. Yesterday's rankings are still live. See the Lambda's logs.",
      metric: errors,
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    failed.addAlarmAction(notify);

    const succeeded = new cloudwatch.MathExpression({
      expression: "FILL(invocations, 0) - FILL(errors, 0)",
      usingMetrics: { invocations: this.fn.metricInvocations({ period: Duration.hours(1), statistic: "Sum" }), errors },
      period: Duration.hours(1),
      label: "Successful refreshes",
    });
    const missing = new cloudwatch.Alarm(this, "RefreshMissing", {
      alarmDescription: "No successful refresh in 26 hours: the schedule may not be running.",
      metric: succeeded,
      threshold: 1,
      evaluationPeriods: 26,
      datapointsToAlarm: 26,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.BREACHING,
    });
    missing.addAlarmAction(notify);

    new budgets.CfnBudget(this, "MonthlyBudget", {
      budget: { budgetName: "haunting-report-monthly", budgetType: "COST", timeUnit: "MONTHLY", budgetLimit: { amount: c.monthlyBudgetUsd, unit: "USD" } },
      notificationsWithSubscribers: [80, 100].map((threshold) => ({
        notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold, thresholdType: "PERCENTAGE" },
        subscribers: [{ subscriptionType: "EMAIL", address: c.alertEmail }],
      })),
    });
  }
}
