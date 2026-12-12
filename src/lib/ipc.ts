import { invoke } from "@tauri-apps/api/core";
import type { AppErrorPayload, ErrorKind, HostKeyInfo } from "@/types";

/** Error thrown for any failed backend command. */
export class AppError extends Error {
  readonly kind: ErrorKind;
  readonly data: HostKeyInfo | null;
  constructor(p: AppErrorPayload) {
    super(p.message);
    this.kind = p.kind;
    this.data = p.data;
  }
}

function isPayload(e: unknown): e is AppErrorPayload {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Typed wrapper around Tauri `invoke` that normalizes errors into `AppError`. */
export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri) {
    throw new AppError({
      kind: "unsupported",
      message: "DUI masaüstü çalışma zamanı bulunamadı. Uygulamayı `npm run tauri dev` ile başlatın.",
      data: null,
    });
  }
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    if (isPayload(e)) throw new AppError(e);
    throw new AppError({ kind: "internal", message: String(e), data: null });
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
