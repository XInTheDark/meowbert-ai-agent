import type { SelectedTextQuote } from "../../../components/taskConversation/selectedTextQuoteUtils";

export type TaskThreadSidebarPanel =
  | {
    kind: "list";
    taskId: string;
    parentMessageId: string;
    parentTaskRootPath: string | null;
    selectedTextFilter?: SelectedTextQuote | null;
  }
  | {
    kind: "compose";
    taskId: string;
    parentMessageId: string;
    parentTaskRootPath: string | null;
    selectedText: SelectedTextQuote | null;
    pendingThreadTaskId: string;
  }
  | {
    kind: "conversation";
    taskId: string;
  };

export interface OpenThreadConversationOptions {
  replaceTop?: boolean;
  parentTaskId?: string;
  parentMessageId?: string | null;
  selectedText?: SelectedTextQuote | null;
}
