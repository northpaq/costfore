import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { checkConfig, RefreshStack, type RefreshConfig } from "../lib/refresh-stack.ts";

const ACCOUNT = "476932321065";
const REGION = "us-east-2";
const BRANCH = `arn:aws:amplifygen3:${REGION}:${ACCOUNT}:app/haunting-report/environment/production/branch/main`;
const codeDir = mkdtempSync(join(tmpdir(), "lambda-"));
writeFileSync(join(codeDir, "lambda.cjs"), "exports.handler = async () => {};");

const config: RefreshConfig = {
  branchArn: BRANCH,
  databaseHost: "relay.example.amplifygen3.aws",
  databasePort: 5432,
  databaseName: "app",
  alertEmail: "owner@example.com",
  tokenParameterName: "/haunting/socrata-app-token",
  codeDir,
  monthlyBudgetUsd: 30,
};

function synth(c: RefreshConfig = config) {
  const stack = new RefreshStack(new App(), "HauntingRefresh", c, { env: { account: ACCOUNT, region: REGION } });
  return Template.fromStack(stack);
}

const t = synth();

describe("refresh Lambda", () => {
  it("runs Node 24 with 2 GB and Lambda's full 15 minutes, pointed at the production branch", () => {
    t.hasResourceProperties("AWS::Lambda::Function", {
      Runtime: "nodejs24.x",
      Handler: "lambda.handler",
      MemorySize: 2048,
      Timeout: 900,
      Environment: {
        Variables: {
          AMPLIFY_BACKEND_BRANCH_ARN: BRANCH,
          AMPLIFY_DATABASE_HOST: config.databaseHost,
          AMPLIFY_DATABASE_PORT: "5432",
          AMPLIFY_DATABASE_NAME: "app",
          DB_SCHEMA: "haunting",
          SOCRATA_TOKEN_PARAMETER: "/haunting/socrata-app-token",
        },
      },
    });
  });

  it("is never retried, by the schedule or by Lambda's async invoke", () => {
    t.hasResourceProperties("AWS::Lambda::EventInvokeConfig", { MaximumRetryAttempts: 0 });
    t.hasResourceProperties("AWS::Scheduler::Schedule", { Target: Match.objectLike({ RetryPolicy: Match.objectLike({ MaximumRetryAttempts: 0 }) }) });
  });

  it("keeps its logs 30 days", () => {
    t.hasResourceProperties("AWS::Logs::LogGroup", { RetentionInDays: 30 });
  });
});

describe("least privilege", () => {
  const statements = Object.values(t.findResources("AWS::IAM::Policy")).flatMap(
    (p) => (p as { Properties: { PolicyDocument: { Statement: { Sid?: string; Action: string | string[]; Resource: unknown; Condition?: unknown }[] } } }).Properties.PolicyDocument.Statement,
  );
  const bySid = (sid: string) => statements.find((s) => s.Sid === sid);

  it("has no statement on every resource", () => {
    for (const s of statements) expect(JSON.stringify(s.Resource)).not.toBe('"*"');
  });

  it("connects only to the one backend branch, in this account", () => {
    expect(bySid("BackendConnect")).toMatchObject({ Action: "amplifygen3:Connect", Resource: BRANCH, Condition: { StringEquals: { "aws:ResourceAccount": ACCOUNT } } });
    expect(bySid("BackendDatabaseToken")).toMatchObject({ Action: "signin:CreateOAuth2Token", Resource: "arn:aws:signin:*:*:service-principal/amplifygen3.amazonaws.com" });
  });

  it("reads and decrypts only the Socrata token parameter", () => {
    const arn = `arn:aws:ssm:${REGION}:${ACCOUNT}:parameter/haunting/socrata-app-token`;
    expect(bySid("SocrataToken")).toMatchObject({ Action: "ssm:GetParameter", Resource: arn });
    expect(bySid("SocrataTokenDecrypt")).toMatchObject({
      Action: "kms:Decrypt",
      Condition: { StringEquals: { "kms:ViaService": `ssm.${REGION}.amazonaws.com`, "kms:EncryptionContext:PARAMETER_ARN": arn } },
    });
  });

  it("lets only the scheduler invoke the function", () => {
    const invokes = statements.filter((s) => [s.Action].flat().includes("lambda:InvokeFunction"));
    expect(invokes.length).toBeGreaterThan(0);
    const roles = t.findResources("AWS::IAM::Role");
    const principals = Object.values(roles).map((r) => JSON.stringify((r as { Properties: { AssumeRolePolicyDocument: unknown } }).Properties.AssumeRolePolicyDocument));
    expect(principals.some((p) => p.includes("scheduler.amazonaws.com"))).toBe(true);
  });
});

describe("schedule, alarms and budget", () => {
  it("runs at 06:00 UTC every day", () => {
    t.hasResourceProperties("AWS::Scheduler::Schedule", { ScheduleExpression: "cron(0 6 * * ? *)", ScheduleExpressionTimezone: "Etc/UTC", State: "ENABLED" });
  });

  it("emails the owner when a run fails or no run succeeds for 26 hours", () => {
    t.resourceCountIs("AWS::CloudWatch::Alarm", 2);
    t.hasResourceProperties("AWS::SNS::Subscription", { Protocol: "email", Endpoint: "owner@example.com" });
    t.hasResourceProperties("AWS::CloudWatch::Alarm", { EvaluationPeriods: 26, DatapointsToAlarm: 26, TreatMissingData: "breaching" });
    t.hasResourceProperties("AWS::CloudWatch::Alarm", { MetricName: "Errors", Threshold: 1, TreatMissingData: "notBreaching" });
  });

  it("alerts at 80% and 100% of $30 a month", () => {
    t.hasResourceProperties("AWS::Budgets::Budget", {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 30, Unit: "USD" }, TimeUnit: "MONTHLY" }),
      NotificationsWithSubscribers: [
        Match.objectLike({ Notification: Match.objectLike({ Threshold: 80 }) }),
        Match.objectLike({ Notification: Match.objectLike({ Threshold: 100 }) }),
      ],
    });
  });
});

describe("checkConfig", () => {
  it("lists every missing or wrong value, so synth fails before anything deploys", () => {
    expect(() => checkConfig({}, ACCOUNT, REGION)).toThrow(/branchArn.*databaseHost.*databasePort.*databaseName.*alertEmail.*tokenParameterName.*codeDir.*monthlyBudgetUsd/);
  });

  it("refuses a branch in another account or region", () => {
    expect(() => checkConfig({ ...config, branchArn: BRANCH.replace(ACCOUNT, "111122223333") }, ACCOUNT, REGION)).toThrow(/must be in 476932321065 us-east-2/);
    expect(() => checkConfig({ ...config, branchArn: BRANCH.replace(REGION, "us-east-1") }, ACCOUNT, REGION)).toThrow(/must be in/);
  });
});
