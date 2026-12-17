/**
 * One changelog entry per merged PR (first-parent) since the previous v* tag.
 * Groups: Added / Fixed / Changed / Deprecated (unrl CHANGELOG format).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const CONV =
  /^(?<type>feat|fix|docs?|style|refactor|perf|test|build|ci|chore|revert)(?:\((?<scope>[^)]+)\))?(?<breaking>!)?:\s*(?<title>.+)$/i;
export const MERGE_PR = /^Merge pull request #(\d+)\b/;
export const TRAILING_PR = /\(#(\d+)\)\s*$/;
export const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;
export const SAFE_REF = /^[A-Za-z0-9._/\-]+$/;

export const GROUPS = ["Added", "Fixed", "Changed", "Deprecated"];

const TYPE_GROUP = {
  feat: "Added",
  fix: "Fixed",
  perf: "Changed",
  refactor: "Changed",
  doc: "Changed",
  docs: "Changed",
  ci: "Changed",
  build: "Changed",
  test: "Changed",
  style: "Changed",
  revert: "Changed",
  chore: "Changed",
};

export const WARNINGS = [];

export function die(msg, code = 1) {
  const err = new Error(msg);
  err.exitCode = code;
  throw err;
}

export function warn(msg) {
  WARNINGS.push(msg);
  process.stderr.write(`warning: ${msg}\n`);
}

export function emitWarnings() {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path || !WARNINGS.length) return;
  writeFileSync(
    path,
    `## Range warnings\n\n${WARNINGS.map((w) => `- ${w}\n`).join("")}\n`,
    { flag: "a" }
  );
}

function gitResult(args, cwd) {
  return spawnSync("git", args, {
    encoding: "utf8",
    cwd: cwd || undefined,
  });
}

export function runGit(args, cwd) {
  const r = gitResult(args, cwd);
  if (r.status !== 0) {
    die(`error: git ${args.join(" ")} failed: ${(r.stderr || "").trim()}`);
  }
  return r.stdout;
}

export function gitOk(args, cwd) {
  return gitResult(args, cwd).status === 0;
}

export function repoSlug() {
  const slug = process.env.GITHUB_REPOSITORY || "maskarajr/unrl";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) {
    die(`error: invalid GITHUB_REPOSITORY: ${slug}`);
  }
  return slug;
}

function token() {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
}

export async function ghJson(path) {
  const tok = token();
  const url = `https://api.github.com${path}`;
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "unrl-release-notes",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (tok) headers.Authorization = `Bearer ${tok}`;
  let resp;
  try {
    resp = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    die(`error: GitHub API request failed: ${e}`);
  }
  if (resp.status === 404) return null;
  if (!resp.ok) {
    const body = (await resp.text()).slice(0, 300);
    die(`error: GitHub API ${resp.status} for ${path}: ${body}`);
  }
  return resp.json();
}

export function parseIso(ts) {
  const raw = String(ts).trim().replace("Z", "+00:00");
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) die(`error: invalid timestamp: ${ts}`);
  return dt;
}

export function previousTag(head, cwd) {
  const tags = runGit(
    ["tag", "--list", "v[0-9]*.[0-9]*.[0-9]*", "--sort=-v:refname"],
    cwd
  )
    .split("\n")
    .filter(Boolean);
  for (const tag of tags) {
    if (gitOk(["merge-base", "--is-ancestor", tag, head], cwd)) return tag;
  }
  die("error: no previous vX.Y.Z tag is reachable from HEAD");
}

export function tagOnFirstParent(tag, head, cwd) {
  const sha = runGit(["rev-parse", `${tag}^{commit}`], cwd).trim();
  const listed = runGit(["rev-list", "--first-parent", head], cwd).split("\n");
  return listed.includes(sha);
}

export function reachableFrom(commit, tag, cwd) {
  return gitOk(["merge-base", "--is-ancestor", commit, tag], cwd);
}

export function parsePrNumber(subject) {
  const m = MERGE_PR.exec(subject);
  if (m) return Number(m[1]);
  const t = TRAILING_PR.exec(subject);
  if (t) return Number(t[1]);
  return null;
}

function isDeprecatedTitle(title, scope) {
  const s = `${scope} ${title}`.toLowerCase();
  return /\bdeprecat/.test(s);
}

/**
 * @returns {[group, displayTitle, isFeatOrBreaking]}
 */
