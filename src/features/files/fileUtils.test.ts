import { describe, expect, it } from "vitest";
import { isBackupFile } from "./fileUtils";

describe("isBackupFile", () => {
  it("matches DUI save backups and partial transfers", () => {
    expect(isBackupFile("nginx.conf.dui-bak-20261212153000")).toBe(true);
    expect(isBackupFile("big.iso.a1b2c3d4e5f6.dui-part")).toBe(true);
  });
  it("leaves other files alone", () => {
    expect(isBackupFile("nginx.conf")).toBe(false);
    expect(isBackupFile("nginx.conf.bak")).toBe(false);
    expect(isBackupFile("x.dui-bak-notes.txt")).toBe(false);
  });
});
