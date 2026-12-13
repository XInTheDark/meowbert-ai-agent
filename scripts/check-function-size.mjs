#!/usr/bin/env node
// Enforces the function size rule in AGENTS.md. A function's own logic (no blank or comment lines,
// JSX markup or nested callbacks) stays within MAX_OWN_LINES, and no function calls more than
// MAX_HOOK_CALLS React hooks. Functions already over a limit are listed in the baseline and may
// only shrink.
//
//   node scripts/check-function-size.mjs            check against the baseline
//   node scripts/check-function-size.mjs --update   drop fixed functions and lower shrunk ones
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

export const MAX_OWN_LINES = 120;
export const MAX_HOOK_CALLS = 20;
const DECLARATIVE_MARKER = "function-size: declarative";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_ROOTS = ["apps/web/src", "apps/api/src", "apps/worker/src", "apps/desktop/src", "packages/shared/src", "packages/backend-core/src", "packages/run-executor/src"];
const BASELINE_PATH = path.join(REPO_ROOT, "scripts/function-size-baseline.json");

function isFunctionNode(node) {
  return ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node);
}

function isJsxNode(node) {
  return ts.isJsxElement(node) || ts.isJsxFragment(node) || ts.isJsxSelfClosingElement(node);
}

/** A stable name: the function's own name, or for a callback the call it is passed to. */
function functionLabel(node, sourceFile) {
  if (node.name) return node.name.getText(sourceFile);
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) return parent.name.getText(sourceFile);
  if (ts.isCallExpression(parent)) {
    const callee = parent.expression.getText(sourceFile).replace(/\s+/g, "");
    const firstString = parent.arguments.find((argument) => ts.isStringLiteralLike(argument));
    return firstString ? `${callee}(${firstString.getText(sourceFile)})` : callee;
  }
  return "<anonymous>";
}

function hasDeclarativeMarker(node, sourceFile) {
  let owner = node;
  while (owner.parent && (ts.isVariableDeclaration(owner.parent) || ts.isVariableDeclarationList(owner.parent) || ts.isVariableStatement(owner.parent))) {
    owner = owner.parent;
  }
  const comments = ts.getLeadingCommentRanges(sourceFile.text, owner.getFullStart()) ?? [];
  return comments.some((range) => sourceFile.text.slice(range.pos, range.end).includes(DECLARATIVE_MARKER));
}

function isHookCall(node, sourceFile) {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
  return /^use[A-Z]/.test(name) && !(ts.isPropertyAccessExpression(callee) && callee.expression.getText(sourceFile) !== "React");
}

/** Measures the own logic lines and hook calls of every function in one source file. */
export function measureSource(fileName, text) {
  const kind = fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const lineOf = (position) => sourceFile.getLineAndCharacterOfPosition(position).line;
  const textLines = text.split("\n");
  const results = [];
  const seenKeys = new Map();

  function measure(node, qualifiedName) {
    const excluded = new Set();
    let hookCalls = 0;
    const exclude = (inner) => {
      for (let line = lineOf(inner.getStart(sourceFile)); line <= lineOf(inner.getEnd()); line++) excluded.add(line);
    };
    const visitBody = (child) => {
      if (child !== node && (isFunctionNode(child) || isJsxNode(child))) {
        exclude(child);
        if (isJsxNode(child)) ts.forEachChild(child, visitBody);
        return;
      }
      if (isHookCall(child, sourceFile)) hookCalls++;
      ts.forEachChild(child, visitBody);
    };
    visitBody(node);

    let ownLines = 0;
    for (let line = lineOf(node.getStart(sourceFile)); line <= lineOf(node.getEnd()); line++) {
      const content = textLines[line]?.trim() ?? "";
      if (excluded.has(line) || content === "" || /^(\/\/|\/\*|\*)/.test(content)) continue;
      ownLines++;
    }
    const count = (seenKeys.get(qualifiedName) ?? 0) + 1;
    seenKeys.set(qualifiedName, count);
    results.push({
      name: count === 1 ? qualifiedName : `${qualifiedName}#${count}`,
      line: lineOf(node.getStart(sourceFile)) + 1,
      ownLines,
      hookCalls,
      declarative: hasDeclarativeMarker(node, sourceFile)
    });
  }

  function walk(node, parentName) {
    let name = parentName;
    if (isFunctionNode(node)) {
      name = parentName ? `${parentName} > ${functionLabel(node, sourceFile)}` : functionLabel(node, sourceFile);
      measure(node, name);
    }
    ts.forEachChild(node, (child) => walk(child, name));
  }
  walk(sourceFile, "");
  return results;
}

