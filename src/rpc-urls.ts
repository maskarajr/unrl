import type { ResolverConfig, RpcUrls } from "./types";

/** `rpcUrls.*` wins over deprecated `rpcUrl` / `solanaRpcUrl` aliases. */
export function resolveChainRpcUrls(config: ResolverConfig): RpcUrls {
  return {
    ethereum: config.rpcUrls?.ethereum ?? config.rpcUrl,
    base: config.rpcUrls?.base,
    polygon: config.rpcUrls?.polygon,
    solana: config.rpcUrls?.solana ?? config.solanaRpcUrl,
  };
}
