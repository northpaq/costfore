import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { publicErrorCode } = await import("../lib/rankings");

describe("publicErrorCode", () => {
  it("returns PostgreSQL's SQLSTATE, never the message", () => {
    const err = Object.assign(new Error('password authentication failed for user "amplify_admin"'), { code: "28P01" });
    expect(publicErrorCode(err)).toBe("28P01");
    expect(publicErrorCode(Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), { code: "ECONNREFUSED" }))).toBe("ECONNREFUSED");
  });

  it("returns the Amplify token service's error type, never the message", () => {
    const err = Object.assign(new Error("User arn:aws:iam::779227446268:role/x is not authorized"), {
      name: "DatabaseConnectorError",
      errorType: "AccessDeniedException",
      status: 403,
    });
    expect(publicErrorCode(err)).toBe("AccessDeniedException");
  });

  it("passes through the names of missing variables, which contain no values", () => {
    expect(publicErrorCode(new Error("Missing environment variables: DATABASE_URL or AMPLIFY_BACKEND_BRANCH_ARN"))).toBe(
      "Missing environment variables: DATABASE_URL or AMPLIFY_BACKEND_BRANCH_ARN",
    );
  });

  it("hides anything that isn't a plain code", () => {
    expect(publicErrorCode(new Error("connect to db.example.com failed"))).toBe("UNKNOWN");
    expect(publicErrorCode(Object.assign(new Error("x"), { code: "secret value with spaces" }))).toBe("UNKNOWN");
    expect(publicErrorCode("boom")).toBe("UNKNOWN");
    expect(publicErrorCode(null)).toBe("UNKNOWN");
  });
});
