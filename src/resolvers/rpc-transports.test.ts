import { afterEach, describe, expect, it, vi } from "vitest";
import { http } from "viem";
import { ENSResolver } from "./ens";
import { BaseNamesResolver } from "./basenames";
import { UnstoppableResolver } from "./unstoppable";

vi.mock("viem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("viem")>();
  return {
    ...actual,
    http: vi.fn((...args: Parameters<typeof actual.http>) => actual.http(...args)),
  };
});

const httpMock = vi.mocked(http);

afterEach(() => {
  httpMock.mockClear();
});

describe("ENSResolver RPC", () => {
  it("passes ethereum URL to viem http", () => {
    new ENSResolver("https://eth.example");
    expect(httpMock).toHaveBeenCalledTimes(1);
    expect(httpMock).toHaveBeenCalledWith("https://eth.example");
  });

  it("uses default http() when ethereum URL is unset", () => {
    new ENSResolver();
    expect(httpMock).toHaveBeenCalledTimes(1);
    expect(httpMock.mock.calls[0]).toEqual([]);
  });
});

describe("BaseNamesResolver RPC", () => {
  it("uses ethereum for L1 and base for L2", () => {
    new BaseNamesResolver("https://eth.example", "https://base.example");
    expect(httpMock).toHaveBeenNthCalledWith(1, "https://eth.example");
    expect(httpMock).toHaveBeenNthCalledWith(2, "https://base.example");
  });

  it("defaults both clients when URLs are unset", () => {
    new BaseNamesResolver();
    expect(httpMock.mock.calls[0]).toEqual([]);
    expect(httpMock.mock.calls[1]).toEqual([]);
  });
});

describe("UnstoppableResolver RPC", () => {
  it("uses polygon then ethereum", () => {
    new UnstoppableResolver(
      undefined,
      "https://eth.example",
      "https://polygon.example"
    );
    expect(httpMock).toHaveBeenNthCalledWith(1, "https://polygon.example");
    expect(httpMock).toHaveBeenNthCalledWith(2, "https://eth.example");
  });

  it("defaults both clients when URLs are unset", () => {
    new UnstoppableResolver();
    expect(httpMock.mock.calls[0]).toEqual([]);
    expect(httpMock.mock.calls[1]).toEqual([]);
  });
});
