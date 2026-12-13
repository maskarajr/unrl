import { describe, expect, it } from "vitest";
import {
  BULK_CAP,
  appendBulkName,
  parseNames,
  shouldStartChipLookup,
} from "./parse-names";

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

describe("appendBulkName", () => {
  it("keeps names beyond the resolve cap when a chip is added", () => {
    const current = Array.from({ length: BULK_CAP + 2 }, (_, i) => `n${i}.eth`).join("\n");
    const next = appendBulkName(current, "vitalik.eth");
    const { names, truncated } = parseNames(next);
    expect(parseNames(next, Number.POSITIVE_INFINITY).names).toHaveLength(BULK_CAP + 3);
    expect(parseNames(next, Number.POSITIVE_INFINITY).names.at(-1)).toBe("vitalik.eth");
    expect(truncated).toBe(true);
    expect(names).toHaveLength(BULK_CAP);
  });

  it("does not duplicate an existing example", () => {
    expect(appendBulkName("vitalik.eth\nnick.eth", "Vitalik.eth")).toBe(
      "vitalik.eth\nnick.eth",
    );
  });
});

describe("shouldStartChipLookup", () => {
  it("blocks a chip click while a lookup is in flight", () => {
    expect(shouldStartChipLookup(true)).toBe(false);
    expect(shouldStartChipLookup(false)).toBe(true);
  });
});
