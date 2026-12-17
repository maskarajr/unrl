import { describe, expect, it } from "vitest";
import {
  NPM_VIEW_RETRY_ATTEMPTS,
  NPM_VIEW_RETRY_DELAY_MS,
  assertReleaseTag,
  gateNeeds,
  resolveNpmjsExists,
} from "./release-gate.mjs";

function npmResult(status: number, blob: string, stdout = "") {
  return { status, stderr: blob, stdout };
}

describe("resolveNpmjsExists retry", () => {
  it("exports small retry constants that tests can set to 0", () => {
    expect(NPM_VIEW_RETRY_ATTEMPTS).toBe(3);
    expect(NPM_VIEW_RETRY_DELAY_MS).toBe(10_000);
  });

  it("E404 then found on retry is exists", () => {
    const calls: string[] = [];
    const sleepCalls: number[] = [];
    const run = () => {
      calls.push("view");
      if (calls.length === 1) {
        return npmResult(1, "npm error code E404\nnpm error 404 Not Found");
      }
      return npmResult(0, "", "0.2.0\n");
    };
    const exists = resolveNpmjsExists({
      run,
      spec: "@maskarajr/unrl@0.2.0",
      version: "0.2.0",
      attempts: 3,
      delayMs: 0,
      sleep: (ms) => {
        sleepCalls.push(ms);
      },
    });
    expect(exists).toBe(true);
    expect(calls).toHaveLength(2);
    expect(sleepCalls).toEqual([0]);
  });

  it("E404 with attempts 0 concludes missing after one try", () => {
    let n = 0;
    const exists = resolveNpmjsExists({
      run: () => {
        n += 1;
        return npmResult(1, "npm error code E404");
      },
      spec: "@maskarajr/unrl@0.2.0",
      version: "0.2.0",
      attempts: 0,
      delayMs: 0,
      sleep: () => {
        throw new Error("sleep should not run");
      },
    });
    expect(exists).toBe(false);
    expect(n).toBe(1);
  });

  it("E401 hard-fails without retry", () => {
    let n = 0;
    expect(() =>
      resolveNpmjsExists({
        run: () => {
          n += 1;
          return npmResult(1, "npm error code E401\nnpm error 401 Unauthorized");
        },
        spec: "@maskarajr/unrl@0.2.0",
        version: "0.2.0",
        attempts: 3,
        delayMs: 0,
        sleep: () => {
          throw new Error("sleep should not run");
        },
      })
    ).toThrow(/E401/);
    expect(n).toBe(1);
  });

  it("E403 hard-fails without retry", () => {
    expect(() =>
      resolveNpmjsExists({
        run: () => npmResult(1, "npm error code E403\nnpm error 403 Forbidden"),
        spec: "@maskarajr/unrl@0.2.0",
        version: "0.2.0",
        attempts: 3,
        delayMs: 0,
        sleep: () => {
          throw new Error("sleep should not run");
        },
      })
    ).toThrow(/E403/);
  });

  it("other errors hard-fail", () => {
    expect(() =>
      resolveNpmjsExists({
        run: () => npmResult(1, "npm error code E500\nregistry down"),
        spec: "@maskarajr/unrl@0.2.0",
        version: "0.2.0",
        attempts: 3,
        delayMs: 0,
        sleep: () => {
          throw new Error("sleep should not run");
        },
      })
    ).toThrow(/npm view npmjs failed/);
  });
});

describe("assertReleaseTag", () => {
  const changelog = `# Changelog\n\n## 0.4.0 — 2026-12-17\n\n### Added\n\n- notes\n`;

  it("accepts matching tag and changelog section", () => {
    expect(() => assertReleaseTag("v0.4.0", "0.4.0", changelog)).not.toThrow();
  });

  it("rejects tag / package.json mismatch", () => {
    expect(() => assertReleaseTag("v0.4.1", "0.4.0", changelog)).toThrow(
      /does not match package.json version 0.4.0/
    );
  });

  it("rejects missing changelog section", () => {
    expect(() => assertReleaseTag("v0.4.0", "0.4.0", "# Changelog\n")).toThrow(
      /no heading/
    );
  });

  it("rejects empty changelog section", () => {
    expect(() =>
      assertReleaseTag("v0.4.0", "0.4.0", "## 0.4.0 — 2026-12-17\n\n## 0.3.0 — x\n\n- y\n")
    ).toThrow(/empty/);
  });
});

describe("gateNeeds", () => {
  it("skip_all when npm, ghpkg, and release exist (tag already pushed)", () => {
    expect(
      gateNeeds({
        npm_exists: true,
        ghpkg_exists: true,
        ghpkg_checked: true,
        release_exists: true,
      })
    ).toEqual({
      need_release: false,
      need_npm: false,
      need_ghpkg: false,
      skip_all: true,
    });
  });

  it("does not skip when only the GitHub Release is missing", () => {
    expect(
      gateNeeds({
        npm_exists: true,
        ghpkg_exists: true,
        ghpkg_checked: true,
        release_exists: false,
      }).skip_all
    ).toBe(false);
  });
});
