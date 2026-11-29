import { describe, expect, it } from "vitest";
import { UNRL } from "./unrl";
import { UD_TLDS } from "./utils/ud-tlds";

const unrl = new UNRL({ noCache: true });

const VITALIK = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";

function isEvmAddress(value: string | null): value is string {
  return Boolean(value && /^0x[0-9a-fA-F]{40}$/.test(value));
}

describe("live forward resolve", () => {
  it("resolves vitalik.eth via ENS to the known address", async () => {
    const result = await unrl.resolve("vitalik.eth");
    expect(result.resolver).toBe("ens");
    expect(result.address?.toLowerCase()).toBe(VITALIK.toLowerCase());
  });

  it("resolves a .sol name via SNS to a non-EVM address", async () => {
    const result = await unrl.resolve("toly.sol");
    expect(result.resolver).toBe("sns");
    expect(result.address).toBeTruthy();
    expect(isEvmAddress(result.address)).toBe(false);
  });

  it("resolves bonfida.sol via SNS to the known owner", async () => {
    const result = await unrl.resolve("bonfida.sol");
    expect(result.resolver).toBe("sns");
    expect(result.address).toBe(
      "Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v"
    );
  });

  it("returns null for a nonexistent .sol name", async () => {
    const result = await unrl.resolve("thisnamedoesnotexist12345.sol");
    expect(result.resolver).toBe("sns");
    expect(result.address).toBeNull();
  });

  it("resolves a .base name via Base Names to an EVM address", async () => {
    const result = await unrl.resolve("jesse.base");
    expect(result.resolver).toBe("basenames");
    expect(isEvmAddress(result.address)).toBe(true);
  });

  it("resolves brad.crypto via Unstoppable to the known ETH address", async () => {
    const result = await unrl.resolve("brad.crypto");
    expect(result.resolver).toBe("unstoppable");
    expect(result.address?.toLowerCase()).toBe(
      "0x8aad44321a86b170879d7a244c1e8d360c99dda8"
    );
  });

  it("resolves sandy.zil via Unstoppable on-chain", async () => {
    const result = await unrl.resolve("sandy.zil");
    expect(result.resolver).toBe("unstoppable");
    expect(result.address?.toLowerCase()).toBe(
      "0x94ef5300cbc0aa600a821ccbc561b057e456ab23"
    );
  });

  it("resolves bonfida.sns to the same address as bonfida.sol", async () => {
    const sns = await unrl.resolve("bonfida.sns");
    const sol = await unrl.resolve("bonfida.sol");
    expect(sns.resolver).toBe("sns");
    expect(sol.resolver).toBe("sns");
    expect(sns.address).toBe("Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v");
    expect(sns.address).toBe(sol.address);
  });
});

describe("live Unstoppable TLD catalog", () => {
  it("every UD_TLDS entry is still UNS/POL", async () => {
    const res = await fetch(
      "https://api.unstoppabledomains.com/resolve/supported_tlds"
    );
    expect(res.ok).toBe(true);
    const data = (await res.json()) as {
      meta: Record<
        string,
        { namingService?: string; registrationBlockchain?: string }
      >;
    };
    for (const tld of UD_TLDS) {
      expect(data.meta[tld]).toEqual({
        namingService: "UNS",
        registrationBlockchain: "POL",
      });
    }
  });
});

describe("live reverse resolve", () => {
  it("reverse-resolves vitalik's address to vitalik.eth", async () => {
    const result = await unrl.reverseResolve(VITALIK);
    expect(result.name?.split(", ").includes("vitalik.eth")).toBe(true);
    expect(result.resolver?.split(", ").includes("ens")).toBe(true);
  });

  it("reverse-resolves a Solana wallet to its SNS primary domain", async () => {
    const result = await unrl.reverseResolve(
      "Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v"
    );
    expect(result.resolver).toBe("sns");
    expect(result.name?.endsWith(".sol")).toBe(true);
  });
});

describe("live batch", () => {
  it("resolveMany keeps TLD routing for mixed names", async () => {
    const results = await unrl.resolveMany(["vitalik.eth", "toly.sol"]);
    expect(results.map((r) => r.resolver)).toEqual(["ens", "sns"]);
    expect(results.every((r) => r.address)).toBe(true);
  });
});
