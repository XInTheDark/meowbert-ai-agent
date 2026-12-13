import type { FunctionTool } from "openai/resources/responses/responses";
import type { SearchToolsArguments } from "./search-tools-tool.js";
import { groupColdTools, normalizeGroupId, toolGroupId } from "./tool-catalog.js";
import type { LoadableCapability } from "./tools-prompt.js";
import { renderToolDocumentation, summarizeTool } from "./tool-signatures.js";

// A search across every tool stops here; a search within one group returns every match.
const MAX_RESULTS_ACROSS_GROUPS = 20;
const MAX_GROUP_PREVIEW_TOOLS = 10;
const MAX_NAME_SUGGESTIONS = 5;
const MAX_NOT_LOADED_MATCHES = 5;

type ToolEntry = { name: string; summary: string } | { name: string; documentation: string };
type GroupEntry = { group: string; tools: number; tool_names: string[] };
// A skill or tool group whose tools exec cannot call until enable_skill loads it.
type NotLoadedEntry = { id: string; description: string };

export type ToolSearchResult =
  | { groups: GroupEntry[]; not_loaded?: NotLoadedEntry[]; note?: string }
  | { tools: ToolEntry[]; not_found?: string[]; suggestions?: string[]; groups?: string[]; not_loaded?: NotLoadedEntry[]; note?: string }
  | { error: string; groups: string[] };

const NOT_LOADED_NOTE = "Entries under not_loaded are skills and tool groups whose tools you cannot call yet. Load one with enable_skill and its tools are described to you.";
const NOT_FOUND_NOTE = "A tool of a skill that is not loaded is not listed. Search by query to find the skill, then load it with enable_skill.";

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1);
}

function stemWord(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s")) return word.slice(0, -1);
  return word;
}

function matchesToken(candidates: string[], queryWord: string): "exact" | "fuzzy" | "none" {
  if (candidates.includes(queryWord)) return "exact";
  const queryStem = stemWord(queryWord);
  for (const candidate of candidates) {
    if (stemWord(candidate) === queryStem) return "fuzzy";
    if (queryWord.length >= 3 && candidate.length >= 3 && (candidate.startsWith(queryWord) || queryWord.startsWith(candidate))) {
      return "fuzzy";
    }
  }
  return "none";
}

function scoreField(candidates: string[], queryWord: string, exactWeight: number, fuzzyWeight: number): number {
  const match = matchesToken(candidates, queryWord);
  return match === "exact" ? exactWeight : match === "fuzzy" ? fuzzyWeight : 0;
}

function parameterNames(tool: FunctionTool): string[] {
  const properties = (tool.parameters as { properties?: Record<string, unknown> } | null)?.properties;
  return properties ? Object.keys(properties) : [];
}

// Name matches count most, then group, then parameter names and description.
function scoreTool(tool: FunctionTool, queryWords: string[]): number {
  const nameWords = words(tool.name);
  const groupWords = words(toolGroupId(tool) ?? "");
  const parameterWords = parameterNames(tool).flatMap(words);
  const descriptionWords = words(tool.description ?? "");
  return queryWords.reduce((score, word) => score
    + scoreField(nameWords, word, 4, 2)
    + scoreField(groupWords, word, 2, 1)
    + scoreField(parameterWords, word, 1.5, 0.5)
    + scoreField(descriptionWords, word, 1.5, 0.5), 0);
}

