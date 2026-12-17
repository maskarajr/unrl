/**
 * stdin: gh pr list JSON [{number,headRefName,isCrossRepository}]
 * env VERSION: X.Y.Z of the new release
 * stdout: same-repo chore/release-v* PR numbers strictly less than VERSION
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function parseSemver(v) {
  const p = String(v).split(".");
  if (p.length !== 3 || p.some((x) => !/^\d+$/.test(x))) return null;
  return p.map(Number);
}

export function semverLt(a, b) {
  return (
    a[0] < b[0] ||
    (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])))
  );
}

export function supersededPrNumbers(rows, version) {
  const cur = parseSemver(version);
  if (!cur) {
    const err = new Error(
      `error: invalid VERSION for supersede filter: ${version}`
    );
    err.exitCode = 1;
    throw err;
  }
  const nums = [];
  for (const r of rows) {
    if (r.isCrossRepository) continue;
    const m = /^chore\/release-v(\d+\.\d+\.\d+)$/.exec(r.headRefName || "");
    if (!m) continue;
    const other = parseSemver(m[1]);
    if (other && semverLt(other, cur)) nums.push(String(r.number));
  }
  return nums;
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  const version = process.env.VERSION || "";
  let rows;
  try {
    rows = JSON.parse(readFileSync(0, "utf8") || "[]");
  } catch {
    console.error("error: invalid gh pr list JSON on stdin");
    process.exit(1);
  }
  try {
    for (const n of supersededPrNumbers(rows, version)) console.log(n);
  } catch (e) {
    console.error(e.message || e);
    process.exit(e.exitCode || 1);
  }
}
