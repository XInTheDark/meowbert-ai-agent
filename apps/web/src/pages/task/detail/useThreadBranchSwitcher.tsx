import { type JSX, useMemo, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { TaskDetail, TaskMessage } from "../../../lib/types";
import { buildTaskMessageTree, getSiblingsForMessage, resolveLeafFromMessage } from "../../../task/taskMessageTree";
import { switchTaskBranch } from "./taskDetailMutations";

function buildThreadCountsMap(taskDetail: TaskDetail | null): Record<string, number> {
  const entries = taskDetail?.thread_counts ?? [];
  return Object.fromEntries(entries.map((entry) => [entry.parent_message_id, entry.count]));
}

function ThreadBranchSwitcher(props: {
  currentIndex: number;
  siblingCount: number;
  disabled: boolean;
  onSwitch: (direction: -1 | 1) => void;
}) {
  return (
    <div className="branch-switcher">
      <button
        type="button"
        className="branch-nav-btn"
        onClick={() => props.onSwitch(-1)}
        disabled={props.disabled}
        title="Previous branch"
      >
        &lt;
      </button>
      <span className="branch-index">
        Branch {props.currentIndex + 1}/{props.siblingCount}
      </span>
      <button
        type="button"
        className="branch-nav-btn"
        onClick={() => props.onSwitch(1)}
        disabled={props.disabled}
        title="Next branch"
      >
        &gt;
      </button>
    </div>
  );
}

/**
 * The thread's message tree along its active branch, and the switcher shown on messages that have
 * sibling branches. Switching asks the server to move the active leaf, then follows it locally.
 */
export function useThreadBranchSwitcher(input: {
  api: ApiClient;
  taskId: string;
  taskDetail: TaskDetail | null;
  activeLeafMessageId: string | null;
  setActiveLeafMessageId: (messageId: string | null) => void;
  setError: (error: string | null) => void;
}) {
  const { activeLeafMessageId, taskDetail } = input;
  const [branchSwitchingTo, setBranchSwitchingTo] = useState<string | null>(null);
  const messageTree = useMemo(() => {
    return buildTaskMessageTree(
      taskDetail?.messages ?? [],
      activeLeafMessageId ?? taskDetail?.active_leaf_message_id ?? null
    );
  }, [activeLeafMessageId, taskDetail?.active_leaf_message_id, taskDetail?.messages]);
  const threadCountsByParentMessageId = useMemo(() => buildThreadCountsMap(taskDetail), [taskDetail]);
  const hydratedMessageIds = useMemo(
    () => new Set(messageTree.activeMessages.map((message) => message.id)),
    [messageTree.activeMessages]
  );

  async function switchBranch(message: TaskMessage, direction: -1 | 1): Promise<void> {
    const siblings = getSiblingsForMessage(messageTree, message);
    const currentIndex = siblings.findIndex((candidate) => candidate.id === message.id);
    if (siblings.length < 2 || currentIndex < 0) {
      return;
    }

    const targetMessage = siblings[(currentIndex + direction + siblings.length) % siblings.length];
    const targetLeafMessageId = resolveLeafFromMessage(messageTree, targetMessage.id);
    if (!targetLeafMessageId) {
      return;
    }

    setBranchSwitchingTo(targetLeafMessageId);
    try {
      await switchTaskBranch(input.api, input.taskId, targetLeafMessageId);
      input.setActiveLeafMessageId(targetLeafMessageId);
    } catch (err) {
      input.setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBranchSwitchingTo(null);
    }
  }

  function renderBranchSwitcher(message: TaskMessage): JSX.Element | null {
    const siblings = getSiblingsForMessage(messageTree, message);
    const currentIndex = siblings.findIndex((candidate) => candidate.id === message.id);
    if (siblings.length < 2 || currentIndex < 0) {
      return null;
    }

    return (
      <ThreadBranchSwitcher
        currentIndex={currentIndex}
        siblingCount={siblings.length}
        disabled={branchSwitchingTo !== null}
        onSwitch={(direction) => void switchBranch(message, direction)}
      />
    );
  }

  return { messageTree, threadCountsByParentMessageId, hydratedMessageIds, renderBranchSwitcher };
}
