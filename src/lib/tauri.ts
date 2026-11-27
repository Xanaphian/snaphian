// Tauri köprüsü. Uygulama tarayıcıda (vite dev / ekran görüntüsü) açılırsa
// sahte verilerle çalışır, böylece arayüz Tauri olmadan da denenebilir.
import { invoke as tauriInvoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type MockHandler = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
let mockHandler: MockHandler | null = null;
export function setMock(h: MockHandler) {
  mockHandler = h;
}

export async function invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) return tauriInvoke<T>(cmd, args);
  if (mockHandler) return mockHandler(cmd, args) as Promise<T>;
  throw new Error(`tauri_unavailable: ${cmd}`);
}

const mockListeners = new Map<string, Set<(payload: any) => void>>();
export function mockEmit(event: string, payload: unknown) {
  mockListeners.get(event)?.forEach((f) => f(payload));
}

export async function listen<T>(event: string, fn: (payload: T) => void): Promise<UnlistenFn> {
  if (isTauri) return tauriListen<T>(event, (e) => fn(e.payload));
  const set = mockListeners.get(event) ?? new Set();
  set.add(fn);
  mockListeners.set(event, set);
  return () => set.delete(fn);
}

export function fileSrc(path: string): string {
  if (isTauri) return convertFileSrc(path);
  return path;
}

export async function openUrl(url: string) {
  if (isTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}

export function logLine(line: string) {
  if (isTauri) tauriInvoke("log_line", { line }).catch(() => {});
  else console.log("[dalga]", line);
}
