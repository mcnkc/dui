import { describe, expect, it } from "vitest";
import type { Deployment, DeploymentRelease } from "@/types";
import { planSteps, previousRelease, RELEASE_RE, rollbackPlan } from "./pipeline";

const base: Deployment = {
  id: "d",
  serverId: "s",
  name: "api",
  repoUrl: "git@github.com:acme/api.git",
  branch: "main",
  directory: "/srv/api",
  installCmd: "npm ci",
  buildCmd: "npm run build",
  pm2Name: "api",
  env: { A: "1" },
  healthUrl: "http://localhost:3000/health",
  keepReleases: 3,
  layout: "releases",
  createdAt: "",
  updatedAt: "",
};

const rel = (name: string, active = false): DeploymentRelease => ({
  name,
  commit: name.slice(17),
  createdAt: "",
  active,
});

describe("deployment pipeline", () => {
  it("release layout runs PM2 from current and builds inside the release", () => {
    const steps = planSteps(base);
    expect(steps.map((s) => s.label)).toEqual([
      "Depoyu güncelle",
      "Sürümü oluştur",
      "Paylaşılan dosyaları bağla",
      "Bağımlılıkları kur",
      "Derle",
      "Sürümü etkinleştir",
      "PM2 ile yeniden yükle",
      "Sağlık kontrolü",
      "Eski sürümleri temizle",
    ]);
    const pm2 = steps.find((s) => s.label === "PM2 ile yeniden yükle")!;
    expect(pm2.commands.every((c) => c.includes("/srv/api/current"))).toBe(true);
    expect(steps.find((s) => s.label === "Derle")!.commands[0]).toContain("/srv/api/releases/");
    expect(rollbackPlan(base).map((s) => s.label)).toEqual([
      "Sürümü etkinleştir",
      "PM2 ile yeniden yükle",
      "Sağlık kontrolü",
    ]);
  });

  it("in-place layout keeps the legacy steps", () => {
    const labels = planSteps({ ...base, layout: "inplace" }).map((s) => s.label);
    expect(labels.slice(0, 2)).toEqual(["Depoyu klonla", "Değişiklikleri çek"]);
    expect(labels).not.toContain("Sürümü etkinleştir");
  });

  it("matches release names and picks the previous release", () => {
    expect(RELEASE_RE.test("20261212T101500Z-0123456")).toBe(true);
    expect(RELEASE_RE.test("20261212T101500Z-ABCDEF0")).toBe(false);
    expect(RELEASE_RE.test("../20261212T101500Z-0123456")).toBe(false);
    const list = [
      rel("20260301T000000Z-ccccccc"),
      rel("20260201T000000Z-bbbbbbb", true),
      rel("20260101T000000Z-aaaaaaa"),
    ];
    expect(previousRelease(list, "20260201T000000Z-bbbbbbb")?.name).toBe("20260101T000000Z-aaaaaaa");
    expect(previousRelease(list, "20260101T000000Z-aaaaaaa")).toBeNull();
    expect(previousRelease(list, null)?.name).toBe("20260301T000000Z-ccccccc");
    expect(previousRelease([], null)).toBeNull();
  });
});
