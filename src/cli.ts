import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UNRL } from "./unrl";
import type {
  ResolvedName,
  ResolverConfig,
  ReverseResolvedName,
  RpcUrls,
} from "./types";

export const EXIT_OK = 0;
export const EXIT_NOT_FOUND = 1;
export const EXIT_USAGE = 2;

const RPC_CHAINS = ["ethereum", "base", "polygon", "solana"] as const;
type RpcChain = (typeof RPC_CHAINS)[number];

export const HELP = `Usage: unrl <name>
       unrl --reverse <address>
       echo <name>... | unrl

Resolve a name to an address (ENS, SNS, Base Names, Unstoppable).

Options:
  --reverse <address>  reverse-resolve a 0x or Solana address
  --json               print the SDK result object as JSON
  --rpc chain=url      JSON-RPC override (ethereum|base|polygon|solana)
  --help, -h           show this help
  --version, -v        print package version
`;

export type UnrlLike = {
  resolve(name: string): Promise<ResolvedName>;
  reverseResolve(address: string): Promise<ReverseResolvedName>;
  resolveMany(names: string[]): Promise<ResolvedName[]>;
};

export type ParsedCli =
  | { ok: true; command: "help" }
  | { ok: true; command: "version" }
  | {
      ok: true;
      command: "forward";
      name: string;
      json: boolean;
      rpcUrls: RpcUrls;
    }
  | {
      ok: true;
      command: "reverse";
      address: string;
      json: boolean;
      rpcUrls: RpcUrls;
    }
  | { ok: true; command: "batch"; json: boolean; rpcUrls: RpcUrls }
  | { ok: false; message: string };

function isRpcChain(value: string): value is RpcChain {
  return (RPC_CHAINS as readonly string[]).includes(value);
}

function parseRpcSpec(spec: string): { chain: RpcChain; url: string } | string {
  const eq = spec.indexOf("=");
  if (eq <= 0 || eq === spec.length - 1) {
    return `invalid --rpc value (expected chain=url): ${spec}`;
  }
  const chain = spec.slice(0, eq);
  const url = spec.slice(eq + 1);
  if (!isRpcChain(chain)) {
    return `unknown --rpc chain: ${chain} (ethereum|base|polygon|solana)`;
  }
  return { chain, url };
}

/** Parse `process.argv` after node + script. */
export function parseArgv(argv: string[], stdinIsTTY: boolean): ParsedCli {
  let json = false;
  let reverse = false;
  let help = false;
  let version = false;
  const rpcUrls: RpcUrls = {};
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      version = true;
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--reverse") {
      reverse = true;
      continue;
    }
    if (arg === "--rpc") {
      const spec = argv[++i];
      if (!spec) return { ok: false, message: "missing --rpc chain=url" };
      const parsed = parseRpcSpec(spec);
      if (typeof parsed === "string") return { ok: false, message: parsed };
      rpcUrls[parsed.chain] = parsed.url;
      continue;
    }
    if (arg.startsWith("--rpc=")) {
      const parsed = parseRpcSpec(arg.slice("--rpc=".length));
      if (typeof parsed === "string") return { ok: false, message: parsed };
      rpcUrls[parsed.chain] = parsed.url;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, message: `unknown option: ${arg}` };
    }
    positionals.push(arg);
  }

  if (help) return { ok: true, command: "help" };
  if (version) return { ok: true, command: "version" };

  if (reverse) {
    if (positionals.length !== 1) {
      return {
        ok: false,
        message: "usage: unrl --reverse <address>",
      };
    }
    return {
      ok: true,
      command: "reverse",
      address: positionals[0],
      json,
      rpcUrls,
    };
  }

  if (positionals.length > 1) {
    return { ok: false, message: "usage: unrl <name>" };
  }

  if (positionals.length === 1) {
    return {
      ok: true,
      command: "forward",
      name: positionals[0],
      json,
      rpcUrls,
    };
  }

  if (!stdinIsTTY) {
    return { ok: true, command: "batch", json, rpcUrls };
  }

  return { ok: false, message: HELP.trimEnd() };
}

