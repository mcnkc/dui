import { describe, expect, it } from "vitest";
import { formatTarget, parseTarget } from "./target";

describe("parseTarget", () => {
  it("parses common forms", () => {
    expect(parseTarget("root@203.0.113.10")).toEqual({ username: "root", host: "203.0.113.10", port: null });
    expect(parseTarget("deploy@web.local:2222")).toEqual({
      username: "deploy",
      host: "web.local",
      port: 2222,
    });
    expect(parseTarget("10.0.0.5")).toEqual({ username: null, host: "10.0.0.5", port: null });
    expect(parseTarget("[::1]:2200")).toEqual({ username: null, host: "::1", port: 2200 });
    expect(parseTarget("ssh -p 2022 -i ~/.ssh/k admin@h")).toEqual({
      username: "admin",
      host: "h",
      port: 2022,
    });
  });
  it("rejects invalid input", () => {
    expect(parseTarget("")).toBeNull();
    expect(parseTarget("a b")).toBeNull();
    expect(parseTarget("h:99999")).toBeNull();
    expect(parseTarget("h:abc")).toBeNull();
  });
  it("round-trips", () => {
    expect(formatTarget("root", "h", 22)).toBe("root@h");
    expect(formatTarget("u", "::1", 2200)).toBe("u@[::1]:2200");
  });
});
