import { create } from "zustand";
import type { AiEvent, AiUsage, AttachmentRef, AttachmentSource, StepView, TranscriptItem } from "@/types";

export interface AiAttachment {
  label: string;
  content: string;
  /** where it came from; the chip on the message links back there */
  source?: AttachmentSource;
}

const MAX_ATTACHMENTS = 5;

interface AiState {
  /** Current chat. A new chat gets its id when its first message is sent. */
  conversationId: string | null;
  items: TranscriptItem[];
  running: boolean;
  thinking: boolean;
  error: string | null;
  /** attachments waiting in the composer for the next message */
  attachments: AiAttachment[];
  draft: string;
  usage: AiUsage | null;
  /** Index in `items` of the assistant message that is still streaming. */
  streamIdx: number | null;
  setConversation: (id: string | null, items: TranscriptItem[]) => void;
  addUser: (text: string, attachments?: AttachmentRef[], approveAll?: boolean) => void;
  apply: (e: AiEvent) => void;
  setRunning: (r: boolean) => void;
  /** Add an attachment (same label replaces); null clears all. */
  setAttachment: (a: AiAttachment | null) => void;
  removeAttachment: (index: number) => void;
  setDraft: (d: string) => void;
  setUsage: (u: AiUsage | null) => void;
  /** Replace a step (e.g. after an undo changed its backup state). */
  updateStep: (step: StepView) => void;
}

function upsertStep(items: TranscriptItem[], step: StepView): TranscriptItem[] {
  const i = items.findIndex((x) => x.kind === "step" && x.step.id === step.id);
  if (i === -1) return [...items, { kind: "step", step }];
  const next = items.slice();
  next[i] = { kind: "step", step };
  return next;
}

export const useAi = create<AiState>((set) => ({
  conversationId: null,
  items: [],
  running: false,
  thinking: false,
  error: null,
  attachments: [],
  draft: "",
  usage: null,
  streamIdx: null,
  // Switching chats drops everything tied to the old one, attachments included: chats
  // never share context.
  setConversation: (conversationId, items) =>
    set({
      conversationId,
      items,
      error: null,
      running: false,
      thinking: false,
      streamIdx: null,
      usage: null,
      attachments: [],
    }),
  addUser: (text, attachments, approveAll) =>
    set((s) => ({ items: [...s.items, { kind: "user", text, attachments, approveAll }], error: null })),
  setRunning: (running) => set({ running }),
  setAttachment: (a) =>
    set((s) => {
      if (!a) return { attachments: [] };
      const rest = s.attachments.filter((x) => x.label !== a.label);
      return { attachments: [...rest, a].slice(-MAX_ATTACHMENTS) };
    }),
  removeAttachment: (index) => set((s) => ({ attachments: s.attachments.filter((_, i) => i !== index) })),
  setDraft: (draft) => set({ draft }),
  setUsage: (usage) => set({ usage }),
  updateStep: (step) => set((s) => ({ items: upsertStep(s.items, step) })),
  apply: (e) =>
    set((s) => {
      // Events of any other chat (e.g. one still running after "new chat") are ignored.
      if (!s.conversationId || e.conversationId !== s.conversationId) return s;
      switch (e.type) {
        case "turnStarted":
          return { running: true, thinking: true, error: null };
        case "thinking":
          return { thinking: true, streamIdx: null };
        case "textDelta": {
          const cur = s.streamIdx === null ? undefined : s.items[s.streamIdx];
          if (cur?.kind === "assistant") {
            const items = s.items.slice();
            items[s.streamIdx as number] = { kind: "assistant", text: cur.text + e.text };
            return { items, thinking: false };
          }
          return {
            items: [...s.items, { kind: "assistant", text: e.text }],
            streamIdx: s.items.length,
            thinking: false,
          };
        }
        case "text": {
          const cur = s.streamIdx === null ? undefined : s.items[s.streamIdx];
          // The final text replaces the streamed one (same content, assembled by the backend).
          if (cur?.kind === "assistant") {
            const items = s.items.slice();
            items[s.streamIdx as number] = { kind: "assistant", text: e.text, model: e.model };
            return { items, streamIdx: null, thinking: false };
          }
          return {
            items: [...s.items, { kind: "assistant", text: e.text, model: e.model }],
            streamIdx: null,
            thinking: false,
          };
        }
        case "plan":
          return {
            items: [...s.items, { kind: "plan", title: e.title, steps: e.steps }],
            thinking: false,
            streamIdx: null,
          };
        case "step":
          return { items: upsertStep(s.items, e.step), thinking: false, streamIdx: null };
        case "usage":
          return { usage: e.usage };
        case "error":
          return { error: e.message, thinking: false, streamIdx: null };
        case "turnFinished":
          return { running: false, thinking: false, streamIdx: null };
        default:
          return s;
      }
    }),
}));