function rankByQuery(tools: FunctionTool[], query: string): FunctionTool[] {
  const queryWords = words(query);
  if (queryWords.length === 0) return [];
  return tools
    .map((tool) => ({ tool, score: scoreTool(tool, queryWords) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.tool);
}

function describe(tools: FunctionTool[], fullDocs: boolean): ToolEntry[] {
  return tools.map((tool) => fullDocs
    ? { name: tool.name, documentation: renderToolDocumentation(tool) }
    : { name: tool.name, summary: summarizeTool(tool) });
}

function normalizeToolName(rawName: string): string {
  const trimmed = rawName.trim();
  return trimmed.startsWith("tools.") ? trimmed.slice("tools.".length) : trimmed;
}

function suggestToolsForMissingNames(tools: FunctionTool[], missingNames: string[]): string[] {
  const found = new Set<string>();
  for (const rawName of missingNames) {
    const normalized = normalizeToolName(rawName).toLowerCase();
    // An empty name would match every tool.
    if (normalized.length === 0) continue;
    const directMatches = tools.filter((tool) => {
      const lower = tool.name.toLowerCase();
      return lower.endsWith(`__${normalized}`) || lower.includes(normalized);
    });
    if (directMatches.length > 0) {
      for (const tool of directMatches) found.add(tool.name);
      continue;
    }
    for (const ranked of rankByQuery(tools, normalized).slice(0, 3)) {
      found.add(ranked.name);
    }
  }
  return [...found].slice(0, MAX_NAME_SUGGESTIONS);
}

function findByName(tools: FunctionTool[], names: string[], fullDocs: boolean): ToolSearchResult {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const normalized = names.map(normalizeToolName);
  const notFound = normalized.filter((name) => !byName.has(name));
  const suggestions = notFound.length > 0 ? suggestToolsForMissingNames(tools, notFound) : [];
  return {
    tools: describe(normalized.flatMap((name) => byName.get(name) ?? []), fullDocs),
    ...(notFound.length > 0 ? { not_found: notFound, note: NOT_FOUND_NOTE } : {}),
    ...(suggestions.length > 0 ? { suggestions } : {})
  };
}

function notLoadedEntry(capability: LoadableCapability): NotLoadedEntry {
  return { id: capability.id, description: capability.description };
}

function withNotLoaded(entries: LoadableCapability[]): { not_loaded?: NotLoadedEntry[]; note?: string } {
  return entries.length > 0 ? { not_loaded: entries.map(notLoadedEntry), note: NOT_LOADED_NOTE } : {};
}

// ID and name matches count most, as a tool's name does.
function rankNotLoaded(capabilities: LoadableCapability[], query: string): LoadableCapability[] {
  const queryWords = words(query);
  return capabilities
    .map((capability) => ({
      capability,
      score: queryWords.reduce((score, word) => score
        + scoreField([...words(capability.id), ...words(capability.name ?? "")], word, 4, 2)
        + scoreField(words(capability.description), word, 1.5, 0.5), 0)
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, MAX_NOT_LOADED_MATCHES)
    .map((entry) => entry.capability);
}

// `tools` is everything exec can call this turn, and `loadable` everything enable_skill can load.
// Names and queries reach every tool; groups cover the cold ones, which the prompt lists by summary.
// A skill that is not loaded has no tools to show, so it is reported under not_loaded instead.
export function searchTools(tools: FunctionTool[], args: SearchToolsArguments, loadable: LoadableCapability[] = []): ToolSearchResult {
  if (args.names && args.names.length > 0) {
    return findByName(tools, args.names, args.full_docs ?? true);
  }

  const fullDocs = args.full_docs ?? false;
  const groups = groupColdTools(tools);
  const loadedGroupIds = new Set(groups.map((entry) => normalizeGroupId(entry.id)));
  const notLoaded = loadable.filter((capability) => !loadedGroupIds.has(normalizeGroupId(capability.id)));
  const groupId = args.group?.trim() ? normalizeGroupId(args.group) : null;
  const group = groupId ? groups.find((entry) => normalizeGroupId(entry.id) === groupId) : undefined;
  if (groupId && !group) {
    const match = notLoaded.filter((capability) => normalizeGroupId(capability.id) === groupId);
    return match.length > 0
      ? { tools: [], ...withNotLoaded(match) }
      : { error: `Unknown group: ${args.group}`, groups: groups.map((entry) => entry.id) };
  }

  const query = args.query?.trim();
  if (query) {
    const matches = group ? rankByQuery(group.tools, query) : rankByQuery(tools, query).slice(0, MAX_RESULTS_ACROSS_GROUPS);
    return {
      tools: describe(matches, fullDocs),
      ...(matches.length === 0 && !group ? { groups: groups.map((entry) => entry.id) } : {}),
      ...(group ? {} : withNotLoaded(rankNotLoaded(notLoaded, query)))
    };
  }
  if (group) {
    return { tools: describe(group.tools, fullDocs) };
  }
  return {
    groups: groups.map((entry) => ({
      group: entry.id,
      tools: entry.tools.length,
      tool_names: entry.tools.slice(0, MAX_GROUP_PREVIEW_TOOLS).map((tool) => tool.name)
    })),
    ...withNotLoaded(notLoaded)
  };
}
