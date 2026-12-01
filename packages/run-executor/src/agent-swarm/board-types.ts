// The swarm board: one list of work items for a whole swarm, shared by the leader and its lanes and
// kept in the database, so it outlives context windows, model switches and finished lanes.
export const BOARD_ITEM_STATUSES = ["todo", "doing", "blocked", "done", "dropped"] as const;
export type SwarmBoardStatus = (typeof BOARD_ITEM_STATUSES)[number];
export const OPEN_BOARD_ITEM_STATUSES: readonly SwarmBoardStatus[] = ["todo", "doing", "blocked"];

export const BOARD_MAX_ITEMS = 100;
export const BOARD_TITLE_MAX_CHARS = 200;
export const BOARD_TEXT_MAX_CHARS = 1_000;
// Owner values a model can pass besides a lane_id.
export const BOARD_OWNER_SELF = "me";
export const BOARD_OWNER_NONE = "none";

export interface SwarmBoardItem {
  item: number;
  title: string;
  status: SwarmBoardStatus;
  // A lane's task id, or the leader's (the swarm task id); null when unassigned.
  owner_id: string | null;
  owner_kind: "leader" | "lane" | null;
  owner_title: string | null;
  // Whether the owner is still working: a running lane, or the leader.
  owner_active: boolean;
  detail: string | null;
  outputs: string | null;
  updated_at: string;
}

// For each field, null leaves an existing item's value as it is. A change without an item number
// adds a new item and needs a title.
export interface SwarmBoardChange {
  item: number | null;
  title: string | null;
  status: SwarmBoardStatus | null;
  owner: string | null;
  detail: string | null;
  outputs: string | null;
}

export function isOpenBoardItem(item: Pick<SwarmBoardItem, "status">): boolean {
  return OPEN_BOARD_ITEM_STATUSES.includes(item.status);
}

// Open items nobody is working on: unassigned, or owned by a lane that has finished.
export function listUnattendedBoardItems(items: SwarmBoardItem[]): SwarmBoardItem[] {
  return items.filter((item) => item.status !== "blocked" && isOpenBoardItem(item) && !item.owner_active);
}

function formatOwner(item: SwarmBoardItem): string {
  if (item.owner_kind === "leader") return "leader";
  if (item.owner_kind === "lane") return `lane ${item.owner_title ?? ""}${item.owner_active ? "" : " (finished)"}, lane_id ${item.owner_id}`;
  return "unassigned";
}

export function formatBoardItemLine(item: SwarmBoardItem): string {
  return `- #${item.item} ${item.title} (${item.status}, ${formatOwner(item)})`;
}
