import { describe, expect, it } from "vitest";
import { parseAgentPresetsDraft, parseModelMetadataDraft } from "./adminSettingsDrafts";

it("accepts ordered fallback IDs alongside arbitrary model metadata and rejects malformed lists", () => {
  const metadata = { primary: { fallbackModels: ["backup", "last"], input_tokens: 2 }, backup: { type: "claude" } };
  expect(parseModelMetadataDraft(JSON.stringify(metadata))).toEqual(metadata);
  for (const fallbackModels of ["backup", [""], [null], [3]]) {
    expect(() => parseModelMetadataDraft(JSON.stringify({ primary: { fallbackModels } }))).toThrow(/fallbackModels/);
  }
});

function swarmDraft(fields: Record<string, unknown>): string {
  return JSON.stringify([{
    id: "research-swarm", name: "Research Swarm", description: "Lanes for research",
    requiresSuperAdmin: false, payload: {}, mode: "agent_swarm", leaderAgentId: "luna", ...fields
  }]);
}

describe("agent preset draft", () => {
  it("keeps a swarm preset's router, budgets and advanced lane limits", () => {
    const [preset] = parseAgentPresetsDraft(swarmDraft({
      routerId: "auto", spawnEffort: 5, budgetsEnabled: true, tokenBudget: 2_000_000,
      advanced: { maxLanesPerParent: 4, laneMaxSteps: null, autoCheck: false }
    }));

    expect(preset).toMatchObject({
      routerId: "auto",
      spawnEffort: 5,
      budgetsEnabled: true,
      tokenBudget: 2_000_000,
      advanced: { maxLanesPerParent: 4, laneMaxSteps: null, autoCheck: false, maxDepth: 2 }
    });
  });

  it("accepts tokenBudget 0 or null to disable the token budget on a swarm preset", () => {
    const [zero] = parseAgentPresetsDraft(swarmDraft({ budgetsEnabled: true, tokenBudget: 0, timeBudgetMinutes: 30 }));
    const [cleared] = parseAgentPresetsDraft(swarmDraft({ budgetsEnabled: true, tokenBudget: null, timeBudgetMinutes: 30 }));

    expect(zero).toMatchObject({ budgetsEnabled: true, timeBudgetMinutes: 30 });
    expect(zero).not.toHaveProperty("tokenBudget");
    expect(cleared).not.toHaveProperty("tokenBudget");
  });

  it("rejects swarm fields the API would refuse", () => {
    expect(() => parseAgentPresetsDraft(swarmDraft({ leaderAgentId: undefined }))).toThrow(/leaderAgentId/);
    expect(() => parseAgentPresetsDraft(swarmDraft({ spawnEffort: 6 }))).toThrow(/spawnEffort/);
    expect(() => parseAgentPresetsDraft(swarmDraft({ tokenBudget: -1 }))).toThrow(/tokenBudget/);
    expect(() => parseAgentPresetsDraft(swarmDraft({ advanced: { maxDepth: 9 } }))).toThrow(/maxDepth/);
    expect(() => parseAgentPresetsDraft(swarmDraft({ advanced: { workerCount: 3 } }))).toThrow(/unknown advanced field/);
  });
});