export function formatForward(result: ResolvedName, json: boolean): string {
  if (json) return JSON.stringify(result);
  return result.address ?? "";
}

export function formatReverse(
  result: ReverseResolvedName,
  json: boolean
): string {
  if (json) return JSON.stringify(result);
  return result.name ?? "";
}

export function formatBatchLine(name: string, result: ResolvedName): string {
  return `${name}\t${result.address ?? ""}\t${result.resolver ?? ""}`;
}

export function formatBatch(
  names: string[],
  results: ResolvedName[],
  json: boolean
): string {
  if (json) return JSON.stringify(results);
  return names
    .map((name, i) => formatBatchLine(name, results[i]))
    .join("\n");
}

export function namesFromStdin(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function resolverConfig(rpcUrls: RpcUrls): ResolverConfig {
  return Object.keys(rpcUrls).length > 0 ? { rpcUrls } : {};
}

export async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function packageVersion(fromDir = dirname(fileURLToPath(import.meta.url))): string {
  const raw = readFileSync(join(fromDir, "..", "package.json"), "utf8");
  return (JSON.parse(raw) as { version: string }).version;
}

export type CliIo = {
  argv: string[];
  stdin: NodeJS.ReadableStream;
  stdout: { write(chunk: string): unknown };
  stderr: { write(chunk: string): unknown };
  stdinIsTTY: boolean;
  version: string;
  createUnrl?: (config: ResolverConfig) => UnrlLike;
};

function writeln(stream: { write(chunk: string): unknown }, line: string): void {
  stream.write(line === "" ? "\n" : `${line}\n`);
}

export async function runCli(io: CliIo): Promise<number> {
  const parsed = parseArgv(io.argv, io.stdinIsTTY);
  if (!parsed.ok) {
    io.stderr.write(`${parsed.message}\n`);
    return EXIT_USAGE;
  }

  if (parsed.command === "help") {
    io.stdout.write(`${HELP.trimEnd()}\n`);
    return EXIT_OK;
  }
  if (parsed.command === "version") {
    writeln(io.stdout, io.version);
    return EXIT_OK;
  }

  const create = io.createUnrl ?? ((config) => new UNRL(config));

  try {
    const unrl = create(resolverConfig(parsed.rpcUrls));
    if (parsed.command === "forward") {
      const result = await unrl.resolve(parsed.name);
      writeln(io.stdout, formatForward(result, parsed.json));
      return result.address ? EXIT_OK : EXIT_NOT_FOUND;
    }

    if (parsed.command === "reverse") {
      const result = await unrl.reverseResolve(parsed.address);
      writeln(io.stdout, formatReverse(result, parsed.json));
      return result.name ? EXIT_OK : EXIT_NOT_FOUND;
    }

    const names = namesFromStdin(await readAll(io.stdin));
    if (names.length === 0) {
      io.stderr.write("usage: pipe newline-separated names to unrl\n");
      return EXIT_USAGE;
    }
    const results = await unrl.resolveMany(names);
    writeln(io.stdout, formatBatch(names, results, parsed.json));
    return results.every((r) => r.address) ? EXIT_OK : EXIT_NOT_FOUND;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    io.stderr.write(`unrl: ${message}\n`);
    return EXIT_NOT_FOUND;
  }
}

function flush(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    if (stream.writableEnded || stream.destroyed) {
      resolve();
      return;
    }
    stream.write("", (err) => (err ? reject(err) : resolve()));
  });
}

if (!process.env.VITEST) {
  void runCli({
    argv: process.argv.slice(2),
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    stdinIsTTY: Boolean(process.stdin.isTTY),
    version: packageVersion(),
  })
    .then(async (code) => {
      await Promise.all([flush(process.stdout), flush(process.stderr)]);
      process.exit(code);
    })
    .catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`unrl: ${message}\n`);
      process.exit(EXIT_NOT_FOUND);
    });
}
