import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export let NPM_VIEW_RETRY_ATTEMPTS = 3;
export let NPM_VIEW_RETRY_DELAY_MS = 10_000;

const pkg = JSON.parse(readFileSync("package.json", "utf8"));

function envWithoutNodeAuth(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.NODE_AUTH_TOKEN;
  return env;
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", ...opts });
}

function fail(label, r) {
  const err = `${r.stderr || ""}${r.stdout || ""}`.trim();
  throw new Error(`${label} failed (${r.status}): ${err}`);
}

export function npmErr(r) {
  return `${r.stderr || ""}${r.stdout || ""}`;
}

export function sleepSync(ms) {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * @param {{
 *   run: typeof run,
 *   spec: string,
 *   version: string,
 *   runOpts?: object,
 *   attempts?: number,
 *   delayMs?: number,
 *   sleep?: (ms: number) => void,
 * }} opts
 */
export function resolveNpmjsExists({
  run: runFn,
  spec,
  version,
  runOpts,
  attempts = NPM_VIEW_RETRY_ATTEMPTS,
  delayMs = NPM_VIEW_RETRY_DELAY_MS,
  sleep = sleepSync,
}) {
  const tries = attempts <= 0 ? 1 : attempts;
  let last;
  for (let i = 0; i < tries; i++) {
    last = runFn("npm", ["view", spec, "version"], runOpts);
    if (last.status === 0) return last.stdout.trim() === version;
    const blob = npmErr(last);
    if (/\bE401\b|\bE403\b/.test(blob)) {
      throw new Error(
        `npm view npmjs returned ${blob.includes("E401") ? "E401" : "E403"} for public package ${spec}. Do not send NODE_AUTH_TOKEN / GitHub tokens to registry.npmjs.org.\n${blob.trim()}`
      );
    }
    if (blob.includes("E404")) {
      if (i < tries - 1) sleep(delayMs);
      continue;
    }
    fail("npm view npmjs", last);
  }
  return false;
}

function main() {
  const version = process.argv[2] ?? pkg.version;
  const tag = `v${version}`;
  const spec = `${pkg.name}@${version}`;

  const tagR = run("git", [
    "ls-remote",
    "--exit-code",
    "--tags",
    "origin",
    `refs/tags/${tag}`,
  ]);
  let tag_exists;
  // git ls-remote --exit-code: 0 match, 2 no match, 1 other error
  if (tagR.status === 0) tag_exists = true;
  else if (tagR.status === 2) tag_exists = false;
  else fail("git ls-remote", tagR);

  const npmjsDir = mkdtempSync(join(tmpdir(), "npmjs-"));
  const npmjsCfg = join(npmjsDir, "npmrc");
  writeFileSync(npmjsCfg, "registry=https://registry.npmjs.org\n");
  const npm_exists = resolveNpmjsExists({
    run,
    spec,
    version,
    runOpts: {
      env: envWithoutNodeAuth({ NPM_CONFIG_USERCONFIG: npmjsCfg }),
    },
  });

  let ghpkg_exists = false;
  let ghpkg_checked = false;
  const ghToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
  if (ghToken) {
    ghpkg_checked = true;
    const dir = mkdtempSync(join(tmpdir(), "ghpkg-"));
    const cfg = join(dir, "npmrc");
    writeFileSync(
      cfg,
      `//npm.pkg.github.com/:_authToken=${ghToken}\n@maskarajr:registry=https://npm.pkg.github.com\n`
    );
    const g = run("npm", ["view", spec, "version", "--registry=https://npm.pkg.github.com"], {
      env: envWithoutNodeAuth({ NPM_CONFIG_USERCONFIG: cfg }),
    });
    if (g.status === 0) ghpkg_exists = g.stdout.trim() === version;
    else if ((g.stderr || "").includes("E404") || (g.stdout || "").includes("E404")) {
      ghpkg_exists = false;
    } else fail("npm view github packages", g);
  }

  let release_exists = false;
  const gh = run("gh", ["release", "view", tag, "--json", "name"]);
  if (gh.status === 0) release_exists = true;
  else {
    const blob = `${gh.stderr || ""}${gh.stdout || ""}`.toLowerCase();
    if (
      blob.includes("not found") ||
      blob.includes("could not find") ||
      blob.includes("not exist")
    ) {
      release_exists = false;
    } else if (gh.error?.code === "ENOENT") {
      release_exists = false;
    } else {
      fail("gh release view", gh);
    }
  }

  const need_tag = !tag_exists;
  const need_release = !release_exists;
  const need_npm = !npm_exists;
  const need_ghpkg = ghpkg_checked ? !ghpkg_exists : !npm_exists;
  const skip_all = !need_tag && !need_release && !need_npm && !need_ghpkg;

  const rows = {
    version,
    tag,
    tag_exists,
    npm_exists,
    ghpkg_exists,
    ghpkg_checked,
    release_exists,
    need_tag,
    need_release,
    need_npm,
    need_ghpkg,
    skip_all,
  };

  for (const [k, v] of Object.entries(rows)) {
    const val = typeof v === "boolean" ? (v ? "true" : "false") : String(v);
    process.stdout.write(`${k}=${val}\n`);
    if (process.env.GITHUB_OUTPUT) {
      writeFileSync(process.env.GITHUB_OUTPUT, `${k}=${val}\n`, { flag: "a" });
    }
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main();
}
