import { describe, expect, it } from "vitest";
import { asksToApproveAll } from "./attachments";

describe("asksToApproveAll", () => {
  it("spots approve-all phrasing", () => {
    for (const t of [
      "nginx'i kur, hepsini onayla",
      "Her şeyi onayla ve devam et",
      "herşeyi onayla",
      "onay sormadan yap",
      "sormadan uygula lütfen",
      "approve all",
      "HEPSİNİ ONAYLA",
      "ONAYSIZ UYGULA",
    ])
      expect(asksToApproveAll(t), t).toBe(true);
  });
  it("does not fire on ordinary requests", () => {
    for (const t of ["nginx durumunu göster", "onay kartı neden çıktı?", "hepsini listele"])
      expect(asksToApproveAll(t), t).toBe(false);
  });
});
