import { useAi } from "@/stores/ai";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import { sessions } from "./session";
import { useTerm } from "./termStore";
import { downloadText, stamp } from "./util";

export function activeSession() {
  return sessions.get(useTerm.getState().activePane);
}

export function newTab(serverId: string) {
  const s = sessions.create(serverId);
  useTerm.getState().addTab({ id: crypto.randomUUID(), serverId, panes: [s.key] });
  return s;
}

export function closeTab(id: string) {
  const tab = useTerm.getState().tabs.find((t) => t.id === id);
  tab?.panes.forEach((k) => sessions.dispose(k));
  useTerm.getState().removeTab(id);
}

export function splitTab(id: string) {
  const tab = useTerm.getState().tabs.find((t) => t.id === id);
  if (!tab || tab.panes.length >= 2) return;
  const s = sessions.create(tab.serverId);
  useTerm.getState().addPane(id, s.key);
}

export function closePane(tabId: string, key: string) {
  const tab = useTerm.getState().tabs.find((t) => t.id === tabId);
  if (!tab) return;
  if (tab.panes.length <= 1) return closeTab(tabId);
  sessions.dispose(key);
  useTerm.getState().removePane(tabId, key);
}

/** Insert text into the active terminal without Enter (`run` presses Enter too). */
export function insertActive(text: string, run = false): boolean {
  const s = activeSession();
  if (!s) return false;
  if (run) s.run(text);
  else s.insert(text);
  s.focus();
  return true;
}

export async function exportActive(serverName: string) {
  const s = activeSession();
  if (!s) return;
  const text = s.bufferText();
  if (!text) return toast.info("Dışa aktarılacak çıktı yok");
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* clipboard unavailable; download still works */
  }
  downloadText(`terminal-${serverName.replace(/[^\w.-]+/g, "_")}-${stamp()}.txt`, text);
  toast.ok("Çıktı dışa aktarıldı", "Panoya kopyalandı ve dosya olarak indirildi.");
}

export function askAiActive(serverName: string) {
  const s = activeSession();
  if (!s) return;
  const sel = s.term.getSelection().trim();
  const content = sel || s.bufferText(200);
  if (!content) return toast.info("Gönderilecek terminal çıktısı yok");
  useAi.getState().setAttachment({
    source: { kind: "page", page: "terminal" },
    label: sel ? `Terminal seçimi · ${serverName}` : `Terminal (son 200 satır) · ${serverName}`,
    content,
  });
  useUi.getState().setAiOpen(true);
}
