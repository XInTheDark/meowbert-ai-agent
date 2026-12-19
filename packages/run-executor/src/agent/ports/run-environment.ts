import type { MachineProvider } from "./machine-host.js";
import type { ModelGateway } from "./model-gateway.js";
import type { RunControl } from "./run-control.js";
import type { ExecutorSettings } from "./executor-settings.js";
import type { RunFeatures } from "./run-features.js";
import type { startMcpServer } from "../mcp-client.js";

export interface RunFinishedOutcome {
  status: "completed" | "parked" | "failed" | "cancelled";
  message?: string;
  // Hint for stateful session pools: "discard" drops the session immediately (e.g. one-shot Check
  // lanes), "priority" keeps a waiting parent ahead of dormant sessions during pool eviction.
  sessionRetention?: "discard" | "normal" | "priority";
}

// What an executor needs from wherever it runs: the control plane, the model, and a machine.
export interface RunEnvironment {
  control: RunControl;
  models: ModelGateway;
  machines: MachineProvider;
  settings: ExecutorSettings;
  features: RunFeatures;
  connectSkill?: typeof startMcpServer;
  onRunFinished?: (outcome: RunFinishedOutcome) => Promise<void> | void;
}
