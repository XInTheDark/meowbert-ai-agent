import { createHash } from "node:crypto";

// One digest per input item, kept per request body. A turn compares the prefix at several lengths
// (the parked session's, the active session's, the new one), and each comparison would otherwise
// serialize the whole conversation again.
const itemDigestsByInput = new WeakMap<object, Buffer[]>();

function digestItems(input: unknown[]): Buffer[] {
  const cached = itemDigestsByInput.get(input);
  if (cached && cached.length === input.length) return cached;
  const digests = input.map((item) => createHash("sha256").update(JSON.stringify(item) ?? "").digest());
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
