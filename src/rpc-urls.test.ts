import { describe, expect, it } from "vitest";
import { resolveChainRpcUrls } from "./rpc-urls";

describe("resolveChainRpcUrls", () => {
  it("prefers rpcUrls.ethereum over rpcUrl", () => {
    expect(
      resolveChainRpcUrls({
        rpcUrl: "https://alias.eth",
        rpcUrls: { ethereum: "https://eth.example" },
      }).ethereum
    ).toBe("https://eth.example");
  });

  it("falls back to rpcUrl when rpcUrls.ethereum is unset", () => {
    expect(resolveChainRpcUrls({ rpcUrl: "https://alias.eth" }).ethereum).toBe(
      "https://alias.eth"
    );
  });

  it("prefers rpcUrls.solana over solanaRpcUrl", () => {
    expect(
      resolveChainRpcUrls({
        solanaRpcUrl: "https://alias.sol",
        rpcUrls: { solana: "https://sol.example" },
      }).solana
    ).toBe("https://sol.example");
  });

  it("falls back to solanaRpcUrl when rpcUrls.solana is unset", () => {
    expect(
      resolveChainRpcUrls({ solanaRpcUrl: "https://alias.sol" }).solana
    ).toBe("https://alias.sol");
  });

  it("passes through base and polygon with no aliases", () => {
    expect(
      resolveChainRpcUrls({
        rpcUrls: {
          base: "https://base.example",
          polygon: "https://polygon.example",
        },
      })
    ).toEqual({
      ethereum: undefined,
      base: "https://base.example",
      polygon: "https://polygon.example",
      solana: undefined,
    });
  });

  it("returns undefined URLs for empty config", () => {
    expect(resolveChainRpcUrls({})).toEqual({
      ethereum: undefined,
      base: undefined,
      polygon: undefined,
      solana: undefined,
    });
  });
});
