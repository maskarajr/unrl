import type {
  ResolverReverseResult,
  ResolverName,
  ReverseResolvedHit,
} from "../types";

const JOIN = ", ";

export function listReverseHits(
  hits: ResolverReverseResult[],
  label: (name: string) => ResolverName | null
): ReverseResolvedHit[] {
  const out: ReverseResolvedHit[] = [];
  const seen = new Set<string>();

  for (const hit of hits) {
    const name = hit.name?.trim();
    if (!name) continue;
    const resolver = isResolverName(hit.resolver)
      ? hit.resolver
      : label(name);
    if (!isResolverName(resolver)) continue;
    const key = `${name.toLowerCase()}\0${resolver}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, resolver });
  }

  return out;
}

function isResolverName(value: string | null): value is ResolverName {
  return (
    value === "ens" ||
    value === "sns" ||
    value === "basenames" ||
    value === "unstoppable"
  );
}

export function joinReverseHits(
  address: string,
  hits: ResolverReverseResult[],
  label: (name: string) => ResolverName | null
): ResolverReverseResult {
  const names: string[] = [];
  const resolvers: string[] = [];
  const seen = new Set<string>();

  for (const hit of hits) {
    const name = hit.name?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    resolvers.push(label(name) ?? hit.resolver ?? "unknown");
  }

  if (names.length === 0) {
    return { address, name: null, resolver: null };
  }

  return {
    address,
    name: names.join(JOIN),
    resolver: resolvers.join(JOIN),
  };
}
