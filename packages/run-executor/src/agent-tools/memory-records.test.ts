import { describe, expect, it } from "vitest";
import { buildResponseTools } from "./availability.js";
import { MEMORY_QUERY_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_SET_TOOL_NAME } from "./memory-records.js";

const options = { webSearch: false, memorySearch: false, scheduleTask: false, subtasks: false, computerUse: false, enabledSkills: [], enabledSources: [] };

function recordToolNames(availability: Parameters<typeof buildResponseTools>[2]): string[] {
  return buildResponseTools(options, [], availability)
    .flatMap((tool) => (tool.type === "function" ? [tool.name] : []))
    .filter((name) => [MEMORY_SET_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_QUERY_TOOL_NAME].includes(name))
    .sort();
}

describe("Memory record tools", () => {
  it("are all offered when Memory is on, even with Memory search off", () => {
    expect(recordToolNames({ allowMemoryRecordTools: true, allowMemoryRecordWrites: true }))
      .toEqual([MEMORY_QUERY_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_SET_TOOL_NAME]);
  });

  it("only let read-only tasks query", () => {
    expect(recordToolNames({ allowMemoryRecordTools: true, allowMemoryRecordWrites: false })).toEqual([MEMORY_QUERY_TOOL_NAME]);
  });

  it("are not offered when Memory is off", () => {
    expect(recordToolNames({ allowMemoryRecordTools: false, allowMemoryRecordWrites: true })).toEqual([]);
  });
});