/** Which limits a measured function breaks; a declarative marker only lifts the line limit. */
export function violations(measurement) {
  const broken = {};
  if (measurement.ownLines > MAX_OWN_LINES && !measurement.declarative) broken.ownLines = measurement.ownLines;
  if (measurement.hookCalls > MAX_HOOK_CALLS) broken.hookCalls = measurement.hookCalls;
  return broken;
}

function sourceFiles(root) {
  const directory = path.join(REPO_ROOT, root);
  if (!fs.existsSync(directory)) return [];
  const files = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "dist") walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        files.push(full);
      }
    }
  };
  walk(directory);
  return files;
}

/** Every function over a limit, keyed `file > name`. */
export function collectOffenders() {
  const offenders = {};
  for (const root of SOURCE_ROOTS) {
    for (const file of sourceFiles(root)) {
      const relative = path.relative(REPO_ROOT, file);
      for (const measurement of measureSource(file, fs.readFileSync(file, "utf8"))) {
        const broken = violations(measurement);
        if (Object.keys(broken).length > 0) offenders[`${relative} > ${measurement.name}`] = { ...broken, line: measurement.line };
      }
    }
  }
  return offenders;
}

/** Compares offenders with the baseline: new or grown ones fail, fixed or shrunk ones need --update. */
export function compareWithBaseline(offenders, baseline) {
  const failures = [];
  const stale = [];
  for (const [key, current] of Object.entries(offenders)) {
    const allowed = baseline[key];
    for (const metric of ["ownLines", "hookCalls"]) {
      if (current[metric] === undefined) continue;
      if (allowed?.[metric] === undefined) failures.push(`${key} (line ${current.line}): ${metric} ${current[metric]} is over the limit`);
      else if (current[metric] > allowed[metric]) failures.push(`${key} (line ${current.line}): ${metric} grew from ${allowed[metric]} to ${current[metric]}`);
      else if (current[metric] < allowed[metric]) stale.push(key);
    }
  }
  for (const [key, allowed] of Object.entries(baseline)) {
    const current = offenders[key];
    if (!current || Object.keys(allowed).some((metric) => current[metric] === undefined)) stale.push(key);
  }
  return { failures, stale: [...new Set(stale)] };
}

/** The baseline after --update: only entries already listed, each lowered to its current size. */
export function shrinkBaseline(offenders, baseline) {
  const next = {};
  for (const [key, allowed] of Object.entries(baseline)) {
    const current = offenders[key];
    if (!current) continue;
    const entry = {};
    for (const metric of ["ownLines", "hookCalls"]) {
      if (allowed[metric] !== undefined && current[metric] !== undefined) entry[metric] = Math.min(allowed[metric], current[metric]);
    }
    if (Object.keys(entry).length > 0) next[key] = entry;
  }
  return next;
}

/** One run: with `update`, the baseline is shrunk first and the run checks against the shrunk one. */
export function runCheck(offenders, baseline, { update }) {
  const checked = update ? shrinkBaseline(offenders, baseline) : baseline;
  const { failures, stale } = compareWithBaseline(offenders, checked);
  const count = (entries) => Object.keys(entries).length;
  const errors = [
    ...failures.map((failure) => `over limit: ${failure}`),
    ...stale.map((key) => `smaller than its baseline, run with --update: ${key}`)
  ];
  if (failures.length > 0) errors.push(`${failures.length} function(s) break the size rule in AGENTS.md: split them by responsibility.`);
  const info = update ? [`Baseline now lists ${count(checked)} functions (was ${count(baseline)}).`] : [];
  if (errors.length === 0) info.push(`Function sizes OK (${count(checked)} baselined functions still to split).`);
  return { baseline: checked, info, errors };
}

function main() {
  const baseline = fs.existsSync(BASELINE_PATH) ? JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8")) : {};
  const update = process.argv.includes("--update");
  const result = runCheck(collectOffenders(), baseline, { update });
  if (update) fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(result.baseline, null, 2)}\n`);
  for (const line of result.info) console.log(line);
  for (const line of result.errors) console.error(line);
  if (result.errors.length > 0) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
