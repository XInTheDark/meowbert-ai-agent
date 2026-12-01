// The two notes a task keeps across context windows. continuity.md is the current state and opens
// every new window, so its size limit is enforced when it is written: a note that only grows ends up
// showing new windows a fraction of itself. log.md is the running record, read only on demand.
export const CONTINUITY_NOTE_PATH = "continuity.md";
// Windows used to label the note this way, and agents copied the path.
export const LEGACY_CONTINUITY_NOTE_PATH = "notes/continuity.md";
export const LOG_NOTE_PATH = "log.md";
export const CONTINUITY_NOTE_MAX_BYTES = 32_000;

export function isContinuityNotePath(path: string): boolean {
  return path === CONTINUITY_NOTE_PATH || path === LEGACY_CONTINUITY_NOTE_PATH;
}

export function formatNoteLimit(bytes: number): string {
  return `${Math.round(bytes / 1_000)} KB`;
}

export function continuityNoteTooLargeMessage(bytes: number): string {
  return [
    `${CONTINUITY_NOTE_PATH} would be ${bytes.toLocaleString("en-US")} bytes, over its ${formatNoteLimit(CONTINUITY_NOTE_MAX_BYTES)} limit.`,
    "It holds only the current state of the task, so rewrite it whole with notes_write_file:",
    `remove what is finished or no longer true, and append anything worth keeping to ${LOG_NOTE_PATH} instead.`
  ].join(" ");
}
