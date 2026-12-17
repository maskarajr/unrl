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
export function assertReleaseTag(tag, version, changelog) {
  if (!tag) {
    throw new Error("error: no tag (pass vX.Y.Z or set RELEASE_TAG)");
  }
  if (!/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag)) {
    throw new Error(`error: tag must be vMAJOR.MINOR.PATCH, got: ${tag}`);
  }
  if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) {
    throw new Error(`error: package.json version must be X.Y.Z, got: ${version}`);
  }
  if (tag !== `v${version}`) {
    throw new Error(
      `error: tag ${tag} does not match package.json version ${version}`
    );
  }
  const heading = `## ${version} —`;
  const start = changelog.indexOf(heading);
  if (start < 0) {
    throw new Error(`error: CHANGELOG.md has no heading "${heading}"`);
  }
  const fromHeading = changelog.slice(start);
  const next = fromHeading.indexOf("\n## ", 1);
  const notes = (next === -1 ? fromHeading : fromHeading.slice(0, next)).trim();
  const nl = notes.indexOf("\n");
  const body = (nl === -1 ? "" : notes.slice(nl + 1)).trim();
  if (!body) {
    throw new Error(`error: CHANGELOG.md section for ${version} is empty`);
  }
}

export function gateNeeds({
  npm_exists,
  ghpkg_exists,
  ghpkg_checked,
  release_exists,
}) {
  const need_release = !release_exists;
  const need_npm = !npm_exists;
  const need_ghpkg = ghpkg_checked ? !ghpkg_exists : !npm_exists;
  const skip_all = !need_release && !need_npm && !need_ghpkg;
  return { need_release, need_npm, need_ghpkg, skip_all };
}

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
  const version = pkg.version;
  const tag =
    process.argv[2] ||
    process.env.RELEASE_TAG ||
    process.env.GITHUB_REF_NAME ||
    "";
  const changelog = readFileSync("CHANGELOG.md", "utf8");
  try {
    assertReleaseTag(tag, version, changelog);
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
  const spec = `${pkg.name}@${version}`;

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

  const { need_release, need_npm, need_ghpkg, skip_all } = gateNeeds({
    npm_exists,
    ghpkg_exists,
    ghpkg_checked,
    release_exists,
  });

  const rows = {
    version,
    tag,
    npm_exists,
    ghpkg_exists,
    ghpkg_checked,
    release_exists,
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
