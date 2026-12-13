import { describe, expect, it } from "vitest";
import { isSessionRenewalDue } from "./sessionToken";

const DAY_MS = 24 * 60 * 60 * 1000;
const ISSUED_AT_MS = Date.UTC(2026, 0, 1);

function tokenIssuedAt(iat: unknown): string {
  const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${encode({ alg: "HS256" })}.${encode({ id: "user", iat })}.signature`;
}

describe("isSessionRenewalDue", () => {
  it("leaves a recent session alone and renews one a few days old", () => {
    const token = tokenIssuedAt(ISSUED_AT_MS / 1000);
    expect(isSessionRenewalDue(token, ISSUED_AT_MS + DAY_MS)).toBe(false);
    expect(isSessionRenewalDue(token, ISSUED_AT_MS + 4 * DAY_MS)).toBe(true);
  });

  it("does not renew a token it cannot read", () => {
    expect(isSessionRenewalDue("not-a-token", ISSUED_AT_MS + 30 * DAY_MS)).toBe(false);
    expect(isSessionRenewalDue(tokenIssuedAt("soon"), ISSUED_AT_MS + 30 * DAY_MS)).toBe(false);
  });
});
