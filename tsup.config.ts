import { defineConfig } from "tsup";

const external = ["@bonfida/spl-name-service", "@solana/web3.js"];

export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: ["cjs", "esm"],
    dts: true,
    external,
  },
  {
    entry: ["src/cli.ts"],
    format: ["cjs"],
    dts: false,
    shims: true,
    banner: { js: "#!/usr/bin/env node" },
    external,
  },
]);
