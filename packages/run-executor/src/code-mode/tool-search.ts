import type { FunctionTool } from "openai/resources/responses/responses";
import type { SearchToolsArguments } from "./search-tools-tool.js";
import { groupColdTools, normalizeGroupId, OTHER_GROUP, toolGroupId } from "./tool-catalog.js";
import { renderToolDocumentation, summarizeTool } from "./tool-signatures.js";

// A search across every tool stops here; a search within one group returns every match.
const MAX_RESULTS_ACROSS_GROUPS = 20;
const MAX_GROUP_PREVIEW_TOOLS = 10;
const MAX_NAME_SUGGESTIONS = 5;

type ToolEntry = { name: string; summary: string } | { name: string; documentation: string };
type GroupEntry = { group: string; tools: number; tool_names: string[] };

export type ToolSearchResult =
  | { groups: GroupEntry[]; note: string }
  | { tools: ToolEntry[]; not_found?: string[]; suggestions?: string[]; groups?: string[]; note?: string }
  | { error: string; groups: string[] };

const SKILLS_NOTE = "Skills that are not loaded yet are not listed; find them with list_skills and load one with enable_skill.";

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
  // Tools outside any group share the catch-all "other", which says nothing about them.
  const group = toolGroupId(tool);
  const groupWords = group === OTHER_GROUP ? [] : words(group);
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
    ...(notFound.length > 0 ? { not_found: notFound, note: SKILLS_NOTE } : {}),
    ...(suggestions.length > 0 ? { suggestions } : {})
  };
}

// `tools` is everything exec can call this turn. Names and queries reach all of them; groups cover
// the cold tools exec lists only by name.
export function searchTools(tools: FunctionTool[], args: SearchToolsArguments): ToolSearchResult {
  if (args.names && args.names.length > 0) {
    return findByName(tools, args.names, args.full_docs ?? true);
  }

  const fullDocs = args.full_docs ?? false;
  const groups = groupColdTools(tools);
  const groupId = args.group?.trim() ? normalizeGroupId(args.group) : null;
  const group = groupId ? groups.find((entry) => entry.id === groupId) : undefined;
  if (groupId && !group) {
    return { error: `Unknown group: ${args.group}`, groups: groups.map((entry) => entry.id) };
  }

  const query = args.query?.trim();
  if (query) {
    const matches = group ? rankByQuery(group.tools, query) : rankByQuery(tools, query).slice(0, MAX_RESULTS_ACROSS_GROUPS);
    return {
      tools: describe(matches, fullDocs),
      ...(matches.length === 0 ? { note: SKILLS_NOTE, ...(!group ? { groups: groups.map((entry) => entry.id) } : {}) } : {})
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
    note: SKILLS_NOTE
  };
}
