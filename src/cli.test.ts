import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
  EXIT_NOT_FOUND,
  EXIT_OK,
  EXIT_USAGE,
  formatBatch,
  formatForward,
  formatReverse,
  namesFromStdin,
  parseArgv,
  resolverConfig,
  runCli,
  type UnrlLike,
} from "./cli";
import type { ResolvedName, ReverseResolvedName } from "./types";

function captured() {
  let stdout = "";
  let stderr = "";
  return {
    stdout: {
      write(chunk: string) {
        stdout += chunk;
      },
    },
    stderr: {
      write(chunk: string) {
        stderr += chunk;
      },
    },
    get out() {
      return stdout;
    },
    get err() {
      return stderr;
    },
  };
}

function mockUnrl(opts: {
  resolve?: (name: string) => Promise<ResolvedName>;
  reverse?: (address: string) => Promise<ReverseResolvedName>;
  many?: (names: string[]) => Promise<ResolvedName[]>;
}): UnrlLike {
  return {
    resolve: opts.resolve ?? vi.fn(),
    reverseResolve: opts.reverse ?? vi.fn(),
    resolveMany: opts.many ?? vi.fn(),
  };
}

describe("parseArgv", () => {
  it("parses a forward name", () => {
    expect(parseArgv(["vitalik.eth"], true)).toEqual({
      ok: true,
      command: "forward",
      name: "vitalik.eth",
      json: false,
      rpcUrls: {},
    });
  });

  it("parses --json before or after the name", () => {
    expect(parseArgv(["--json", "vitalik.eth"], true)).toMatchObject({
      command: "forward",
      json: true,
    });
    expect(parseArgv(["vitalik.eth", "--json"], true)).toMatchObject({
      command: "forward",
      json: true,
    });
  });

  it("parses --reverse", () => {
    expect(parseArgv(["--reverse", "0xabc"], true)).toEqual({
      ok: true,
      command: "reverse",
      address: "0xabc",
      json: false,
      rpcUrls: {},
    });
  });

  it("parses --reverse --json", () => {
    expect(parseArgv(["--json", "--reverse", "0xabc"], true)).toMatchObject({
      command: "reverse",
      address: "0xabc",
      json: true,
    });
  });

  it("parses --rpc chain=url", () => {
    expect(
      parseArgv(
        ["--rpc", "ethereum=https://example.invalid", "vitalik.eth"],
        true
      )
    ).toMatchObject({
      command: "forward",
      rpcUrls: { ethereum: "https://example.invalid" },
    });
  });

  it("rejects unknown flags and extra names", () => {
    expect(parseArgv(["--nope"], true)).toMatchObject({ ok: false });
    expect(parseArgv(["a.eth", "b.eth"], true)).toMatchObject({ ok: false });
    expect(parseArgv(["--reverse"], true)).toMatchObject({ ok: false });
    expect(parseArgv(["--rpc"], true)).toMatchObject({ ok: false });
    expect(parseArgv(["--rpc", "foo=https://x"], true)).toMatchObject({
      ok: false,
    });
  });

  it("help and version win over other args", () => {
    expect(parseArgv(["--help", "vitalik.eth"], true)).toEqual({
      ok: true,
      command: "help",
    });
    expect(parseArgv(["-v"], true)).toEqual({ ok: true, command: "version" });
  });

  it("uses batch when stdin is piped and there is no name", () => {
    expect(parseArgv(["--json"], false)).toEqual({
      ok: true,
      command: "batch",
      json: true,
      rpcUrls: {},
    });
  });

  it("errors when TTY and no name", () => {
    expect(parseArgv([], true)).toMatchObject({ ok: false });
  });
});

describe("format", () => {
  it("prints address or JSON for forward", () => {
    const hit = { address: "0xabc", resolver: "ens" as const };
    expect(formatForward(hit, false)).toBe("0xabc");
    expect(formatForward(hit, true)).toBe(
      JSON.stringify({ address: "0xabc", resolver: "ens" })
    );
    expect(formatForward({ address: null, resolver: null }, false)).toBe("");
  });

  it("prints name or JSON for reverse", () => {
    const hit = { name: "vitalik.eth", resolver: "ens" };
    expect(formatReverse(hit, false)).toBe("vitalik.eth");
    expect(formatReverse({ name: null, resolver: null }, false)).toBe("");
  });

  it("formats batch as TSV or JSON array", () => {
    const names = ["vitalik.eth", "missing.eth"];
    const results: ResolvedName[] = [
      { address: "0xabc", resolver: "ens" },
      { address: null, resolver: null },
    ];
    expect(formatBatch(names, results, false)).toBe(
      "vitalik.eth\t0xabc\tens\nmissing.eth\t\t"
    );
    expect(formatBatch(names, results, true)).toBe(JSON.stringify(results));
  });

  it("splits stdin names and skips blanks", () => {
    expect(namesFromStdin("vitalik.eth\n\nnick.eth\n")).toEqual([
      "vitalik.eth",
      "nick.eth",
    ]);
  });

  it("omits empty rpcUrls from config", () => {
    expect(resolverConfig({})).toEqual({});
    expect(resolverConfig({ solana: "https://x" })).toEqual({
      rpcUrls: { solana: "https://x" },
    });
  });
});

