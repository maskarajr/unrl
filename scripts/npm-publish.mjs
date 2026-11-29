import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { classifyPublishFailure } from "./npm-publish-error.mjs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const spec = `${pkg.name}@${pkg.version}`;

function npmBlob(r) {
  return `${r.stderr || ""}${r.stdout || ""}`;
}

function pipe(r) {
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
}

function viewPublished() {
  return spawnSync("npm", ["view", spec, "version"], { encoding: "utf8" });
}

function versionIsStagedOrVisible(viewR, publishBlob) {
  if (viewR.status === 0 && viewR.stdout.trim() === pkg.version) return true;
  return /previously staged/i.test(publishBlob);
}

export function handlePublishResult(publishR, viewFn = viewPublished) {
  if (publishR.status === 0) {
    return { ok: true, notice: null, output: npmBlob(publishR) };
  }
  const output = npmBlob(publishR);
  if (classifyPublishFailure(publishR.status, output) !== "already-published") {
    return { ok: false, notice: null, output };
  }
  const viewR = viewFn();
  if (versionIsStagedOrVisible(viewR, output)) {
    return {
      ok: true,
      notice: `${spec} already staged or published; treating as success`,
      output,
    };
  }
  return { ok: false, notice: null, output };
}

function main() {
  const extra = process.argv.slice(2);
  const publishR = spawnSync(
    "npm",
    ["publish", "--access", "public", ...extra],
    { encoding: "utf8" }
  );
  pipe(publishR);
  const result = handlePublishResult(publishR);
  if (result.notice) {
    process.stdout.write(`::notice::${result.notice}\n`);
  }
  if (!result.ok) {
    process.exit(publishR.status === 0 ? 1 : publishR.status ?? 1);
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main();
}
