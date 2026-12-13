export const BULK_CAP = 200;

export function parseNames(
  raw: string,
  cap = BULK_CAP,
): { names: string[]; truncated: boolean } {
  const names: string[] = [];
  const seen = new Set<string>();
  let truncated = false;

  for (const part of raw.split(/[\s,]+/)) {
    const name = part.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (names.length >= cap) {
      truncated = true;
      break;
    }
    names.push(name);
  }

  return { names, truncated };
}

/** Merge a chip example into the textarea without applying BULK_CAP. */
export function appendBulkName(current: string, example: string): string {
  const extra = example.trim();
  if (!extra) return current;
  const { names } = parseNames(current, Number.POSITIVE_INFINITY);
  if (names.some((name) => name.toLowerCase() === extra.toLowerCase())) {
    return names.join("\n");
  }
  return [...names, extra].join("\n");
}

export function shouldStartChipLookup(inFlight: boolean): boolean {
  return !inFlight;
}
