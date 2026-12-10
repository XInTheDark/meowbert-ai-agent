import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/config.js", () => ({
  config: {
    limits: {}
  }
}));

vi.mock("../../lib/db.js", () => ({
  query: vi.fn(),
  withTransaction: vi.fn()
}));

vi.mock("../../services/billing/entitlements.js", () => ({
  getPromptEntitlementStatus: vi.fn()
}));

vi.mock("../../services/tasks/recurring-run-entitlement.js", () => ({
  recordRecurringRunPromptUsageIfRequired: vi.fn(),
  resolveRecurringRunPromptEntitlement: vi.fn()
}));

vi.mock("../../services/tasks/task-service/index.js", () => ({
  enqueueRun: vi.fn()
}));

import { createTaskBodySchema, taskAttachmentsSchema, taskForkBody, taskParametersPatchBody } from "./shared.js";

describe("taskForkBody", () => {
  it("accepts the task-file copy option for private forks", () => {
    expect(taskForkBody.parse({ copyTaskFiles: false })).toEqual({ copyTaskFiles: false });
    expect(taskForkBody.parse({ copyTaskFiles: true })).toEqual({ copyTaskFiles: true });
  });
});

describe("taskParametersPatchBody", () => {
  it("accepts workflow patch with standard and long_horizon types", () => {
    const standardParsed = taskParametersPatchBody.parse({
      workflow: { type: "standard" }
    });
    expect(standardParsed.workflow?.type).toBe("standard");

    const longHorizonParsed = taskParametersPatchBody.parse({
      workflow: {
        type: "long_horizon",
        tokenBudget: 50_000
      }
    });
    expect(longHorizonParsed.workflow).toEqual({
      type: "long_horizon",
      tokenBudget: 50_000
    });
  });

  it("accepts workflow patch with agent_swarm type and rejects the old roster fields", () => {
    const swarmParsed = taskParametersPatchBody.parse({
      workflow: { type: "agent_swarm", routerId: "router-1", spawnEffort: 5, advanced: { maxDepth: 1, laneMaxSteps: null } }
    });
    expect(swarmParsed.workflow).toMatchObject({ type: "agent_swarm", routerId: "router-1", spawnEffort: 5, advanced: { maxDepth: 1 } });
    expect(() => taskParametersPatchBody.parse({ workflow: { type: "agent_swarm", workerCount: 4 } })).toThrow();
  });
});

describe("createTaskBodySchema", () => {
  it("accepts incognito task creation", () => {
    const parsed = createTaskBodySchema.parse({
      message: "keep this off the task list",
      incognito: true
    });

    expect(parsed.incognito).toBe(true);
  });

  it.each(["/app/config/global.json", "../../config/global.json", "inputs/../../secret", "C:\\secret.txt"])("rejects the attachment path %s", (attachmentPath) => {
    const attachment = { kind: "file", label: "x", content: attachmentPath, relativePath: attachmentPath };
    expect(taskAttachmentsSchema.safeParse([attachment]).success).toBe(false);
    expect(taskAttachmentsSchema.safeParse([{ ...attachment, relativePath: "inputs/x" }]).success).toBe(false);
  });

  it("accepts attachment paths inside the task and free text in notes", () => {
    expect(taskAttachmentsSchema.safeParse([
      { kind: "file", label: "x", content: "inputs/my file.pdf", relativePath: "inputs/my file.pdf" },
      { kind: "note", label: "n", content: "see /etc/hosts and ../other" }
    ]).success).toBe(true);
  });

  it("accepts canvas attachments and interactive canvas task fields", () => {
    const parsed = createTaskBodySchema.parse({
      message: "Update this canvas",
      interactiveCanvasId: "11111111-1111-4111-8111-111111111111",
      interactiveCanvasIntent: "update",
      attachments: [
        {
          kind: "canvas",
          label: "Quadratics Lab",
          content: "Canvas: Quadratics Lab",
          relativePath: "canvases/quadratics-lab"
        }
      ]
    });

    expect(parsed.interactiveCanvasId).toBe("11111111-1111-4111-8111-111111111111");
    expect(parsed.interactiveCanvasIntent).toBe("update");
    expect(parsed.attachments?.[0]?.kind).toBe("canvas");
  });

  it("accepts Quality control as a workflow composer mode", () => {
    const parsed = createTaskBodySchema.parse({
      message: "Polish this report",
      workflow: {
        type: "quality_control",
        tokenBudget: 75_000
      }
    });

    expect(parsed.workflow).toEqual({
      type: "quality_control",
      tokenBudget: 75_000
    });
  });

  it("accepts Deep Research as a workflow composer mode", () => {
    const parsed = createTaskBodySchema.parse({
      message: "Research this thoroughly",
      workflow: {
        type: "deep_research",
        tokenBudget: 75_000
      }
    });

    expect(parsed.workflow).toEqual({
      type: "deep_research",
      tokenBudget: 75_000
    });
  });

  it("accepts timeBudgetMinutes and the review toggle in workflow create schema", () => {
    const parsed = createTaskBodySchema.parse({
      message: "Long running task",
      workflow: {
        type: "long_horizon",
        tokenBudget: 50_000,
        timeBudgetMinutes: 60,
        enableReviewPhase: true
      }
    });

    expect(parsed.workflow).toEqual({
      type: "long_horizon",
      tokenBudget: 50_000,
      timeBudgetMinutes: 60,
      enableReviewPhase: true
    });
  });

  it("still accepts the retired Clarify toggle from older clients", () => {
    expect(() => createTaskBodySchema.parse({
      message: "Long running task",
      workflow: { type: "long_horizon", tokenBudget: null, enableClarifyPhase: true }
    })).not.toThrow();
  });

  it("accepts Agent Swarm budgets and advanced settings", () => {
    const parsed = createTaskBodySchema.parse({
      message: "Bounded swarm task",
      workflow: {
        type: "agent_swarm",
        budgetsEnabled: true,
        tokenBudget: 80_000,
        timeBudgetMinutes: 60,
        advanced: { autoCheck: false }
      }
    });

    expect(parsed.workflow).toMatchObject({ budgetsEnabled: true, tokenBudget: 80_000, timeBudgetMinutes: 60 });
    expect(() => createTaskBodySchema.parse({
      message: "Unknown setting",
      workflow: { type: "agent_swarm", advanced: { reviewRounds: 2 } }
    })).toThrow();
  });
});
