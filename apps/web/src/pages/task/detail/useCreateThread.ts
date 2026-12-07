import { useState } from "react";
import type { TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import type { SelectedTextQuote } from "../../../components/taskConversation/selectedTextQuoteUtils";
import type { ApiClient } from "../../../lib/api";
import type { TaskAttachment, TaskToolOptions } from "../../../lib/types";
import { joinTaskMessage } from "../../../lib/utils";
import { createTaskThread } from "../../../task/taskThreads";
import type { TaskThreadSidebarPanel } from "./taskThreadSidebarTypes";

function combineSelectedTextQuotes(quotes: SelectedTextQuote[]): SelectedTextQuote | null {
  if (quotes.length === 0) {
    return null;
  }

  if (quotes.length === 1) {
    return quotes[0];
  }

  return {
    text: quotes.map((quote, index) => [
      `Snippet ${index + 1}${quote.location ? ` (${quote.location})` : ""}:`,
      quote.text
    ].join("\n")).join("\n\n"),
    location: null
  };
}

export interface NewThreadRequest {
  followUp: string;
  attachments: TaskAttachment[];
  selectedTexts: SelectedTextQuote[];
  toolOptions: TaskToolOptions;
  selectedAgentId: string | null;
  includeFullHistory: boolean;
  readOnly: boolean;
  executionTargetOverride: TaskExecutionTarget | null;
}

/** Creates a thread from a composer panel's draft; `onCreated` runs once the thread exists. */
export function useCreateThread(input: {
  api: ApiClient;
  panel: Extract<TaskThreadSidebarPanel, { kind: "compose" }>;
  workspaceMemoryEnabled: boolean;
  allowComputerUse: boolean;
  onCreated: (taskId: string) => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createThread(request: NewThreadRequest): Promise<void> {
    const message = joinTaskMessage(request.followUp, request.attachments);
    if (!message.trim()) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const created = await createTaskThread({
        api: input.api,
        taskId: input.panel.taskId,
        pendingThreadTaskId: input.panel.pendingThreadTaskId,
        messageId: input.panel.parentMessageId,
        message,
        attachments: request.attachments,
        selectedText: combineSelectedTextQuotes(request.selectedTexts),
        toolOptions: request.toolOptions,
        workspaceMemoryEnabled: input.workspaceMemoryEnabled,
        allowComputerUse: input.allowComputerUse,
        selectedAgentId: request.selectedAgentId,
        includeFullHistory: request.includeFullHistory,
        readOnly: request.readOnly,
        ...(request.executionTargetOverride ? { executionTarget: request.executionTargetOverride } : {})
      });
      input.onCreated(created.taskId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  return { isSubmitting, error, setError, createThread };
}
