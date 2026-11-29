import { describe, expect, it } from "vitest";
import { classifyPublishFailure } from "./npm-publish-error.mjs";
import { handlePublishResult } from "./npm-publish.mjs";

describe("classifyPublishFailure", () => {
  it("E409 staged version is already-published", () => {
    const text = `npm error code E409
npm error 409 Conflict - PUT https://registry.npmjs.org/@maskarajr%2funrl - Cannot publish over previously staged version "0.2.0".`;
    expect(classifyPublishFailure(1, text)).toBe("already-published");
  });

  it("E403 previously published is already-published", () => {
    const text = `npm ERR! code E403
npm ERR! 403 403 Forbidden - PUT https://registry.npmjs.org/@maskarajr%2funrl - cannot publish over the previously published version 0.2.0`;
    expect(classifyPublishFailure(1, text)).toBe("already-published");
  });

  it("You cannot publish over the previously published versions is already-published", () => {
    expect(
      classifyPublishFailure(
        1,
        "npm ERR! You cannot publish over the previously published versions."
      )
    ).toBe("already-published");
  });

  it("GitHub Packages 409 version already exists is already-published", () => {
    expect(
      classifyPublishFailure(
        1,
        "npm error code E409\nnpm error 409 Conflict - version already exists"
      )
    ).toBe("already-published");
  });

  it("E401 is fail", () => {
    expect(
      classifyPublishFailure(1, "npm error code E401\nnpm error 401 Unauthorized")
    ).toBe("fail");
  });

  it("other errors are fail", () => {
    expect(classifyPublishFailure(1, "npm error code E500\nregistry down")).toBe(
      "fail"
    );
  });
});

describe("handlePublishResult", () => {
  it("E409 staged with matching npm view is success", () => {
    const result = handlePublishResult(
      {
        status: 1,
        stderr: `npm error code E409
npm error Cannot publish over previously staged version "0.2.0".`,
        stdout: "",
      },
      () => ({ status: 0, stdout: "0.2.0\n", stderr: "" })
    );
    expect(result.ok).toBe(true);
  });

  it("E409 staged with view E404 is still success", () => {
    const result = handlePublishResult(
      {
        status: 1,
        stderr: `npm error code E409
npm error Cannot publish over previously staged version "0.2.0".`,
        stdout: "",
      },
      () => ({ status: 1, stdout: "", stderr: "npm error code E404" })
    );
    expect(result.ok).toBe(true);
  });

  it("other publish errors stay fail without treating as published", () => {
    const result = handlePublishResult(
      { status: 1, stderr: "npm error code E500", stdout: "" },
      () => ({ status: 0, stdout: "0.2.0\n", stderr: "" })
    );
    expect(result.ok).toBe(false);
  });
});
