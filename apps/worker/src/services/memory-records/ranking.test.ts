import { describe, expect, it } from "vitest";
import { rankRecords } from "./ranking.js";

const records = [
  { id: "deploy", key: "deploy-target", value: "Deployments go to the staging cluster first." },
  { id: "format", key: "report-format", value: "Reports are sent as PDF." },
  { id: "budget", key: "cloud-budget", value: "Spend at most 200 dollars a month on compute." }
];

const ids = (ranked: Array<{ item: { id: string } }>) => ranked.map((entry) => entry.item.id);

describe("rankRecords", () => {
  it("matches words, including word prefixes, when meaning search is off", () => {
    expect(ids(rankRecords({ query: "deploy", records, similarities: null, limit: 10 }))).toEqual(["deploy"]);
  });

  it("finds a record by meaning when no words match", () => {
    const similarities = new Map([["budget", 0.82], ["deploy", 0.2], ["format", 0.1]]);
    expect(ids(rankRecords({ query: "how much can we spend on servers", records, similarities, limit: 1 }))).toEqual(["budget"]);
  });

  it("ranks a record found by both words and meaning above one found by either alone", () => {
    const similarities = new Map([["budget", 0.9], ["format", 0.85], ["deploy", 0.1]]);
    expect(ids(rankRecords({ query: "report", records, similarities, limit: 2 }))[0]).toBe("format");
  });
});
