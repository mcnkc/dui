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

  it("grows one assistant message from text deltas and finalizes it", () => {
    const { apply } = useAi.getState();
    apply({ conversationId: "c1", type: "turnStarted" });
    apply({ conversationId: "c1", type: "textDelta", text: "Mer" });
    apply({ conversationId: "c1", type: "textDelta", text: "haba" });
    expect(useAi.getState().items).toEqual([{ kind: "assistant", text: "Merhaba" }]);
    expect(useAi.getState().thinking).toBe(false);
    apply({ conversationId: "c1", type: "text", text: "Merhaba." });
    expect(useAi.getState().items).toEqual([{ kind: "assistant", text: "Merhaba." }]);
    expect(useAi.getState().streamIdx).toBeNull();
  });

  it("starts a new message for the next model turn", () => {
    const { apply } = useAi.getState();
    apply({ conversationId: "c1", type: "textDelta", text: "Bakıyorum." });
    apply({ conversationId: "c1", type: "text", text: "Bakıyorum." });
    apply({ conversationId: "c1", type: "step", step: step("done") });
    apply({ conversationId: "c1", type: "thinking" });
    apply({ conversationId: "c1", type: "textDelta", text: "Bitti" });
    const items = useAi.getState().items;
    expect(items).toHaveLength(3);
    expect(items[2]).toEqual({ kind: "assistant", text: "Bitti" });
  });

  it("updates a step's backup after undo", () => {
    const { apply, updateStep } = useAi.getState();
    apply({ conversationId: "c1", type: "step", step: step("done") });
    updateStep({
      ...step("done"),
      backup: { id: "b1", path: "/a", existed: true, available: false, skippedReason: null, restoredAt: "x" },
    });
    expect(useAi.getState().items[0]).toMatchObject({ step: { backup: { restoredAt: "x" } } });
  });
});

describe("chat isolation", () => {
  it("a new chat ignores events of the chat that is still running", () => {
    const { apply, setConversation } = useAi.getState();
    apply({ conversationId: "c1", type: "turnStarted" });
    setConversation(null, []);
    apply({ conversationId: "c1", type: "text", text: "eski sohbet" });
    apply({ conversationId: "c1", type: "turnStarted" });
    expect(useAi.getState().items).toHaveLength(0);
    expect(useAi.getState().conversationId).toBeNull();
    expect(useAi.getState().running).toBe(false);
  });

  it("switching chats clears pending attachments", () => {
    useAi.getState().setAttachment({ label: "/etc/hosts", content: "x" });
    useAi.getState().setConversation("c2", []);
    expect(useAi.getState().attachments).toEqual([]);
  });

  it("keeps several attachments, replacing one with the same label", () => {
    const { setAttachment } = useAi.getState();
    setAttachment({ label: "a", content: "1" });
    setAttachment({ label: "b", content: "2" });
    setAttachment({ label: "a", content: "3" });
    expect(useAi.getState().attachments.map((a) => a.content)).toEqual(["2", "3"]);
  });
});
