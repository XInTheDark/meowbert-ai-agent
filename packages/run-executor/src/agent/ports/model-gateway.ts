import type { Response } from "openai/resources/responses/responses";

// Why the run calls the model. The gateway picks the model and the output limit for each purpose
// from the run's route, so an executor never chooses what it is billed for.
export type ModelCallPurpose = "turn" | "compaction" | "title" | "web_search";

export class StatefulSessionLostError extends Error {
  readonly code = "stateful_session_lost" as const;

  constructor(message: string) {
    super(message);
    this.name = "StatefulSessionLostError";
  }
}

export interface ModelGatewayRequest {
  purpose: ModelCallPurpose;
  // A Responses API request body without `model`.
  body: Record<string, unknown>;
  headers?: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
  // Session id for providers that resume upstream sessions (ChatGPT Codex).
  sessionId?: string;
  onEvent?: (event: unknown) => void;
  // Which try of the executor's own retry loop this is, for request logs.
  attempt?: number;
  // When true, a stateful provider with no session holding this conversation (none left from an
  // earlier run, or the one in use died) should throw StatefulSessionLostError instead of replaying
  // the full uncached history into a new one, so the executor can roll over the window first.
  rolloverOnSessionLoss?: boolean;
}

export interface ModelGatewayResult {
  response: Response;
  // What the response cost in weighted tokens; null when the provider reported no usage.
  weightedTokens: number | null;
}

export interface StageNativeFileInput {
  sourcePath: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  mtimeMs: number;
}

export interface StagedNativeFile {
  stagedPath: string;
  mimeType: string | null;
  sizeBytes: number;
}

// Every model call a run makes. The cloud worker calls the provider directly; other executors go
// through the control plane's model proxy, which holds the keys and settles usage.
export interface ModelGateway {
  create(request: ModelGatewayRequest): Promise<ModelGatewayResult>;
  // True when the run's subscription user has used up their allowance.
  isQuotaExceeded(): Promise<boolean>;
  // Optional for stateful session-backed providers (such as agy_acp): false when no live
  // upstream session can be hooked onto, so Full idle compaction can roll over instead of replaying cold.
  // It is a cheap check made before the request exists; `rolloverOnSessionLoss` covers a session
  // that turns out not to fit the request.
  hasLiveSession?: () => Promise<boolean> | boolean;
  // Optional for host-backed runtimes with native read_file (such as agy_acp): stages a validated
  // workspace file into the runtime's isolated readable media directory without base64 round-tripping.
  stageNativeFile?: (input: StageNativeFileInput) => Promise<StagedNativeFile>;
}
