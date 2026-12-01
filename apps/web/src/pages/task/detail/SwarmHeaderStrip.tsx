import { Users } from "lucide-react";
import type { AgentSwarmBoardItemView, AgentSwarmView } from "@meowbert/shared/agent-swarm-view";
import { ACTIVE_SWARM_LANE_STATUSES, listDormantSwarmLanes } from "./swarmLaneGroups";
import { SwarmLaneMenu, type SwarmLaneMenuItem } from "./SwarmLaneMenu";

interface SwarmHeaderStripProps {
  view: AgentSwarmView;
  rootTaskId: string;
  onOpenLane: (laneId: string) => void;
}

function firstLine(text: string | null): string {
  return (text ?? "").trim().split("\n")[0] ?? "";
}

const OPEN_BOARD_STATUSES = new Set<AgentSwarmBoardItemView["status"]>(["todo", "doing", "blocked"]);

// Open items first, each with its status and owner; an item a lane owns opens that lane.
export function toBoardMenuItems(view: AgentSwarmView): SwarmLaneMenuItem[] {
  const laneTitles = new Map(view.lanes.map((lane) => [lane.id, lane.title]));
  const ordered = [...view.board].sort((left, right) =>
    Number(!OPEN_BOARD_STATUSES.has(left.status)) - Number(!OPEN_BOARD_STATUSES.has(right.status)) || left.number - right.number);
  return ordered.map((item) => {
    const owner = item.ownerIsLeader ? "leader" : item.ownerLaneId ? laneTitles.get(item.ownerLaneId) ?? "lane" : "unassigned";
    // Only a lane in this view can be opened; one the view doesn't have yet would be a dead click.
    const laneId = item.ownerLaneId && laneTitles.has(item.ownerLaneId) ? item.ownerLaneId : null;
    return { id: `board-${item.number}`, title: `#${item.number} ${item.title}`, detail: `${item.status}, ${owner}`, laneId };
  });
}

// The swarm at a glance in the task header: the lanes still working, the dormant ones the leader
// can resume, and the board's open items.
export function SwarmHeaderStrip(props: SwarmHeaderStripProps) {
  if (props.view.lanes.length === 0 && props.view.board.length === 0) return null;
  const working = props.view.lanes
    .filter((lane) => ACTIVE_SWARM_LANE_STATUSES.has(lane.status))
    .map((lane) => ({ id: lane.id, title: lane.title, detail: firstLine(lane.latestNote) || lane.status }));
  const dormant = listDormantSwarmLanes(props.view.lanes, props.rootTaskId)
    .map((lane) => ({ id: lane.id, title: lane.title, detail: firstLine(lane.summary) }));
  return (
    <div className="task-workflow-strip" role="region" aria-label="Agent Swarm">
      <span className="task-workflow-strip-main">
        <span className="task-workflow-strip-tag"><Users size={14} aria-hidden="true" /><span>Agent Swarm</span></span>
      </span>
      <div className="task-workflow-strip-metrics">
        <SwarmLaneMenu label="Working" title="Lanes still working" items={working} onOpenLane={props.onOpenLane} />
        {props.view.budgetsEnabled && props.view.tokenBudget ? (
          <span className="task-workflow-strip-chip">
            <span>Budget</span><strong>{Math.round((props.view.spentTokens / props.view.tokenBudget) * 100)}%</strong>
          </span>
        ) : null}
        {dormant.length > 0 ? (
          <SwarmLaneMenu label="Dormant" title="Lanes the leader can resume" items={dormant} onOpenLane={props.onOpenLane} />
        ) : null}
        {props.view.board.length > 0 ? (
          <SwarmLaneMenu label="Board" title="Swarm board: open items first" items={toBoardMenuItems(props.view)}
            count={props.view.board.filter((item) => OPEN_BOARD_STATUSES.has(item.status)).length} onOpenLane={props.onOpenLane} />
        ) : null}
      </div>
    </div>
  );
}
