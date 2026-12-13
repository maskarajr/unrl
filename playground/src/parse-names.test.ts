import { describe, expect, it } from "vitest";
import { parseNames } from "./parse-names";

describe("parseNames", () => {
  it("splits on newlines, commas, and spaces, then trims", () => {
    expect(
      parseNames("vitalik.eth, nick.eth\ntoly.sol  brad.crypto"),
    ).toEqual({
      names: ["vitalik.eth", "nick.eth", "toly.sol", "brad.crypto"],
      truncated: false,
    });
  });

  it("drops empties and case-insensitive duplicates, keeping first spelling", () => {
    expect(parseNames("  Vitalik.eth ,\n, vitalik.ETH\n")).toEqual({
      names: ["Vitalik.eth"],
      truncated: false,
    });
  });

  it("caps unique names and flags truncation", () => {
    const raw = Array.from({ length: 5 }, (_, i) => `n${i}.eth`).join(" ");
    expect(parseNames(raw, 3)).toEqual({
      names: ["n0.eth", "n1.eth", "n2.eth"],
      truncated: true,
    });
    expect(parseNames("a.eth b.eth", 2)).toEqual({
      names: ["a.eth", "b.eth"],
      truncated: false,
    });
  });
});
