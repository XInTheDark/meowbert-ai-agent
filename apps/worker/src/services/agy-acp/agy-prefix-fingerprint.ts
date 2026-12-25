import { createHash } from "node:crypto";

// One digest per input item, kept per request body. A turn compares the prefix at several lengths
// (the parked session's, the active session's, the new one), and each comparison would otherwise
// serialize the whole conversation again.
const itemDigestsByInput = new WeakMap<object, Buffer[]>();

// Canonical JSON serialization so in-memory JS objects match the same items reloaded from
// PostgreSQL jsonb (which reorders object keys by length then lexicographically).
function canonicalJson(value: unknown): string | undefined {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value !== "object") return undefined;

  const maybeToJson = (value as { toJSON?: unknown }).toJSON;
  if (typeof maybeToJson === "function") {
    return canonicalJson(maybeToJson.call(value));
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry) ?? "null").join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    const serialized = canonicalJson(record[key]);
    if (serialized !== undefined) {
      parts.push(`${JSON.stringify(key)}:${serialized}`);
    }
  }
  return `{${parts.join(",")}}`;
}

function digestItems(input: unknown[]): Buffer[] {
  const cached = itemDigestsByInput.get(input);
  if (cached && cached.length === input.length) return cached;
  const digests = input.map((item) => createHash("sha256").update(canonicalJson(item) ?? "").digest());
  itemDigestsByInput.set(input, digests);
  return digests;
}

/** Identifies the system instructions plus the first `itemCount` input items of a request. */
export function computeAgyPrefixFingerprint(body: Record<string, unknown>, itemCount: number): string {
  const digests = Array.isArray(body.input) ? digestItems(body.input) : [];
  const hash = createHash("sha256");
  hash.update(typeof body.instructions === "string" ? body.instructions : "");
  hash.update("\0");
  for (const digest of digests.slice(0, Math.max(0, itemCount))) hash.update(digest);
  return hash.digest("hex");
}
