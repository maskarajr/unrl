# UNRL — Universal Naming Resolution Layer

[![CI](https://github.com/maskarajr/unrl/actions/workflows/ci.yml/badge.svg)](https://github.com/maskarajr/unrl/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@maskarajr/unrl.svg)](https://www.npmjs.com/package/@maskarajr/unrl)

**[Try it](https://maskarajr.github.io/unrl/)** — live resolve / reverse playground.

> One call. Name → address. TLD picks the module.

**Status: `0.4.x` preview.** Thin TypeScript SDK — not a full identity/profile layer. Paste a name, get `{ address, resolver }`. Missing on-chain records → `address: null`. Unknown TLD / reverse miss → `resolver: null`.

Install: [`@maskarajr/unrl`](https://www.npmjs.com/package/@maskarajr/unrl) (unscoped `unrl` is blocked on npm as too similar to existing names).

## Supported namespaces

| TLD | Module | Address family |
|-----|--------|----------------|
| `.eth` | ENS (viem, Ethereum L1) | EVM |
| `.sol` `.sns` | SNS / Bonfida (proxy v2; `.sol` is rewritten to `.sns` on resolve) | Solana |
| `.base` | Base Names as `*.base.eth` on L1 | EVM |
| Unstoppable UNS/POL set (e.g. `.crypto` `.x` `.zil` `.bitcoin` `.anime` `.go`) | Unstoppable (Polygon ProxyReader, Ethereum fallback; optional API key). Source: [supported_tlds](https://api.unstoppabledomains.com/resolve/supported_tlds) filtered to `namingService === "UNS"` and `registrationBlockchain === "POL"` (not `udtest`, not DNS/ICANN, not BASE/SOL/SONIC). | EVM |

## CLI

```bash
npx @maskarajr/unrl vitalik.eth
# 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045

npx @maskarajr/unrl --json vitalik.eth
# {"address":"0xd8dA…","resolver":"ens"}

npx @maskarajr/unrl --reverse 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
# vitalik.eth

echo -e "vitalik.eth\nnick.eth" | npx @maskarajr/unrl
# vitalik.eth	0xd8dA…	ens
```

`--json` prints the SDK result (`{ address, resolver }` or `{ name, resolver }`; a piped batch is a JSON array). Exit `0` if every name resolved, `1` if any miss, `2` on usage errors. Optional `--rpc chain=url` (`ethereum`, `base`, `polygon`, `solana`).

## Install

```bash
npm install @maskarajr/unrl
```

Package is preview. Pin a version. Do not treat this as production identity infrastructure.

## Quick start

```typescript
import { UNRL } from "@maskarajr/unrl";

const unrl = new UNRL();

await unrl.resolve("vitalik.eth");
// { address: "0xd8dA…", resolver: "ens" }

await unrl.resolve("toly.sol");   // resolver: "sns"
await unrl.resolve("bonfida.sns"); // resolver: "sns"
await unrl.resolve("jesse.base"); // resolver: "basenames"
await unrl.resolve("brad.crypto"); // resolver: "unstoppable"
// await unrl.resolve("vitalik.eh") // type error: not a valid name

await unrl.reverseResolve("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
// { name: "vitalik.eth", resolver: "ens" }
// extra EVM hits: "foo.eth, foo.base.eth" / "ens, basenames"

await unrl.reverseResolveAll("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
// [{ name: "vitalik.eth", resolver: "ens" }, { name: "foo.base.eth", resolver: "basenames" }, …]
// miss → []

await unrl.reverseResolve("Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v");
// { name: "couponvault.sol", resolver: "sns" }

await unrl.resolveMany(["vitalik.eth", "toly.sol"]);
unrl.whichResolver("toly.sol"); // "sns"
unrl.clearCache();
```

## Config

```typescript
const unrl = new UNRL({
  rpcUrls: {
    ethereum: "https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY",
    base: "https://mainnet.base.org",
    polygon: "https://polygon-rpc.com",
    solana: "https://api.mainnet-beta.solana.com",
  },

  // Deprecated aliases — used only when the matching rpcUrls field is unset:
  // rpcUrl → rpcUrls.ethereum, solanaRpcUrl → rpcUrls.solana

  // Optional Unstoppable REST key. Without it, Polygon then Ethereum ProxyReader.
  udApiKey: "YOUR_UD_API_KEY",

  // Cache entry cap (ms). Default 5 minutes. Misses with ttl 0 are not cached.
  cacheTtl: 10 * 60 * 1000,

  noCache: false,
});
```

Unset RPC fields use viem's default `http()` (ENS / Base L1 / Base L2 / Unstoppable Polygon+Ethereum). SNS still uses the v2 proxy first and passes `rpcUrls.solana` as the `?rpc=` query param. If that proxy fails **and** a Solana RPC URL is set, UNRL falls back to the official SNS SDK against that RPC.

Fallback is optional — do not install these unless you want on-chain SNS after a proxy miss:

```bash
npm install @bonfida/spl-name-service @solana/web3.js
```

If those packages are missing, the result stays a miss (`address`/`name` null).

## Scripts

```bash
npm test          # offline unit tests
npm run test:live # live names (RPC; flaky)
npm run build
```

## Why this stays small

Wallets and dApps should not integrate every naming SDK. UNRL is TLD routing only. No text records, avatars, IPFS, or L2 network picker — send UIs still choose Arbitrum vs Base when the address is EVM.

## License

MIT

## More

- [example](examples/resolve-names.ts)
- [changelog](CHANGELOG.md) — per-version notes; GitHub Releases copy the same
- [contributing](CONTRIBUTING.md) — PRs from a feature branch into `main`; release is Prepare release → merge PR → push `vX.Y.Z`