export function stripConv(text) {
  const raw = text.trim();
  const m = CONV.exec(raw);
  if (!m) return ["Changed", raw, false];
  const typ = m.groups.type.toLowerCase();
  const scope = (m.groups.scope || "").toLowerCase();
  const breaking = Boolean(m.groups.breaking);
  let title = m.groups.title.trim();
  title = title.replace(TRAILING_PR, "").trim();
  if (typ === "chore" && scope.includes("release")) return ["SKIP", title, false];
  if (isDeprecatedTitle(title, scope)) return ["Deprecated", title, breaking];
  if (
    typ === "chore" &&
    (scope.includes("deps") ||
      scope.includes("dependabot") ||
      scope === "dependencies")
  ) {
    return ["Changed", title, false];
  }
  const group = TYPE_GROUP[typ] || "Changed";
  const feat = typ === "feat" || breaking;
  return [group, title, feat || breaking];
}

export function isDependabot(author, title) {
  const a = (author || "").toLowerCase();
  const t = (title || "").toLowerCase();
  return (
    a === "dependabot" ||
    a === "dependabot[bot]" ||
    a.includes("dependabot") ||
    t.startsWith("chore(deps") ||
    t.includes("/dependabot/")
  );
}

export function packageVersion(cwd) {
  const root = cwd || ".";
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  return pkg.version;
}

