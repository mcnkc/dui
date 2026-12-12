import { create } from "zustand";
import type { AiEvent, StepView, TranscriptItem } from "@/types";

export interface AiAttachment {
  label: string;
  content: string;
}

interface AiState {
  conversationId: string | null;
  items: TranscriptItem[];
  running: boolean;
  thinking: boolean;
  error: string | null;
  attachment: AiAttachment | null;
  draft: string;
  setConversation: (id: string | null, items: TranscriptItem[]) => void;
  addUser: (text: string) => void;
  apply: (e: AiEvent) => void;
  setRunning: (r: boolean) => void;
  setAttachment: (a: AiAttachment | null) => void;
  setDraft: (d: string) => void;
}

function upsertStep(items: TranscriptItem[], step: StepView): TranscriptItem[] {
  const i = items.findIndex((x) => x.kind === "step" && x.step.id === step.id);
  if (i === -1) return [...items, { kind: "step", step }];
  const next = items.slice();
  next[i] = { kind: "step", step };
  return next;
}

export const useAi = create<AiState>((set, get) => ({
  conversationId: null,
  items: [],
  running: false,
  thinking: false,
  error: null,
  attachment: null,
  draft: "",
  setConversation: (conversationId, items) =>
    set({ conversationId, items, error: null, running: false, thinking: false }),
  addUser: (text) => set((s) => ({ items: [...s.items, { kind: "user", text }], error: null })),
  setRunning: (running) => set({ running }),
  setAttachment: (attachment) => set({ attachment }),
  setDraft: (draft) => set({ draft }),
  apply: (e) => {
    const cur = get().conversationId;
    if (cur && e.conversationId !== cur) return;
    switch (e.type) {
      case "turnStarted":
        set({ running: true, thinking: true, error: null, conversationId: e.conversationId });
        break;
      case "thinking":
        set({ thinking: true });
        break;
      case "text":
        set((s) => ({ items: [...s.items, { kind: "assistant", text: e.text }], thinking: false }));
        break;
      case "plan":
        set((s) => ({
          items: [...s.items, { kind: "plan", title: e.title, steps: e.steps }],
          thinking: false,
        }));
        break;
      case "step":
        set((s) => ({ items: upsertStep(s.items, e.step), thinking: false }));
        break;
      case "error":
        set({ error: e.message, thinking: false });
        break;
      case "turnFinished":
        set({ running: false, thinking: false });
        break;
    }
  },
}));
