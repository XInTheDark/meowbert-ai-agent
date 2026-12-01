import {
  BOARD_MAX_ITEMS,
  BOARD_OWNER_NONE,
  BOARD_OWNER_SELF,
  type SwarmBoardChange,
  type SwarmBoardItem,
  type SwarmBoardStatus
} from "@meowbert/run-executor/agent-swarm/board-types";
import { SwarmToolError } from "./tool-error.js";

export interface PlannedBoardWrite {
  item: number;
  isNew: boolean;
  title: string;
  status: SwarmBoardStatus;
  ownerTaskId: string | null;
  detail: string | null;
  outputs: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The lane ids a set of changes names as owners, to check against the swarm before planning.
export function namedBoardOwners(changes: SwarmBoardChange[]): string[] {
  return [...new Set(changes.flatMap((change) => change.owner && UUID.test(change.owner) ? [change.owner.toLowerCase()] : []))];
}

function resolveOwner(owner: string, callerTaskId: string, knownOwners: ReadonlySet<string>): string | null {
  if (owner === BOARD_OWNER_NONE) return null;
  if (owner === BOARD_OWNER_SELF) return callerTaskId;
  if (!UUID.test(owner)) throw new SwarmToolError(`Owner "${owner}" is not a lane_id, "me" or "none".`);
  const laneId = owner.toLowerCase();
  if (!knownOwners.has(laneId)) throw new SwarmToolError(`Owner ${owner} is not a split lane of this swarm.`);
  return laneId;
}

// Turns tool changes into full rows to write. Every change is checked before anything is written, so
// a call applies whole or not at all. knownOwners holds the lane ids (and the leader) that may own items.
export function planBoardChanges(input: {
  current: SwarmBoardItem[];
  changes: SwarmBoardChange[];
  callerTaskId: string;
  knownOwners: ReadonlySet<string>;
}): PlannedBoardWrite[] {
  const byNumber = new Map(input.current.map((item) => [item.item, item]));
  let nextNumber = Math.max(0, ...input.current.map((item) => item.item)) + 1;
  const touched = new Set<number>();
  const writes = input.changes.map((change): PlannedBoardWrite => {
    const owner = change.owner === null ? undefined : resolveOwner(change.owner, input.callerTaskId, input.knownOwners);
    if (change.item === null) {
      if (!change.title) throw new SwarmToolError("A new board item needs a title.");
      const item = nextNumber++;
      return { item, isNew: true, title: change.title, status: change.status ?? "todo", ownerTaskId: owner ?? null, detail: change.detail, outputs: change.outputs };
    }
    const existing = byNumber.get(change.item);
    if (!existing) throw new SwarmToolError(`The board has no item #${change.item}.`);
    if (touched.has(change.item)) throw new SwarmToolError(`Item #${change.item} is changed twice in one call; combine the changes.`);
    touched.add(change.item);
    return {
      item: existing.item,
      isNew: false,
      title: change.title ?? existing.title,
      status: change.status ?? existing.status,
      ownerTaskId: owner === undefined ? existing.owner_id : owner,
      detail: change.detail ?? existing.detail,
      outputs: change.outputs ?? existing.outputs
    };
  });
  const total = input.current.length + writes.filter((write) => write.isNew).length;
  if (total > BOARD_MAX_ITEMS) {
    throw new SwarmToolError(`The board holds at most ${BOARD_MAX_ITEMS} items. Group related work into fewer items.`);
  }
  return writes;
}
