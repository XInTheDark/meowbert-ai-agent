import assert from "node:assert/strict";
import test from "node:test";
import {
  compareWithBaseline,
  MAX_HOOK_CALLS,
  MAX_OWN_LINES,
  measureSource,
  runCheck,
  shrinkBaseline,
  violations
} from "./check-function-size.mjs";

const statements = (count) => Array.from({ length: count }, (_, index) => `  const value${index} = ${index};`).join("\n");

function measured(source, fileName = "example.tsx") {
  return Object.fromEntries(measureSource(fileName, source).map((entry) => [entry.name, entry]));
}

test("counts a function's own statements but not its nested callbacks, JSX, blanks or comments", () => {
  const source = [
    "export function registerRoutes(app) {",
    "  // registers two routes",
    "",
    "  app.post(\"/a\", () => {",
    statements(130),
    "  });",
    "  return (",
    "    <div>",
    `      ${"<span />\n      ".repeat(40)}`,
    "    </div>",
    "  );",
    "}"
  ].join("\n");
  const result = measured(source);
  assert.ok(result.registerRoutes.ownLines < 10, `container counted ${result.registerRoutes.ownLines} own lines`);
  assert.equal(result["registerRoutes > app.post(\"/a\")"].ownLines, 132);
  assert.deepEqual(violations(result.registerRoutes), {});
  assert.ok(violations(result["registerRoutes > app.post(\"/a\")"]).ownLines);
});

test("a declarative marker lifts the line limit but not the hook limit", () => {
  const hooks = Array.from({ length: MAX_HOOK_CALLS + 1 }, (_, index) => `  const [s${index}] = useState(${index});`).join("\n");
  const source = [
    "// function-size: declarative one case per tool",
    `export const table = () => {\n${statements(MAX_OWN_LINES + 5)}\n};`,
    `export function useBig() {\n${hooks}\n  const nested = () => useMemo(() => 1, []);\n}`
  ].join("\n");
  const result = measured(source);
  assert.deepEqual(violations(result.table), {});
  assert.equal(result.useBig.hookCalls, MAX_HOOK_CALLS + 1);
  assert.deepEqual(Object.keys(violations(result.useBig)), ["hookCalls"]);
});

test("the baseline lets listed functions shrink but never grow or gain new entries", () => {
  const baseline = { "a.ts > big": { ownLines: 200 }, "a.ts > fixed": { ownLines: 150 } };
  const offenders = {
    "a.ts > big": { ownLines: 210, line: 1 },
    "a.ts > fresh": { hookCalls: 30, line: 9 }
  };
  const { failures, stale } = compareWithBaseline(offenders, baseline);
  assert.equal(failures.length, 2);
  assert.match(failures.join("\n"), /big .*grew from 200 to 210/);
  assert.match(failures.join("\n"), /fresh .*hookCalls 30 is over the limit/);
  assert.deepEqual(stale, ["a.ts > fixed"]);

  const shrunk = shrinkBaseline({ "a.ts > big": { ownLines: 180 }, "a.ts > fresh": { hookCalls: 30 } }, baseline);
  assert.deepEqual(shrunk, { "a.ts > big": { ownLines: 180 } });
});

test("an update run reports the shrunk baseline, not the one it started from", () => {
  const baseline = { "a.ts > big": { ownLines: 200 }, "a.ts > fixed": { ownLines: 150 } };
  const result = runCheck({ "a.ts > big": { ownLines: 180, line: 1 } }, baseline, { update: true });
  assert.deepEqual(result.baseline, { "a.ts > big": { ownLines: 180 } });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.info, [
    "Baseline now lists 1 functions (was 2).",
    "Function sizes OK (1 baselined functions still to split)."
  ]);
});
