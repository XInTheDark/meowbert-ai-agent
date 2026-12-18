import type { JSX } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";
import type { HistoricalConversationItemsProps } from "./HistoricalConversationItems";
import type { ConversationActivityGroup } from "./conversationActivityEntries";
import { getInlineResponseSegments } from "../../task/inlineResponseSegments";
import { getModelRetryMessageDetails } from "../../task/taskConversationDisplay";
import { buildTaskMessageExpansionKey } from "../../task/taskMessageExpansionPreferences";
import { ThoughtSummaryBubble } from "./ThoughtSummaryBubble";
import { ToolGroupBubble } from "./ToolGroupBubble";
import { buildActivityThoughtSummary } from "./shared";

export function HistoricalActivityGroup(props: HistoricalConversationItemsProps & {
  group: ConversationActivityGroup;
  groupKey: string;
  isComplete: boolean;
  part?: "tools" | "notices";
}): JSX.Element {
  const { group, groupKey } = props;
  const showTools = props.part !== "notices";
  const showNotices = props.part !== "tools";
  const thoughtSummary = props.resolvedAssistantMessageDisplayPreferences.showThoughts && group.thoughts.length > 0
    ? buildActivityThoughtSummary(group.thoughts, props.resolvedAssistantMessageDisplayPreferences)
    : undefined;
  const latestNotice = group.notices[group.notices.length - 1];
  const activeRetry = latestNotice?.id === props.messages[props.messages.length - 1]?.id
    ? getModelRetryMessageDetails(latestNotice) : null;
  const noticeIds = group.notices.map((notice) => notice.id);
  const groupMessageIds = new Set(group.messageIds);
  const sourceMessageIds = props.messages.filter((message) => groupMessageIds.has(message.id)
    && message.role === "assistant" && !message.content_json.text && getInlineResponseSegments(message).length === 0)
    .map((message) => message.id);
  const hydratedIds = new Set([...props.hydratedMessageIds,
    ...group.toolGroup.filter((tool) => tool.id.includes(":response-tool:")).map((tool) => tool.id)]);

  return (
    <>
      {!showTools ? null : group.toolGroup.length > 0 ? (
        <ToolGroupBubble toolGroup={group.toolGroup} groupKey={groupKey} messageIds={sourceMessageIds}
          hydratedMessageIds={hydratedIds} onExpandRequested={props.onToolGroupExpandRequested}
          isSelected={props.selectedToolGroupKey === groupKey} thoughtSummary={thoughtSummary}
          onInspectRequested={props.onToolGroupInspectorRequested} collapsed={props.isComplete}
          running={!props.isComplete} turnState={group.turnState}
          expansionKey={props.taskId ? buildTaskMessageExpansionKey(props.taskId, groupKey) : undefined} />
      ) : thoughtSummary ? <ThoughtSummaryBubble {...thoughtSummary} /> : null}
      {showNotices && group.notices.length > 0 ? (
        <div className="chat-bubble activity-notices" data-message-id={noticeIds[0]}
          data-last-message-id={noticeIds[noticeIds.length - 1]} data-message-ids={noticeIds.join(" ")}>
          <button type="button" className={`activity-notices-button${props.selectedNoticeGroupKey === groupKey ? " active" : ""}`}
            onClick={() => props.onToolGroupInspectorRequested({ groupKey, toolGroup: [], notices: group.notices, view: "notices" })}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{group.notices.length} error{group.notices.length === 1 ? "" : "s"} &amp; recovery notice{group.notices.length === 1 ? "" : "s"}</span>
            {activeRetry ? <span className="activity-notices-retry">Retrying, attempt {activeRetry.attempt}/{activeRetry.maxAttempts}</span> : null}
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </>
  );
}
