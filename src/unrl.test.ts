import { afterEach, describe, expect, it, vi } from "vitest";
import { UNRL } from "./unrl";
import { ENSResolver } from "./resolvers/ens";
import { BaseNamesResolver } from "./resolvers/basenames";
import { UnstoppableResolver } from "./resolvers/unstoppable";
import { SNSResolver } from "./resolvers/sns";
import type { ResolverName, ResolverReverseResult } from "./types";

describe("UNRL.whichResolver", () => {
  const unrl = new UNRL({ noCache: true });

  it("routes by TLD", () => {
    expect(unrl.whichResolver("vitalik.eth")).toBe("ens");
    expect(unrl.whichResolver("toly.sol")).toBe("sns");
    expect(unrl.whichResolver("foo.sns")).toBe("sns");
    expect(unrl.whichResolver("foo.sol")).toBe("sns");
    expect(unrl.whichResolver("jesse.base")).toBe("basenames");
    expect(unrl.whichResolver("jesse.base.eth")).toBe("basenames");
    expect(unrl.whichResolver("brad.crypto")).toBe("unstoppable");
    expect(unrl.whichResolver("alice.wallet")).toBe("unstoppable");
    expect(unrl.whichResolver("foo.zil")).toBe("unstoppable");
    expect(unrl.whichResolver("foo.bitcoin")).toBe("unstoppable");
    expect(unrl.whichResolver("foo.anime")).toBe("unstoppable");
    expect(unrl.whichResolver("foo.go")).toBe("unstoppable");
  });

  it("normalizes case and whitespace", () => {
    expect(unrl.whichResolver("  Toly.SOL  ")).toBe("sns");
  });

  it("returns null for unsupported TLD", () => {
    expect(unrl.whichResolver("foo.com" as string)).toBeNull();
    expect(unrl.whichResolver("foo.ai" as string)).toBeNull();
    expect(unrl.whichResolver("vitalik.xyz" as string)).toBeNull();
    expect(unrl.whichResolver("no-tld" as string)).toBeNull();
    expect(unrl.whichResolver("eth" as string)).toBeNull();
    expect(unrl.whichResolver("base" as string)).toBeNull();
  });
});

describe("UNRL.resolve unsupported names", () => {
  const unrl = new UNRL({ noCache: true });

  it("does not call a chain resolver", async () => {
    const result = await unrl.resolve("unknown.xyz" as string);
    expect(result).toEqual({
      address: null,
      resolver: null,
    });
  });

  it("normalizes name on miss", async () => {
    const result = await unrl.resolve("  Foo.COM  " as string);
    expect(result).toEqual({ address: null, resolver: null });
  });

  it("does not treat a bare TLD as a name", async () => {
    const result = await unrl.resolve("eth" as string);
    expect(result).toEqual({ address: null, resolver: null });
  });
});

describe("UNRL.reverseResolve misses", () => {
  const unrl = new UNRL({ noCache: true });

  it("does not label a miss as ens", async () => {
    const result = await unrl.reverseResolve("not-a-wallet");
    expect(result).toEqual({ name: null, resolver: null });
  });
});

