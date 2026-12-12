import { describe, expect, it } from "vitest";
import { bytes, duration, maskHost, percent } from "./format";

describe("format", () => {
  it("masks IPv4 like the design", () => {
    expect(maskHost("30.12.40.101")).toBe("30.**.**.101");
  });
  it("formats bytes", () => {
    expect(bytes(0)).toBe("0 B");
    expect(bytes(1536)).toBe("1,5 KB");
    expect(bytes(null)).toBe("—");
  });
  it("formats durations", () => {
    expect(duration(50)).toBe("50sn");
    expect(duration(14 * 86400 + 3 * 3600)).toBe("14g 3sa");
  });
  it("formats percent", () => {
    expect(percent(23.4)).toBe("%23");
  });
});