export function bumpVersion(current, entries) {
  const m = SEMVER.exec(current);
  if (!m) die(`error: current version is not X.Y.Z: ${current}`);
  let major = Number(m[1]);
  let minor = Number(m[2]);
  let patch = Number(m[3]);
  const kinds = [];
  for (const e of entries) {
    if (e.group === "SKIP") continue;
    const raw = e.raw_title || e.title;
    const cm = CONV.exec(String(raw).trim());
    const breaking = Boolean(cm && cm.groups.breaking) || Boolean(e.breaking);
    const typ = cm ? cm.groups.type.toLowerCase() : "";
    if (breaking) kinds.push("breaking");
    else if (typ === "feat" || e.group === "Added") kinds.push("feat");
    else kinds.push("other");
  }
  if (major === 0) {
    if (kinds.includes("breaking") || kinds.includes("feat")) {
      return `${major}.${minor + 1}.0`;
    }
    return `${major}.${minor}.${patch + 1}`;
  }
  if (kinds.includes("breaking")) return `${major + 1}.0.0`;
  if (kinds.includes("feat")) return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export async function fetchPr(n) {
  const slug = repoSlug();
  const data = await ghJson(`/repos/${slug}/pulls/${n}`);
  if (!data) return null;
  const user = data.user || {};
  return {
    number: n,
    title: (data.title || "").trim(),
    author: (user.login || "").trim(),
    body: data.body || "",
    merged_at: data.merged_at || "",
  };
}

export function shouldExclude(sha, prev, tagTime, onFp, mergedAt, cwd) {
  if (reachableFrom(sha, prev, cwd)) return true;
  if (onFp) return false;
  const when = mergedAt || runGit(["log", "-1", "--format=%cI", sha], cwd);
  return parseIso(when) <= tagTime;
}

export async function collectEntries(head, cwd, fetchPrFn) {
  WARNINGS.length = 0;
  const fetch = fetchPrFn || fetchPr;
  if (!SAFE_REF.test(head) || head.includes("..") || head.startsWith("-")) {
    die(`error: invalid git ref: ${head}`);
  }
  const prev = previousTag(head, cwd);
  const onFp = tagOnFirstParent(prev, head, cwd);
  const tagTime = parseIso(runGit(["log", "-1", "--format=%cI", prev], cwd));
  if (!onFp) {
    warn(
      `tag ${prev} is reachable from ${head} but not on its first-parent ` +
        `history; excluding PRs merged at or before ${tagTime.toISOString()}`
    );
  }
  const logRange = onFp ? [`${prev}..${head}`] : [head];
  const log = runGit(
    ["log", "--first-parent", "--reverse", "--format=%H%x00%s%x00%cI", ...logRange],
    cwd
  );
  const entries = [];
  const seenPr = new Set();
  for (const line of log.split("\n")) {
    if (!line) continue;
    const [sha, subject, cdate] = line.split("\0");
    const prN = parsePrNumber(subject);
    if (prN != null) {
      if (seenPr.has(prN)) continue;
      seenPr.add(prN);
      const pr = await fetch(prN);
      const mergedAt = (pr && pr.merged_at) || cdate;
      if (shouldExclude(sha, prev, tagTime, onFp, mergedAt, cwd)) continue;
      if (pr) {
        const raw = pr.title;
        const author = pr.author;
        let [group, title] = stripConv(raw);
        const cm = CONV.exec(raw);
        const breaking =
          Boolean(cm && cm.groups.breaking) ||
          String(pr.body || "").includes("BREAKING CHANGE");
        if (group === "SKIP") continue;
        if (isDependabot(author, raw)) {
          [group, title] = stripConv(raw);
          group = "Changed";
        }
        entries.push({
          group,
          title,
          raw_title: raw,
          number: prN,
          author,
          breaking,
        });
        continue;
      }
    }
    if (shouldExclude(sha, prev, tagTime, onFp, cdate, cwd)) continue;
    const [group, title] = stripConv(subject);
    if (group === "SKIP") continue;
    const cm = CONV.exec(subject);
    entries.push({
      group,
      title,
      raw_title: subject,
      number: null,
      author: "",
      breaking: Boolean(cm && cm.groups.breaking),
      sha,
    });
  }

  const previewN = (process.env.PREVIEW_PR_NUMBER || "").trim();
  if (/^\d+$/.test(previewN)) {
    const n = Number(previewN);
    if (!seenPr.has(n)) {
      const titleEnv = (process.env.PREVIEW_PR_TITLE || "").trim();
      const authorEnv = (process.env.PREVIEW_PR_AUTHOR || "").trim();
      const pr = token() ? await fetchPr(n) : null;
      const raw = (pr && pr.title) || titleEnv;
      const author = (pr && pr.author) || authorEnv;
      if (raw) {
        let [group, title] = stripConv(raw);
        if (group !== "SKIP") {
          if (isDependabot(author, raw)) {
            [group, title] = stripConv(raw);
            group = "Changed";
          }
          entries.push({
            group,
            title,
            raw_title: raw,
            number: n,
            author,
            breaking: false,
          });
        }
      }
    }
  }
  return entries;
}

export function renderSection(version, entries, day) {
  const ver = String(version).replace(/^v/, "");
  if (!SEMVER.test(ver) || ver.includes("v")) {
    if (!/^\d+\.\d+\.\d+$/.test(ver)) die(`error: invalid version: ${version}`);
  }
  const date = day || new Date().toISOString().slice(0, 10);
  const slug = repoSlug();
  const lines = [`## ${ver} — ${date}`, ""];
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g, []]));
  const extra = {};
  for (const e of entries) {
    if (e.group === "SKIP") continue;
    if (byGroup[e.group]) byGroup[e.group].push(e);
    else {
      extra[e.group] ||= [];
      extra[e.group].push(e);
    }
  }
  for (const group of [...GROUPS, ...Object.keys(extra)]) {
    const bucket = byGroup[group] || extra[group] || [];
    if (!bucket.length) continue;
    lines.push(`### ${group}`, "");
    for (const e of bucket) {
      let item = String(e.title).replace(/\s+/g, " ").trim();
      if (e.breaking) item = "[**breaking**] " + item;
      if (e.number) {
        item += ` ([#${e.number}](https://github.com/${slug}/pull/${e.number}))`;
      }
      if (e.author) item += ` by @${e.author}`;
      lines.push(`- ${item}`);
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function parseGroups(body) {
  const groups = [];
  let current = "Changed";
  let bullets = [];
  let pendingBlanks = [];
  const flush = () => {
    pendingBlanks = [];
    if (bullets.length) groups.push({ heading: current, bullets: [...bullets] });
    bullets = [];
  };
  for (const line of body.split("\n")) {
    const h = /^### (.+)\s*$/.exec(line);
    if (h) {
      flush();
      current = h[1].trim();
      continue;
    }
    if (!line.trim()) {
      if (bullets.length) pendingBlanks.push(line.trimEnd());
      continue;
    }
    if (/^## /.test(line)) {
      pendingBlanks = [];
      continue;
    }
    if (/^[-*+] /.test(line)) {
      pendingBlanks = [];
      bullets.push(`- ${line.slice(2).trimEnd()}`);
      continue;
    }
    if (/^[ \t]/.test(line) && bullets.length) {
      for (const blank of pendingBlanks) {
        bullets[bullets.length - 1] += `\n${blank}`;
      }
      pendingBlanks = [];
      bullets[bullets.length - 1] += `\n${line.trimEnd()}`;
      continue;
    }
    die(
      `error: CHANGELOG Unreleased line cannot be merged (need -, *, or + bullet, indented continuation, or ### heading): ${line}`
    );
  }
  flush();
  return groups;
}

export function mergeUnreleased(generated, leftover) {
  const genGroups = parseGroups(generated);
  const leftGroups = parseGroups(leftover);
  const order = [];
  const map = new Map();
  for (const g of [...genGroups, ...leftGroups]) {
    if (!map.has(g.heading)) {
      map.set(g.heading, []);
      order.push(g.heading);
    }
    const bucket = map.get(g.heading);
    for (const b of g.bullets) {
      if (!bucket.includes(b)) bucket.push(b);
    }
  }
  const headingLine = generated.split("\n")[0];
  const lines = [headingLine, ""];
  for (const heading of order) {
    const bullets = map.get(heading) || [];
    if (!bullets.length) continue;
    lines.push(`### ${heading}`, "", ...bullets, "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** Split from the first ## heading: leftover Unreleased body + remainder. */
function splitUnreleased(fromFirstHeading) {
  const unrel = fromFirstHeading.match(/^## Unreleased[ \t]*\n/);
  if (!unrel) return { leftover: "", rest: fromFirstHeading };
  const after = fromFirstHeading.slice(unrel[0].length);
  const nxt = after.search(/^## /m);
  if (nxt >= 0) {
    return { leftover: after.slice(0, nxt).trim(), rest: after.slice(nxt) };
  }
  return { leftover: after.trim(), rest: "" };
}

export function spliceChangelog(text, generatedSection) {
  const headerEnd = text.search(/^## /m);
  if (headerEnd < 0) die("error: CHANGELOG.md has no ## heading");
  const header = text.slice(0, headerEnd);
  const { leftover, rest } = splitUnreleased(text.slice(headerEnd));
  let generated = generatedSection.trim() + "\n";
  if (leftover) generated = mergeUnreleased(generated, leftover);
  const mid = generated.endsWith("\n") ? generated : `${generated}\n`;
  const tail = rest.replace(/^\n+/, "");
  let out = header + mid;
  if (tail) out += `\n${tail}`;
  if (!out.endsWith("\n")) out += "\n";
  return out;
}

export function sectionHasBullets(section) {
  return /^[-*+] /m.test(section);
}

export function validateLeftoverUnreleased(text) {
  const leftover = readLeftoverUnreleased(text);
  if (leftover) parseGroups(leftover);
}

export function readLeftoverUnreleased(text) {
  const headerEnd = text.search(/^## /m);
  if (headerEnd < 0) return "";
  return splitUnreleased(text.slice(headerEnd)).leftover;
}

async function main(argv) {
  const args = argv.slice(2);
  let preview = false;
  let bumpedOnly = false;
  let validateUnreleased = false;
  let sectionVer = "";
  let applyVer = "";
  let head = process.env.RELEASE_NOTES_HEAD || "HEAD";
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--preview") preview = true;
    else if (a === "--bumped-version") bumpedOnly = true;
    else if (a === "--validate-unreleased") validateUnreleased = true;
    else if (a === "--section") {
      sectionVer = args[++i] || "";
    } else if (a === "--apply") {
      applyVer = args[++i] || "";
    } else if (a === "--head") {
      head = args[++i] || head;
    } else if (a === "-h" || a === "--help") {
      process.stdout.write(
        "usage: node scripts/release-notes.mjs [--bumped-version|--preview|--section X.Y.Z|--apply X.Y.Z|--validate-unreleased] [--head REF]\n"
      );
      return;
    } else {
      die(`error: unknown argument: ${a}`);
    }
  }
  if (validateUnreleased) {
    validateLeftoverUnreleased(readFileSync("CHANGELOG.md", "utf8"));
    return;
  }
  const entries = await collectEntries(head);
  let current = "0.0.0";
  try {
    current = packageVersion();
  } catch {
    current = "0.0.0";
  }
  const bumped = bumpVersion(current, entries);
  if (bumpedOnly) {
    process.stdout.write(`${bumped}\n`);
    return;
  }
  const version = applyVer || sectionVer || bumped;
  emitWarnings();
  const text = renderSection(version, entries);
  if (applyVer) {
    const changelog = readFileSync("CHANGELOG.md", "utf8");
    const next = spliceChangelog(changelog, text);
    const heading = `## ${applyVer.replace(/^v/, "")} —`;
    const start = next.indexOf(heading);
    const from = start >= 0 ? next.slice(start) : next;
    const cut = from.indexOf("\n## ", 1);
    const applied = cut === -1 ? from : from.slice(0, cut);
    if (!sectionHasBullets(applied)) {
      die(
        `error: no changelog bullets for ${applyVer} (no unreleased PRs and no leftover Unreleased entries)`
      );
    }
    writeFileSync("CHANGELOG.md", next);
    process.stdout.write(applied.trimEnd() + "\n");
    return;
  }
  process.stdout.write(text);
  if (preview && !sectionHasBullets(text) && !readLeftoverUnreleased(readFileSync("CHANGELOG.md", "utf8"))) {
    process.stderr.write(`no unreleased PRs since ${previousTag(head)}\n`);
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main(process.argv).catch((err) => {
    process.stderr.write(`${err.message || err}\n`);
    process.exit(err.exitCode || 1);
  });
}
