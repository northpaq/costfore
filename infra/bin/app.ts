/** CDK entry. Values come from cdk.json "context" (or -c on the command line); run with AWS_PROFILE=predictif. */
import { fileURLToPath } from "node:url";
import { App } from "aws-cdk-lib";
import { RefreshStack } from "../lib/refresh-stack.ts";

const ACCOUNT = "779227446268";
const REGION = "us-east-1";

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
