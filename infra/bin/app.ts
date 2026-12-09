/** CDK entry. Values come from cdk.json "context" (or -c on the command line); run with AWS_PROFILE=northpaq. */
import { fileURLToPath } from "node:url";
import { App } from "aws-cdk-lib";
import { RefreshStack } from "../lib/refresh-stack.ts";

const ACCOUNT = "476932321065";
const REGION = "us-east-2"; // the account's organization policy allows workloads only in us-east-2 (deployment.md)

const app = new App();
const ctx = (key: string) => app.node.tryGetContext(key) as string | undefined;
new RefreshStack(
  app,
  "HauntingRefresh",
  {
    branchArn: ctx("branchArn") ?? "",
    databaseHost: ctx("databaseHost") ?? "",
    databasePort: Number(ctx("databasePort") ?? 0),
    databaseName: ctx("databaseName") ?? "",
    alertEmail: ctx("alertEmail") ?? "",
    tokenParameterName: ctx("tokenParameterName") ?? "/haunting/socrata-app-token",
    codeDir: fileURLToPath(new URL("../../apps/refresh/dist/lambda/", import.meta.url)),
    monthlyBudgetUsd: Number(ctx("monthlyBudgetUsd") ?? 30),
  },
  { env: { account: ACCOUNT, region: REGION }, description: "Haunting Report nightly refresh (spec: aws-platform)" },
);
