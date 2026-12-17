import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import {
  WARNINGS,
  bumpVersion,
  collectEntries,
  gitOk,
  isDependabot,
  parseIso,
  previousTag,
  renderSection,
  mergeUnreleased,
  readLeftoverUnreleased,
  spliceChangelog,
  stripConv,
  tagOnFirstParent,
  validateLeftoverUnreleased,
} from "./release-notes.mjs";

function git(
  repo: string,
  args: string[],
  date?: string,
  extraEnv?: Record<string, string>
) {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    ...(date
      ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
      : {}),
    ...extraEnv,
  };
  const r = spawnSync("git", ["-C", repo, ...args], {
    env,
    encoding: "utf8",
  });
  if (r.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  }
}

function initRepo() {
  const tmp = mkdtempSync(join(tmpdir(), "unrl-notes-"));
  git(tmp, ["init", "-b", "main"]);
  git(tmp, ["config", "user.email", "test@example.com"]);
  git(tmp, ["config", "user.name", "test"]);
  return tmp;
}

function fakePrs(mapping: Record<number, Record<string, string>>) {
  return (n: number) => mapping[n] ?? null;
}

describe("grouping", () => {
  it("skips chore(release)", () => {
    const [group] = stripConv("chore(release): v0.3.0");
    expect(group).toBe("SKIP");
  });

  it("maps feat and deps", () => {
    const [g, t, feat] = stripConv("feat(ui): add bar (#9)");
    expect(g).toBe("Added");
    expect(t).toBe("add bar");
    expect(feat).toBe(true);
    const [deps] = stripConv("chore(deps): bump foo");
    expect(deps).toBe("Changed");
    expect(isDependabot("dependabot[bot]", "chore(deps): bump foo")).toBe(true);
  });

  it("maps deprecate to Deprecated", () => {
    const [g] = stripConv("chore: deprecate rpcUrl");
    expect(g).toBe("Deprecated");
  });

  it("0.x feat is minor; fix is patch; breaking is minor", () => {
    expect(
      bumpVersion("0.2.0", [
        { group: "Added", title: "x", raw_title: "feat: x" },
      ])
    ).toBe("0.3.0");
    expect(
      bumpVersion("0.2.0", [
        { group: "Fixed", title: "x", raw_title: "fix: x" },
      ])
    ).toBe("0.2.1");
    expect(
      bumpVersion("0.2.0", [
        {
          group: "Changed",
          title: "x",
          raw_title: "feat!: x",
          breaking: true,
        },
      ])
    ).toBe("0.3.0");
    expect(
      bumpVersion("1.2.0", [
        { group: "Changed", title: "x", raw_title: "feat!: x", breaking: true },
      ])
    ).toBe("2.0.0");
  });

  it("renders one PR line in unrl changelog shape", () => {
    const text = renderSection(
      "0.3.0",
      [
        {
          group: "Added",
          title: "Install drivers",
          number: 2,
          author: "alice",
          breaking: false,
        },
      ],
      "2026-12-17"
    );
    expect(text).toContain("## 0.3.0 — 2026-12-17");
    expect(text).toContain("### Added");
    expect(text).toContain("[#2]");
    expect(text).toContain("@alice");
    expect(text).not.toContain("## [0.3.0]");
  });

  it("drops empty Unreleased and keeps leftover bullets", () => {
    const changelog = `# Changelog\n\n## Unreleased\n\n### Added\n\n- leftover item\n\n## 0.4.0 — 2026-12-17\n\n### Added\n\n- old\n`;
    const generated = `## 0.4.1 — 2026-12-18\n\n### Fixed\n\n- a fix\n`;
    const next = spliceChangelog(changelog, generated);
    expect(next).toContain("## 0.4.1 — 2026-12-18");
    expect(next).toContain("- leftover item");
    expect(next).toContain("- a fix");
    expect(next).not.toMatch(/^## Unreleased/m);
    expect(next).toContain("## 0.4.0 — 2026-12-17");
  });

  it("readLeftoverUnreleased keeps body when Unreleased is last and contains z", () => {
    const changelog = `# Changelog\n\n## Unreleased\n\n### Added\n\n- zero-copy zigzag\n`;
    expect(readLeftoverUnreleased(changelog)).toBe(
      "### Added\n\n- zero-copy zigzag"
    );
  });

  it("readLeftoverUnreleased does not stop at z before the next ## section", () => {
    const changelog = `# Changelog\n\n## Unreleased\n\n### Added\n\n- zero-copy zigzag\n\n## 0.4.0 — 2026-12-17\n\n- old\n`;
    expect(readLeftoverUnreleased(changelog)).toBe(
      "### Added\n\n- zero-copy zigzag"
    );
  });

  it("preserves indented sub-bullets and wrapped continuation lines", () => {
    const leftover = `### Added\n\n- parent item\n  wrapped continuation\n  - nested child\n    nested wrap\n`;
    const generated = `## 0.4.1 — 2026-12-18\n\n### Fixed\n\n- a fix\n`;
    const merged = mergeUnreleased(generated, leftover);
    expect(merged).toContain("- a fix");
    expect(merged).toContain("- parent item\n  wrapped continuation\n  - nested child\n    nested wrap");
    const changelog = `# Changelog\n\n## Unreleased\n\n${leftover}\n## 0.4.0 — 2026-12-17\n\n- old\n`;
    const next = spliceChangelog(changelog, generated);
    expect(next).toContain("  - nested child");
    expect(next).toContain("  wrapped continuation");
  });

  it("fails loudly on non-bullet Unreleased prose", () => {
    expect(() =>
      mergeUnreleased(
        "## 0.4.1 — 2026-12-18\n\n### Fixed\n\n- a fix\n",
        "### Added\n\nthis paragraph is not a bullet\n"
      )
    ).toThrow(/cannot be merged.*this paragraph is not a bullet/);
  });

  it("normalizes * and + Unreleased bullets to - ", () => {
    const leftover = `### Added\n\n* star item\n+ plus item\n`;
    const generated = `## 0.4.1 — 2026-12-18\n\n### Fixed\n\n- a fix\n`;
    const merged = mergeUnreleased(generated, leftover);
    expect(merged).toContain("- star item");
    expect(merged).toContain("- plus item");
    expect(merged).not.toMatch(/^\* /m);
    expect(merged).not.toMatch(/^\+ /m);
  });

  it("preserves blank lines inside multi-line bullets", () => {
    const leftover = `### Added\n\n- parent item\n\n  wrapped after blank\n  - nested child\n`;
    const generated = `## 0.4.1 — 2026-12-18\n\n### Fixed\n\n- a fix\n`;
    const merged = mergeUnreleased(generated, leftover);
    expect(merged).toContain(
      "- parent item\n\n  wrapped after blank\n  - nested child"
    );
  });

  it("validateLeftoverUnreleased fails on prose and --dry-run matches before mutation", () => {
    const changelog = `# Changelog\n\n## Unreleased\n\n### Added\n\nbad prose line\n`;
    expect(() => validateLeftoverUnreleased(changelog)).toThrow(
      /cannot be merged.*bad prose line/
    );
    const root = join(tmpdir(), "unrl-validate-");
    const dir = mkdtempSync(root);
    writeFileSync(join(dir, "CHANGELOG.md"), changelog);
    const cli = spawnSync(
      process.execPath,
      [join(process.cwd(), "scripts/release-notes.mjs"), "--validate-unreleased"],
      { cwd: dir, encoding: "utf8" }
    );
    expect(cli.status).not.toBe(0);
    expect(cli.stderr).toMatch(/cannot be merged.*bad prose line/);

    const repo = initRepo();
    mkdirSync(join(repo, "scripts"));
    copyFileSync(
      join(process.cwd(), "scripts/prepare-release.sh"),
      join(repo, "scripts/prepare-release.sh")
    );
    copyFileSync(
      join(process.cwd(), "scripts/release-notes.mjs"),
      join(repo, "scripts/release-notes.mjs")
    );
    writeFileSync(join(repo, "CHANGELOG.md"), changelog);
    writeFileSync(
      join(repo, "package.json"),
      JSON.stringify({ name: "unrl-fixture", version: "0.1.0" })
    );
    writeFileSync(join(repo, "package-lock.json"), "{}\n");
    git(repo, ["add", "CHANGELOG.md", "package.json", "package-lock.json"]);
    git(repo, ["commit", "-m", "init"]);
    git(repo, ["tag", "-a", "v0.1.0", "-m", "v0.1.0"]);
    git(repo, ["remote", "add", "origin", repo]);
    const pkgBefore = readFileSync(join(repo, "package.json"), "utf8");
    const dry = spawnSync("bash", ["scripts/prepare-release.sh", "--dry-run"], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        DRY_RUN: "1",
        INPUT_VERSION: "0.1.1",
        GITHUB_REPOSITORY: "",
        GITHUB_OUTPUT: "",
      },
    });
    expect(dry.status).not.toBe(0);
    expect(`${dry.stderr}${dry.stdout}`).toMatch(/cannot be merged.*bad prose line/);
    expect(readFileSync(join(repo, "package.json"), "utf8")).toBe(pkgBefore);
  });
});