describe("runCli", () => {
  it("prints the address and exits 0", async () => {
    const io = captured();
    const resolve = vi.fn(async () => ({
      address: "0xd8dA",
      resolver: "ens" as const,
    }));
    const code = await runCli({
      argv: ["vitalik.eth"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () => mockUnrl({ resolve }),
    });
    expect(code).toBe(EXIT_OK);
    expect(io.out).toBe("0xd8dA\n");
    expect(resolve).toHaveBeenCalledWith("vitalik.eth");
  });

  it("exits 1 when the name is not found", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["nobody.eth"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () =>
        mockUnrl({
          resolve: async () => ({ address: null, resolver: null }),
        }),
    });
    expect(code).toBe(EXIT_NOT_FOUND);
    expect(io.out).toBe("\n");
  });

  it("prints JSON for --json", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["--json", "vitalik.eth"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () =>
        mockUnrl({
          resolve: async () => ({ address: "0xabc", resolver: "ens" }),
        }),
    });
    expect(code).toBe(EXIT_OK);
    expect(io.out).toBe('{"address":"0xabc","resolver":"ens"}\n');
  });

  it("prints the reverse name", async () => {
    const io = captured();
    const reverse = vi.fn(async () => ({
      name: "vitalik.eth",
      resolver: "ens",
    }));
    const code = await runCli({
      argv: ["--reverse", "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () => mockUnrl({ reverse }),
    });
    expect(code).toBe(EXIT_OK);
    expect(io.out).toBe("vitalik.eth\n");
  });

  it("batch-resolves piped names via resolveMany", async () => {
    const io = captured();
    const many = vi.fn(async (names: string[]) =>
      names.map((name) =>
        name === "vitalik.eth"
          ? { address: "0xabc", resolver: "ens" as const }
          : { address: "0xdef", resolver: "ens" as const }
      )
    );
    const code = await runCli({
      argv: [],
      stdin: Readable.from(["vitalik.eth\nnick.eth\n"]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: false,
      version: "0.0.0",
      createUnrl: () => mockUnrl({ many }),
    });
    expect(code).toBe(EXIT_OK);
    expect(io.out).toBe("vitalik.eth\t0xabc\tens\nnick.eth\t0xdef\tens\n");
    expect(many).toHaveBeenCalledWith(["vitalik.eth", "nick.eth"]);
  });

  it("batch --json prints an array and exits 1 on a miss", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["--json"],
      stdin: Readable.from(["a.eth\nb.eth\n"]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: false,
      version: "0.0.0",
      createUnrl: () =>
        mockUnrl({
          many: async () => [
            { address: "0xabc", resolver: "ens" },
            { address: null, resolver: null },
          ],
        }),
    });
    expect(code).toBe(EXIT_NOT_FOUND);
    expect(JSON.parse(io.out)).toEqual([
      { address: "0xabc", resolver: "ens" },
      { address: null, resolver: null },
    ]);
  });

  it("exits 2 on usage errors", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["--bogus"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () => mockUnrl({}),
    });
    expect(code).toBe(EXIT_USAGE);
    expect(io.err).toContain("unknown option");
  });

  it("prints version", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["--version"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.3.0",
    });
    expect(code).toBe(EXIT_OK);
    expect(io.out).toBe("0.3.0\n");
  });

  it("writes resolver throws to stderr", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["vitalik.eth"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () =>
        mockUnrl({
          resolve: async () => {
            throw new Error("rpc down");
          },
        }),
    });
    expect(code).toBe(EXIT_NOT_FOUND);
    expect(io.err).toBe("unrl: rpc down\n");
  });

  it("catches UNRL construction errors", async () => {
    const io = captured();
    const code = await runCli({
      argv: ["vitalik.eth"],
      stdin: Readable.from([]),
      stdout: io.stdout,
      stderr: io.stderr,
      stdinIsTTY: true,
      version: "0.0.0",
      createUnrl: () => {
        throw new Error("bad rpc url");
      },
    });
    expect(code).toBe(EXIT_NOT_FOUND);
    expect(io.err).toBe("unrl: bad rpc url\n");
  });
});
