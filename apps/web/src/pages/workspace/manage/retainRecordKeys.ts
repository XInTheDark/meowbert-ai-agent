/** Keeps only the entries of `current` whose ids are still listed in `items`. */
export function retainRecordKeys<T>(items: Array<{ id: string }>, current: Record<string, T>): Record<string, T> {
  return Object.fromEntries(items
    .filter((item) => current[item.id] !== undefined)
    .map((item) => [item.id, current[item.id]]));
}
