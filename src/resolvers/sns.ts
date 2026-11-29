import type { IResolver, ResolverForwardResult, ResolverReverseResult } from "../types";
import { nonempty, isSolanaAddress } from "../utils/address";

const SNS_API = "https://sdk-proxy-v2.sns.id";

interface SnsPrimary {
  reverse?: string;
}

interface SnsEnvelope {
  s?: string;
  result?: string | SnsPrimary | null;
}

export interface SnsSdkModules {
  Connection: new (endpoint: string) => unknown;
  PublicKey: new (value: string) => unknown;
  resolve: (
    connection: unknown,
    domain: string
  ) => Promise<{ toBase58(): string }>;
  getPrimaryDomain: (
    connection: unknown,
    owner: unknown
  ) => Promise<{ reverse?: string }>;
}

/** Optional peers: `@bonfida/spl-name-service` + `@solana/web3.js`. */
export async function importSnsSdk(): Promise<SnsSdkModules> {
  const [web3, sns] = await Promise.all([
    import("@solana/web3.js"),
    import("@bonfida/spl-name-service"),
  ]);
  return {
    Connection: web3.Connection,
    PublicKey: web3.PublicKey,
    resolve: sns.resolve,
    getPrimaryDomain: sns.getPrimaryDomain,
  };
}

function snsPrimaryLabel(result: SnsEnvelope["result"]): string | null {
  if (typeof result === "string") return nonempty(result);
  if (result && typeof result === "object") return nonempty(result.reverse);
  return null;
}

/** v2 `/resolve` rejects `.sol` after SRS cutoff; `.sns` is the SNS-backed path. */
function snsResolveDomain(name: string): string {
  return name.replace(/\.sol$/i, ".sns");
}

function formatPrimaryName(rawName: string | null): string | null {
  if (!rawName) return null;
  return rawName.endsWith(".sol") ? rawName : `${rawName}.sol`;
}

export class SNSResolver implements IResolver {
  name = "sns" as const;
  supportedTLDs = ["sol", "sns"] as const;

  private rpcUrl?: string;
  private loadSdk: () => Promise<SnsSdkModules>;

  constructor(
    rpcUrl?: string,
    loadSdk: () => Promise<SnsSdkModules> = importSnsSdk
  ) {
    this.rpcUrl = rpcUrl;
    this.loadSdk = loadSdk;
  }

  private endpoint(path: string): string {
    const url = new URL(path, `${SNS_API}/`);
    if (this.rpcUrl) url.searchParams.set("rpc", this.rpcUrl);
    return url.toString();
  }

  private async sdkModules(): Promise<SnsSdkModules | null> {
    if (!this.rpcUrl) return null;
    try {
      return await this.loadSdk();
    } catch {
      return null;
    }
  }

  async resolve(name: string): Promise<ResolverForwardResult> {
    const miss: ResolverForwardResult = {
      name,
      address: null,
      resolver: "sns",
      ttl: 0,
    };
    try {
      const res = await fetch(
        this.endpoint(`resolve/${encodeURIComponent(snsResolveDomain(name))}`)
      );
      if (!res.ok) throw new Error("SNS resolve failed");

      const data = (await res.json()) as SnsEnvelope;
      if (data.s !== "ok") throw new Error("SNS resolve error");

      const address =
        typeof data.result === "string" && isSolanaAddress(data.result)
          ? data.result.trim()
          : null;
      return {
        name,
        address,
        resolver: "sns",
        ttl: address ? 5 * 60 * 1000 : 0,
      };
    } catch {
      return (await this.resolveViaSdk(name)) ?? miss;
    }
  }

  async reverseResolve(address: string): Promise<ResolverReverseResult> {
    const empty: ResolverReverseResult = {
      address,
      name: null,
      resolver: "sns",
    };
    try {
      const res = await fetch(
        this.endpoint(`primary-domain/${encodeURIComponent(address)}`)
      );
      if (!res.ok) throw new Error("SNS reverse lookup failed");

      const data = (await res.json()) as SnsEnvelope;
      if (data.s !== "ok") throw new Error("SNS reverse error");

      return {
        address,
        name: formatPrimaryName(snsPrimaryLabel(data.result)),
        resolver: "sns",
      };
    } catch {
      return (await this.reverseViaSdk(address)) ?? empty;
    }
  }

  private async resolveViaSdk(
    name: string
  ): Promise<ResolverForwardResult | null> {
    const sdk = await this.sdkModules();
    if (!sdk || !this.rpcUrl) return null;
    try {
      const connection = new sdk.Connection(this.rpcUrl);
      const owner = await sdk.resolve(connection, snsResolveDomain(name));
      const address = owner.toBase58();
      if (!isSolanaAddress(address)) {
        return { name, address: null, resolver: "sns", ttl: 0 };
      }
      return {
        name,
        address,
        resolver: "sns",
        ttl: 5 * 60 * 1000,
      };
    } catch {
      return { name, address: null, resolver: "sns", ttl: 0 };
    }
  }

  private async reverseViaSdk(
    address: string
  ): Promise<ResolverReverseResult | null> {
    const sdk = await this.sdkModules();
    if (!sdk || !this.rpcUrl) return null;
    try {
      const connection = new sdk.Connection(this.rpcUrl);
      const owner = new sdk.PublicKey(address);
      const primary = await sdk.getPrimaryDomain(connection, owner);
      return {
        address,
        name: formatPrimaryName(nonempty(primary.reverse)),
        resolver: "sns",
      };
    } catch {
      return { address, name: null, resolver: "sns" };
    }
  }
}
