import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DATE_OID, dbConfigFromEnv, pgTypes } from "../src";

describe("dbConfigFromEnv", () => {
  it("uses DATABASE_URL locally, with the haunting schema by default", () => {
    expect(dbConfigFromEnv({ DATABASE_URL: " postgres://localhost:5433/haunting " })).toEqual({
      kind: "url",
      url: "postgres://localhost:5433/haunting",
      schema: "haunting",
    });
  });

  it("uses the Amplify branch when AMPLIFY_BACKEND_BRANCH_ARN is set", () => {
    const arn = "arn:aws:amplifygen3:us-east-1:779227446268:app/haunting/environment/production/branch/main";
    expect(dbConfigFromEnv({ AMPLIFY_BACKEND_BRANCH_ARN: arn, DB_SCHEMA: "t1" })).toEqual({ kind: "amplify", branchArn: arn, schema: "t1" });
  });

  it("refuses both, neither, or an unsafe schema, naming variables but never values", () => {
    expect(() => dbConfigFromEnv({ DATABASE_URL: "postgres://x", AMPLIFY_BACKEND_BRANCH_ARN: "arn:x" })).toThrow(/not both/);
    expect(() => dbConfigFromEnv({})).toThrow("Missing environment variables: DATABASE_URL or AMPLIFY_BACKEND_BRANCH_ARN");
    expect(() => dbConfigFromEnv({ DATABASE_URL: "postgres://secret@x", DB_SCHEMA: "x;drop" })).toThrow(TypeError);
  });
});

describe("pgTypes", () => {
  it("keeps every date column as the civil date text the server sent", () => {
    const parse = pgTypes.getTypeParser(DATE_OID, "text") as (v: string) => unknown;
    fc.assert(
      fc.property(fc.date({ min: new Date("1900-01-01"), max: new Date("2199-12-31"), noInvalidDate: true }), (d) => {
        const text = d.toISOString().slice(0, 10);
        expect(parse(text)).toBe(text);
      }),
    );
  });

  it("leaves other types to node-postgres (int4 is parsed to a number)", () => {
    expect((pgTypes.getTypeParser(23, "text") as (v: string) => unknown)("42")).toBe(42);
  });
});
