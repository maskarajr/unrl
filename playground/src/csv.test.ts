import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";

describe("csvCell", () => {
  it("passes through plain values", () => {
    expect(csvCell("vitalik.eth")).toBe("vitalik.eth");
    expect(csvCell("")).toBe("");
  });

  it("quotes commas, quotes, and newlines (RFC 4180)", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell("line\r\nbreak")).toBe('"line\r\nbreak"');
  });

  it("prefixes formula-like cells with a single quote", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@sum")).toBe("'@sum");
  });

  it("guards formulas after a leading tab, CR, LF, or space", () => {
    expect(csvCell("\t=HYPERLINK(\"x\")")).toBe(`"'\t=HYPERLINK(""x"")"`);
    expect(csvCell("\r=1+1")).toBe(`"'\r=1+1"`);
    expect(csvCell("\n=1+1")).toBe(`"'\n=1+1"`);
    expect(csvCell(" =1+1")).toBe("' =1+1");
  });

  it("guards then quotes when both apply", () => {
    expect(csvCell("=1,2")).toBe(`"'=1,2"`);
  });
});

describe("toCsv", () => {
  it("emits a header, CRLF rows, and a trailing newline", () => {
    const csv = toCsv([
      {
        name: "vitalik.eth",
        address: "0xabc",
        resolver: "ens",
        status: "ok",
      },
      {
        name: "nope.eth",
        address: "",
        resolver: "",
        status: "not found",
      },
    ]);
    expect(csv).toBe(
      "name,address,resolver,status\r\n" +
        "vitalik.eth,0xabc,ens,ok\r\n" +
        "nope.eth,,,not found\r\n",
    );
  });
});
