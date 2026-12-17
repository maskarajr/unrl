import { UD_TLDS } from "../utils/ud-tlds";

export type SupportedTLD =
  | "eth"
  | "sol"
  | "sns"
  | "base"
  | (typeof UD_TLDS)[number];

export type ResolverName = "ens" | "sns" | "basenames" | "unstoppable";

/** Literal names UNRL accepts (last label is a supported TLD). `foo.base.eth` matches `.eth`. */
export type SupportedName = `${string}.${SupportedTLD}`;

/**
 * Compile-time TLD check for string literals. Opaque `string` (user input) still allowed.
 * Mistyped suffix becomes `Not a valid name: …` so `resolve("vitalik.eh")` fails typecheck.
 */
export type CheckName<T extends string> = string extends T
  ? T
  : T extends SupportedName
    ? T
    : `Not a valid name: ${T}`;

export interface ResolvedName {
  address: string | null;
  resolver: ResolverName | null;
}

export interface ReverseResolvedName {
  name: string | null;
  resolver: string | null;
}

/** One name from `reverseResolveAll`. Resolver is always a known module. */
export interface ReverseResolvedHit {
  name: string;
  resolver: ResolverName;
}

/** Reserved for future reverse-all options. Currently unused. */
export type ReverseResolveAllOptions = Record<string, never>;

/** Resolver + cache payload. Not part of the public result. */
export interface ResolverForwardResult extends ResolvedName {
  name: string;
  ttl: number;
}

export interface ResolverReverseResult extends ReverseResolvedName {
  address: string;
}

export interface IResolver {
  name: ResolverName;
  supportedTLDs: readonly SupportedTLD[];
  resolve(name: string): Promise<ResolverForwardResult>;
  reverseResolve?(address: string): Promise<ResolverReverseResult>;
}

export interface RpcUrls {
  ethereum?: string;
  base?: string;
  polygon?: string;
  solana?: string;
}

export interface ResolverConfig {
  /** Per-chain JSON-RPC URLs. Unset fields use viem/SNS defaults. */
  rpcUrls?: RpcUrls;
  /**
   * @deprecated Use `rpcUrls.ethereum`. Alias when `rpcUrls.ethereum` is unset.
   */
  rpcUrl?: string;
  /**
   * @deprecated Use `rpcUrls.solana`. Alias when `rpcUrls.solana` is unset.
   */
  solanaRpcUrl?: string;
  /** Unstoppable Domains API key (optional — falls back to on-chain) */
  udApiKey?: string;
  /** Cache TTL in ms. Default: 5 minutes */
  cacheTtl?: number;
  /** Disable cache entirely */
  noCache?: boolean;
}
