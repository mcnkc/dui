import { call } from "@/lib/ipc";
import type { AiUsage, AttachmentRef, Conversation, StepBackup, TranscriptItem } from "@/types";

export const aiApi = {
  status: () => call<{ configured: boolean }>("ai_status"),
  setKey: (key: string) => call<string>("ai_set_key", { key }),
  test: () => call<string>("ai_test"),
  send: (
    conversationId: string | null,
    serverId: string,
    text: string,
    context: string | null,
    extra: { attachments: AttachmentRef[]; approveAll: boolean; uiContext: string },
  ) => call<string>("ai_send", { conversationId, serverId, text, context, extra }),
  usage: (conversationId: string) => call<AiUsage | null>("ai_usage", { conversationId }),
  cancel: (conversationId: string) => call<void>("ai_cancel", { conversationId }),
  respond: (stepId: string, approve: boolean, confirmation?: string) =>
    call<void>("ai_respond", { stepId, approval: { approve, confirmation: confirmation ?? null } }),
  conversations: () => call<Conversation[]>("ai_conversations"),
  transcript: (conversationId: string) => call<TranscriptItem[]>("ai_transcript", { conversationId }),
  remove: (conversationId: string) => call<void>("ai_conversation_delete", { conversationId }),
  running: (conversationId: string) => call<boolean>("ai_running", { conversationId }),
  /** Undo an AI file change. Fails with kind "conflict" when the file changed since; `force` overrides. */
  undo: (backupId: string, force: boolean) => call<StepBackup>("ai_undo", { backupId, force }),
  notes: (serverId: string) => call<string>("ai_notes_get", { serverId }),
  setNotes: (serverId: string, content: string) => call<string>("ai_notes_set", { serverId, content }),
};
