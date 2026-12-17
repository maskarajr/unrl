# Changelog

All notable changes to `@maskarajr/unrl` are listed here.
GitHub Releases use the same sections per tag (`vX.Y.Z`).

## 0.4.1 — 2026-12-17

### Fixed

- harden tag publish and changelog merge ([#17](https://github.com/maskarajr/unrl/pull/17)) by @maskarajr

### Changed

- prepare-release workflow and tag-triggered publish ([#16](https://github.com/maskarajr/unrl/pull/16)) by @maskarajr

## 0.4.0 — 2026-12-17

### Added

- CLI (`npx @maskarajr/unrl <name>`): forward resolve, `--reverse`, `--json`, piped `resolveMany`, `--help` / `--version`
- `UNRL.reverseResolveAll(address)` — every reverse hit across resolvers as `{ name, resolver }[]` (ENS → Base Names → Unstoppable; SNS for Solana). Duplicate `(name, resolver)` pairs are dropped. Empty array on a miss. `reverseResolve` is unchanged (still joins hits).

## 0.3.0 — 2026-11-29

### Added

- `rpcUrls` (`ethereum`, `base`, `polygon`, `solana`) on `ResolverConfig`. ENS uses Ethereum; Base Names uses Ethereum (L1) and Base (L2 reverse); Unstoppable uses Polygon then Ethereum; SNS uses Solana.
- SNS on-chain fallback via optional peers `@bonfida/spl-name-service` and `@solana/web3.js` when the v2 proxy fails and a Solana RPC URL is set
- Publish CI retries npm view on E404 and treats an already-staged npm version as success

### Deprecated

- `rpcUrl` (alias of `rpcUrls.ethereum`) and `solanaRpcUrl` (alias of `rpcUrls.solana`)

## 0.2.0 — 2026-11-29

### Added

- Unstoppable TLDs: 92 native UNS/POL names from `https://api.unstoppabledomains.com/resolve/supported_tlds` (`namingService === "UNS"` and `registrationBlockchain === "POL"`, minus `udtest`). DNS/ICANN and BASE/SOL/SONIC registrations are not claimed.
- `.sns` forward resolve via the SNS resolver (same path as `.sol`)

## 0.1.2 — 2026-11-22

### Fixed

- `.sol` forward resolve via SNS v2 (`/resolve/{name}.sns`); v2 rejects `.sol` after the SRS slot cutoff

## 0.1.1 — 2026-11-22

### Added

- `UNRL.reverseResolve` Solana wallets via SNS primary domain (`{ name, resolver: "sns" }`)

### Fixed

- Full MIT license text in `LICENSE` (replaces placeholder `LICENSE.md`)

## 0.1.0 — 2026-08-18

First public preview. Package name is `@maskarajr/unrl` (unscoped `unrl` rejected by npm as too similar to existing names).

### Added

- `UNRL.resolve` / `resolveMany` — TLD routes to ENS (`.eth`), SNS (`.sol`), Base Names (`.base` / `*.base.eth`), Unstoppable (`.crypto` `.wallet` `.nft` `.x` `.polygon` `.dao` `.888` `.blockchain`)
- `UNRL.reverseResolve` — parallel ENS L1, Basenames L2 reverse registrar, Unstoppable profile API; names and resolvers joined with `", "`
- `UNRL.whichResolver` / `clearCache`
- `CheckName` / `typecheckName` — invalid literals and runtime names fail as "not a valid name"
- Optional config: `rpcUrl`, `solanaRpcUrl`, `udApiKey`, `cacheTtl`, `noCache`
- Offline Vitest + `test:live`; GitHub Actions CI

### Changed

- Public bodies only: forward `{ address, resolver }`, reverse `{ name, resolver }` (input echo and `ttl` stay internal)

### Fixed

- Empty forward hits use `ttl: 0` (not cached)
- Unstoppable reverse without API key (profile endpoint)
- Basename reverse via Base L2 registrar, not L1 `getEnsName`
