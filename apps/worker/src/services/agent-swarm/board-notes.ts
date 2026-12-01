import {
  formatBoardItemLine,
  isOpenBoardItem,
  listUnattendedBoardItems,
  type SwarmBoardItem
} from "@meowbert/run-executor/agent-swarm/board-types";

// Enough for a working board; the board tool shows the rest.
const MAX_LISTED_ITEMS = 40;

function listLines(items: SwarmBoardItem[]): string[] {
  const lines = items.slice(0, MAX_LISTED_ITEMS).map(formatBoardItemLine);
  return items.length > MAX_LISTED_ITEMS ? [...lines, `- ...and ${items.length - MAX_LISTED_ITEMS} more; call board to see them.`] : lines;
}

// The leader's view of the board at the start of a user turn: what is still open.
export function buildBoardTurnNote(items: SwarmBoardItem[]): string | null {
  if (items.length === 0) return null;
  const open = items.filter(isOpenBoardItem);
  const closed = items.length - open.length;
  return [
    open.length > 0 ? "[Swarm board] Open items:" : "[Swarm board] Every item is done or dropped.",
    ...listLines(open),
    ...(closed > 0 && open.length > 0 ? [`${closed} done or dropped item${closed === 1 ? "" : "s"} not shown.`] : [])
  ].join("\n");
}

// Added to lane results: the items those lanes held, and the open work nobody is doing once no lane
// is running, so finished lanes never leave the swarm silently stopped.
export function buildBoardMergeNote(input: {
  items: SwarmBoardItem[];
  mergedLaneIds: string[];
  anyLaneActive: boolean;
}): string | null {
  if (input.items.length === 0) return null;
  const merged = new Set(input.mergedLaneIds);
  const held = input.items.filter((item) => item.owner_id !== null && merged.has(item.owner_id) && isOpenBoardItem(item));
  const unattended = input.anyLaneActive ? [] : listUnattendedBoardItems(input.items).filter((item) => !held.includes(item));
  if (held.length === 0 && unattended.length === 0) return null;
  return [
    "[Swarm board]",
    ...(held.length > 0
      ? ["These lanes still hold open items:", ...listLines(held),
        "Update the board: mark what they finished done, with where the output is and how you checked it, and reassign or reopen the rest."]
      : []),
    ...(unattended.length > 0
      ? ["No lane is running, and nobody is working on these open items:", ...listLines(unattended),
        "Start lanes for them, do them yourself, or mark them dropped with the reason."]
      : [])
  ].join("\n");
}
