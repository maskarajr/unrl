import { afterEach, describe, expect, it, vi } from "vitest";
import { SNSResolver, type SnsSdkModules } from "./sns";

const BONFIDA_OWNER = "Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("SNSResolver.resolve", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("hits v2 /resolve with .sns and parses an owner pubkey", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ s: "ok", result: BONFIDA_OWNER })
    );
    vi.stubGlobal("fetch", fetchMock);

    const sns = new SNSResolver();
    await expect(sns.resolve("bonfida.sol")).resolves.toEqual({
      name: "bonfida.sol",
      address: BONFIDA_OWNER,
      resolver: "sns",
      ttl: 5 * 60 * 1000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://sdk-proxy-v2.sns.id/resolve/bonfida.sns"
    );
  });

  it("returns a miss when result is null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ s: "ok", result: null }))
    );

    const sns = new SNSResolver();
    await expect(sns.resolve("ghost.sol")).resolves.toEqual({
      name: "ghost.sol",
      address: null,
      resolver: "sns",
      ttl: 0,
    });
  });

  it("returns a miss on Domain not found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ s: "error", result: "Domain not found" }, 404)
      )
    );

    const sns = new SNSResolver();
    await expect(sns.resolve("nope.sol")).resolves.toEqual({
      name: "nope.sol",
      address: null,
      resolver: "sns",
      ttl: 0,
    });
  });

  it("returns a miss on Unsupported TLD error envelope", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ s: "error", result: "Unsupported TLD" }, 400)
    );
    vi.stubGlobal("fetch", fetchMock);

    const sns = new SNSResolver();
    await expect(sns.resolve("bonfida.sol")).resolves.toEqual({
      name: "bonfida.sol",
      address: null,
      resolver: "sns",
      ttl: 0,
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://sdk-proxy-v2.sns.id/resolve/bonfida.sns"
    );
  });

  it("appends rpc when configured", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ s: "ok", result: BONFIDA_OWNER })
    );
    vi.stubGlobal("fetch", fetchMock);

    const rpc = "https://api.mainnet-beta.solana.com";
    const sns = new SNSResolver(rpc);
    await sns.resolve("toly.sol");

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe(
      "https://sdk-proxy-v2.sns.id/resolve/toly.sns"
    );
    expect(url.searchParams.get("rpc")).toBe(rpc);
  });

  it("does not load the SNS SDK when the proxy fails and no solana URL is set", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ s: "error", result: "down" }, 500))
    );
    const loadSdk = vi.fn<typeof import("./sns").importSnsSdk>();
    const sns = new SNSResolver(undefined, loadSdk);
    await expect(sns.resolve("toly.sol")).resolves.toEqual({
      name: "toly.sol",
      address: null,
      resolver: "sns",
      ttl: 0,
    });
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("falls back to the SNS SDK only when the proxy fails and a solana URL is set", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ s: "error", result: "down" }, 500))
    );
    const rpc = "https://sol.example";
    const resolve = vi.fn(async () => ({ toBase58: () => BONFIDA_OWNER }));
    const Connection = vi.fn(function Connection(this: unknown, endpoint: string) {
      return { endpoint };
    });
    const loadSdk = vi.fn(async (): Promise<SnsSdkModules> => ({
      Connection: Connection as unknown as SnsSdkModules["Connection"],
      PublicKey: vi.fn() as unknown as SnsSdkModules["PublicKey"],
      resolve,
      getPrimaryDomain: vi.fn(),
    }));
    const sns = new SNSResolver(rpc, loadSdk);
    await expect(sns.resolve("toly.sol")).resolves.toEqual({
      name: "toly.sol",
      address: BONFIDA_OWNER,
      resolver: "sns",
      ttl: 5 * 60 * 1000,
    });
    expect(loadSdk).toHaveBeenCalledTimes(1);
    expect(Connection).toHaveBeenCalledWith(rpc);
    expect(resolve).toHaveBeenCalledWith({ endpoint: rpc }, "toly.sns");
  });

  it("returns a miss when SDK import fails after a proxy error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network");
      })
    );
    const loadSdk = vi.fn(async () => {
      throw new Error("Cannot find module");
    });
    const sns = new SNSResolver("https://sol.example", loadSdk);
    await expect(sns.resolve("toly.sol")).resolves.toEqual({
      name: "toly.sol",
      address: null,
      resolver: "sns",
      ttl: 0,
    });
  });

  it("does not load the SNS SDK when the proxy succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ s: "ok", result: BONFIDA_OWNER }))
    );
    const loadSdk = vi.fn<typeof import("./sns").importSnsSdk>();
    const sns = new SNSResolver("https://sol.example", loadSdk);
    await sns.resolve("toly.sol");
    expect(loadSdk).not.toHaveBeenCalled();
  });
});

describe("SNSResolver.reverseResolve SDK fallback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("falls back to getPrimaryDomain when the proxy fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ s: "error", result: "down" }, 500))
    );
    const rpc = "https://sol.example";
    const PublicKey = vi.fn(function PublicKey(this: unknown, value: string) {
      return { value };
    });
    const Connection = vi.fn(function Connection(this: unknown, endpoint: string) {
      return { endpoint };
    });
    const getPrimaryDomain = vi.fn(async () => ({ reverse: "couponvault" }));
    const loadSdk = vi.fn(async (): Promise<SnsSdkModules> => ({
      Connection: Connection as unknown as SnsSdkModules["Connection"],
      PublicKey: PublicKey as unknown as SnsSdkModules["PublicKey"],
      resolve: vi.fn(),
      getPrimaryDomain,
    }));
    const sns = new SNSResolver(rpc, loadSdk);
    await expect(sns.reverseResolve(BONFIDA_OWNER)).resolves.toEqual({
      address: BONFIDA_OWNER,
      name: "couponvault.sol",
      resolver: "sns",
    });
    expect(PublicKey).toHaveBeenCalledWith(BONFIDA_OWNER);
    expect(getPrimaryDomain).toHaveBeenCalledWith(
      { endpoint: rpc },
      { value: BONFIDA_OWNER }
    );
  });
});