describe("range", () => {
  let preview: string | undefined;

  afterEach(() => {
    if (preview !== undefined) process.env.PREVIEW_PR_NUMBER = preview;
    else delete process.env.PREVIEW_PR_NUMBER;
  });

  it("tag on first parent excludes reachable PR", async () => {
    preview = process.env.PREVIEW_PR_NUMBER;
    delete process.env.PREVIEW_PR_NUMBER;
    const repo = initRepo();
    git(repo, ["commit", "--allow-empty", "-m", "feat: root (#1)"], "2026-01-01T00:00:00+00:00");
    git(repo, ["tag", "-a", "v0.2.0", "-m", "v0.2.0"]);
    git(repo, ["commit", "--allow-empty", "-m", "feat: later (#2)"], "2026-02-01T00:00:00+00:00");
    const prs = fakePrs({
      1: {
        title: "feat: root",
        author: "a",
        body: "",
        merged_at: "2026-01-01T00:00:00Z",
      },
      2: {
        title: "feat: later",
        author: "a",
        body: "",
        merged_at: "2026-02-01T00:00:00Z",
      },
    });
    const entries = await collectEntries("HEAD", repo, prs);
    expect(entries.map((e) => e.number)).toEqual([2]);
    expect(WARNINGS).toEqual([]);
  });

  it("side tag date fallback excludes earlier PR", async () => {
    preview = process.env.PREVIEW_PR_NUMBER;
    delete process.env.PREVIEW_PR_NUMBER;
    const repo = initRepo();
    git(repo, ["commit", "--allow-empty", "-m", "base"], "2026-10-26T00:00:00+00:00");
    git(repo, ["checkout", "-b", "release"]);
    git(
      repo,
      ["commit", "--allow-empty", "-m", "chore(release): ship 0.2.0"],
      "2026-10-26T08:57:09+00:00"
    );
    git(repo, ["tag", "-a", "v0.2.0", "-m", "v0.2.0"]);
    git(repo, ["checkout", "main"]);
    git(
      repo,
      [
        "commit",
        "--allow-empty",
        "-m",
        "feat: Install drivers through Windows Update COM (#1)",
      ],
      "2026-10-26T08:52:13+00:00"
    );
    git(
      repo,
      [
        "merge",
        "--no-ff",
        "--no-edit",
        "release",
        "-m",
        "chore(release): bring 0.2.0 onto main",
      ],
      "2026-10-26T09:00:00+00:00"
    );
    git(
      repo,
      ["commit", "--allow-empty", "-m", "feat: later work (#3)"],
      "2026-12-05T00:00:00+00:00"
    );
    expect(gitOk(["merge-base", "--is-ancestor", "v0.2.0", "HEAD"], repo)).toBe(
      true
    );
    expect(tagOnFirstParent("v0.2.0", "HEAD", repo)).toBe(false);
    const prs = fakePrs({
      1: {
        title: "Install drivers through Windows Update COM",
        author: "maskarajr",
        body: "",
        merged_at: "2026-10-26T08:52:13Z",
      },
      3: {
        title: "feat: later work",
        author: "maskarajr",
        body: "",
        merged_at: "2026-12-05T00:00:00Z",
      },
    });
    const entries = await collectEntries("HEAD", repo, prs);
    expect(entries.map((e) => e.number)).toEqual([3]);
    expect(WARNINGS.some((w) => w.includes("not on its first-parent"))).toBe(
      true
    );
  });

  it("excludes PR reachable from tag", async () => {
    preview = process.env.PREVIEW_PR_NUMBER;
    delete process.env.PREVIEW_PR_NUMBER;
    const repo = initRepo();
    git(repo, ["commit", "--allow-empty", "-m", "feat: old (#1)"], "2026-01-01T00:00:00+00:00");
    git(repo, ["tag", "v0.1.0"]);
    git(repo, ["commit", "--allow-empty", "-m", "feat: new (#2)"], "2026-03-01T00:00:00+00:00");
    git(repo, ["tag", "v0.2.0"]);
    git(repo, ["commit", "--allow-empty", "-m", "feat: after (#4)"], "2026-04-01T00:00:00+00:00");
    const prs = fakePrs({
      1: {
        title: "feat: old",
        author: "a",
        body: "",
        merged_at: "2026-01-01T00:00:00Z",
      },
      2: {
        title: "feat: new",
        author: "a",
        body: "",
        merged_at: "2026-03-01T00:00:00Z",
      },
      4: {
        title: "feat: after",
        author: "a",
        body: "",
        merged_at: "2026-04-01T00:00:00Z",
      },
    });
    const entries = await collectEntries("HEAD", repo, prs);
    expect(entries.map((e) => e.number)).toEqual([4]);
    expect(previousTag("HEAD", repo)).toBe("v0.2.0");
  });

  it("parses ISO Z", () => {
    const dt = parseIso("2026-10-26T08:52:13Z");
    expect(dt.toISOString()).toBe("2026-10-26T08:52:13.000Z");
  });
});

describe("supersede filter", () => {
  it("closes only same-repo lower-version chore/release-v* PRs", async () => {
    const { supersededPrNumbers } = await import(
      "./filter-superseded-release-prs.mjs"
    );
    expect(
      supersededPrNumbers(
        [
          {
            number: 1,
            headRefName: "chore/release-v0.3.0",
            isCrossRepository: false,
          },
          {
            number: 2,
            headRefName: "chore/release-v0.5.0",
            isCrossRepository: false,
          },
          {
            number: 3,
            headRefName: "chore/release-v0.4.0",
            isCrossRepository: true,
          },
          {
            number: 4,
            headRefName: "feat/other",
            isCrossRepository: false,
          },
        ],
        "0.4.1"
      )
    ).toEqual(["1"]);
  });
});
