import { beforeEach, describe, expect, it } from "vitest";
import { useAi } from "./ai";
import type { StepView } from "@/types";

const step = (status: StepView["status"]): StepView => ({
  id: "s1",
  tool: "execute_command",
  title: "Komut çalıştır",
  preview: "ls",
  risk: "readOnly",
  reasons: [],
  status,
  decision: "auto",
  result: null,
});

describe("ai store", () => {
  beforeEach(() => useAi.getState().setConversation("c1", []));

  it("upserts steps by id instead of duplicating", () => {
    const { apply } = useAi.getState();
    apply({ conversationId: "c1", type: "step", step: step("running") });
    apply({ conversationId: "c1", type: "step", step: step("done") });
    const items = useAi.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "step", step: { status: "done" } });
  });

  it("ignores events from other conversations", () => {
    useAi.getState().apply({ conversationId: "other", type: "text", text: "x" });
    expect(useAi.getState().items).toHaveLength(0);
  });

  it("tracks running state across a turn", () => {
    const { apply } = useAi.getState();
    apply({ conversationId: "c1", type: "turnStarted" });
    expect(useAi.getState().running).toBe(true);
    apply({ conversationId: "c1", type: "text", text: "Bitti." });
    apply({ conversationId: "c1", type: "turnFinished", status: "done" });
    expect(useAi.getState().running).toBe(false);
    expect(useAi.getState().items.at(-1)).toEqual({ kind: "assistant", text: "Bitti." });
  });
});
