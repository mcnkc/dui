import { describe, expect, it } from "vitest";
import { describeSchedule, parseCron, serializeCron, validateCronText, validateEntry } from "./cron";

describe("cron", () => {
  it("describes common schedules", () => {
    expect(describeSchedule("*/5 * * * *")).toBe("her 5 dakikada");
    expect(describeSchedule("@reboot")).toBe("açılışta");
    expect(describeSchedule("30 3 * * *")).toBe("her gün 03:30");
    expect(describeSchedule("0 9 * * 1-5")).toBe("hafta içi her gün 09:00");
    expect(describeSchedule("1-10/2 * 3 * *")).toBeNull();
  });

  it("round-trips and toggles entries", () => {
    const text = "MAILTO=x\n# yorum\n*/5 * * * * /bin/a  --b\n#DUI-DISABLED @daily /bin/c\n";
    const lines = parseCron(text);
    expect(lines.map((l) => l.kind)).toEqual(["other", "other", "entry", "entry"]);
    expect(lines[3]).toMatchObject({ enabled: false, schedule: "@daily", command: "/bin/c" });
    expect(serializeCron(lines)).toBe(text);
  });

  it("validates", () => {
    expect(validateEntry("* * * *", "x")).not.toBeNull();
    expect(validateEntry("@reboot", "x")).toBeNull();
    expect(validateCronText("* * * * *\n")).toContain("1. satır");
    expect(validateCronText("A=b\n@hourly x\n")).toBeNull();
  });
});