const BONFIDA_OWNER = "Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v";
const NO_PRIMARY = "11111111111111111111111111111111";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("UNRL.reverseResolve Solana", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns the SNS primary domain", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        s: "ok",
        result: {
          domain: "AgJujvNQgYESUwBPitq2VUrfTaT2bvueHbgvsxqZ2sHg",
          reverse: "couponvault",
          stale: false,
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolve(BONFIDA_OWNER)).resolves.toEqual({
      name: "couponvault.sol",
      resolver: "sns",
    });

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain(`primary-domain/${BONFIDA_OWNER}`);
    expect(url).not.toContain("reverse-lookup");
  });

  it("returns nulls when the wallet has no primary domain", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ s: "ok", result: null }))
    );

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolve(NO_PRIMARY)).resolves.toEqual({
      name: null,
      resolver: null,
    });
  });

  it("passes a mixed-case Solana address to SNS unmodified", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes(`primary-domain/${BONFIDA_OWNER}`)) {
        return jsonResponse({ s: "ok", result: { reverse: "couponvault" } });
      }
      return jsonResponse({ s: "error", result: "wrong address" }, 400);
    });
    vi.stubGlobal("fetch", fetchMock);

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolve(BONFIDA_OWNER)).resolves.toEqual({
      name: "couponvault.sol",
      resolver: "sns",
    });

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain(BONFIDA_OWNER);
    expect(url).not.toContain(BONFIDA_OWNER.toLowerCase());
  });

  it("returns nulls for invalid input", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolve("not-a-wallet")).resolves.toEqual({
      name: null,
      resolver: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const EVM = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";

function reverseHit(
  name: string | null,
  resolver: ResolverName
): ResolverReverseResult {
  return { address: EVM, name, resolver };
}

function stubEvmReverse(map: Partial<Record<ResolverName, ResolverReverseResult>>) {
  vi.spyOn(ENSResolver.prototype, "reverseResolve").mockImplementation(
    async () => map.ens ?? reverseHit(null, "ens")
  );
  vi.spyOn(BaseNamesResolver.prototype, "reverseResolve").mockImplementation(
    async () => map.basenames ?? reverseHit(null, "basenames")
  );
  vi.spyOn(UnstoppableResolver.prototype, "reverseResolve").mockImplementation(
    async () => map.unstoppable ?? reverseHit(null, "unstoppable")
  );
}

describe("UNRL.reverseResolveAll", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns every per-resolver hit in reverseResolve order", async () => {
    stubEvmReverse({
      ens: reverseHit("vitalik.eth", "ens"),
      basenames: reverseHit("jesse.base.eth", "basenames"),
      unstoppable: reverseHit("brad.crypto", "unstoppable"),
    });

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolveAll(EVM)).resolves.toEqual([
      { name: "vitalik.eth", resolver: "ens" },
      { name: "jesse.base.eth", resolver: "basenames" },
      { name: "brad.crypto", resolver: "unstoppable" },
    ]);
  });

  it("returns a single hit", async () => {
    stubEvmReverse({
      ens: reverseHit("vitalik.eth", "ens"),
    });

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolveAll(EVM)).resolves.toEqual([
      { name: "vitalik.eth", resolver: "ens" },
    ]);
  });

  it("returns an empty array when no resolver hits", async () => {
    stubEvmReverse({});

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolveAll(EVM)).resolves.toEqual([]);
    await expect(unrl.reverseResolveAll("not-a-wallet")).resolves.toEqual([]);
  });

  it("rejects when a resolver throws, matching reverseResolve", async () => {
    stubEvmReverse({
      ens: reverseHit("vitalik.eth", "ens"),
    });
    vi.spyOn(BaseNamesResolver.prototype, "reverseResolve").mockRejectedValue(
      new Error("base down")
    );

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolve(EVM)).rejects.toThrow("base down");
    await expect(unrl.reverseResolveAll(EVM)).rejects.toThrow("base down");
  });

  it("dedupes identical name and resolver pairs", async () => {
    vi.spyOn(ENSResolver.prototype, "reverseResolve").mockResolvedValue(
      reverseHit("foo.eth", "ens")
    );
    vi.spyOn(BaseNamesResolver.prototype, "reverseResolve").mockResolvedValue(
      reverseHit("foo.eth", "ens")
    );
    vi.spyOn(UnstoppableResolver.prototype, "reverseResolve").mockResolvedValue(
      reverseHit(null, "unstoppable")
    );

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolveAll(EVM)).resolves.toEqual([
      { name: "foo.eth", resolver: "ens" },
    ]);
  });

  it("reverseResolve still matches reverseResolveAll[0] on a single hit", async () => {
    stubEvmReverse({
      ens: reverseHit("vitalik.eth", "ens"),
    });

    const unrl = new UNRL({ noCache: true });
    const all = await unrl.reverseResolveAll(EVM);
    const one = await unrl.reverseResolve(EVM);
    expect(one).toEqual({
      name: all[0]?.name ?? null,
      resolver: all[0]?.resolver ?? null,
    });
  });

  it("reverseResolve joined first name still equals reverseResolveAll[0].name", async () => {
    stubEvmReverse({
      ens: reverseHit("vitalik.eth", "ens"),
      basenames: reverseHit("jesse.base.eth", "basenames"),
      unstoppable: reverseHit("brad.crypto", "unstoppable"),
    });

    const unrl = new UNRL({ noCache: true });
    const all = await unrl.reverseResolveAll(EVM);
    const one = await unrl.reverseResolve(EVM);
    expect(one.name?.split(", ")[0]).toBe(all[0]?.name);
    expect(one.resolver?.split(", ")[0]).toBe(all[0]?.resolver);
  });

  it("passes trimmed lowercase EVM addresses to each resolver", async () => {
    const ens = vi
      .spyOn(ENSResolver.prototype, "reverseResolve")
      .mockResolvedValue(reverseHit("vitalik.eth", "ens"));
    const base = vi
      .spyOn(BaseNamesResolver.prototype, "reverseResolve")
      .mockResolvedValue(reverseHit(null, "basenames"));
    const ud = vi
      .spyOn(UnstoppableResolver.prototype, "reverseResolve")
      .mockResolvedValue(reverseHit(null, "unstoppable"));

    const unrl = new UNRL({ noCache: true });
    await unrl.reverseResolveAll(`  ${EVM}  `);

    const expected = EVM.toLowerCase();
    expect(ens).toHaveBeenCalledWith(expected);
    expect(base).toHaveBeenCalledWith(expected);
    expect(ud).toHaveBeenCalledWith(expected);
  });

  it("returns the SNS primary for a Solana wallet", async () => {
    vi.spyOn(SNSResolver.prototype, "reverseResolve").mockResolvedValue({
      address: BONFIDA_OWNER,
      name: "couponvault.sol",
      resolver: "sns",
    });

    const unrl = new UNRL({ noCache: true });
    await expect(unrl.reverseResolveAll(BONFIDA_OWNER)).resolves.toEqual([
      { name: "couponvault.sol", resolver: "sns" },
    ]);
  });
});
