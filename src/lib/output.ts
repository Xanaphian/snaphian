// Ses çıkış aygıtı seçimi (kulaklık, hoparlör…).
//
// Varsayılan "Sistem varsayılanı": hiçbir şey sabitlenmez, Windows'ta varsayılan aygıt
// değişince (kulaklık takılınca vb.) ses onu izler. Kullanıcı bir aygıt seçerse ses o
// aygıta gider; aygıt çıkarılırsa sessiz kalmak yerine varsayılana döner, geri takılınca
// yine seçilene geçer.
//
// İki ses yolu var:
// - Kaset ve librespot: WebView'deki AudioContext (setSinkId). Tarayıcı motoru aygıtları
//   kendi kimlikleriyle tanır; Windows'taki aygıtla adından eşleştirilir.
// - Soloist: Soloist sesi kendisi çalar. Bir aygıt seçiliyken (efekt kapalı olsa da)
//   yardımcı süreç Soloist'in sesini alıp seçilen aygıta çalar (soloistFx.ts).
import { createStore } from "./store";
import { invoke, isTauri, logLine } from "./tauri";
import { setSetting, settings } from "./settings";
import { setKasetSink } from "./kaset";
import { ui, type MenuItem } from "./ui";

export interface AudioOutput {
  id: string;
  name: string;
  default: boolean;
}

export const outputs = createStore<{ list: AudioOutput[] }>({ list: [] });

let labelsAllowed = false;
let refreshing: Promise<void> | null = null;
/** Okuma sürerken aygıt yine değişti: bitince bir kez daha oku. */
let again = false;

/** Windows'taki çıkış aygıtlarını yeniden oku. */
export function refreshOutputs(): Promise<void> {
  if (!isTauri) return Promise.resolve();
  if (refreshing) return (again = true), refreshing;
  refreshing = (async () => {
    try {
      const list = await invoke<AudioOutput[]>("audio_outputs");
      outputs.set({ list: list ?? [] });
    } catch (e) {
      logLine(`output: list failed: ${e}`);
    } finally {
      refreshing = null;
      if (again) {
        again = false;
        void refreshOutputs();
      }
    }
  })();
  return refreshing;
}

/** Seçilen aygıtın tarayıcı motorundaki kimliği ("" = varsayılan ya da bulunamadı). */
async function webSinkFor(name: string): Promise<string> {
  const md = navigator.mediaDevices;
  if (!md?.enumerateDevices) return "";
  const list = async () => (await md.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId !== "default" && d.deviceId !== "communications");
  let devs = await list();
  if (!devs.some((d) => d.label) && !labelsAllowed) {
    // Tarayıcı motoru aygıt adlarını yalnız izinle gösterir (mikrofon açılmaz).
    labelsAllowed = true;
    await invoke("audio_allow_labels", { origin: location.origin }).catch((e) => logLine(`output: labels: ${e}`));
    devs = await list();
  }
  const n = name.trim().toLocaleLowerCase();
  const hit = devs.find((d) => d.label.trim().toLocaleLowerCase() === n) ?? devs.find((d) => d.label && (d.label.toLocaleLowerCase().includes(n) || n.includes(d.label.toLocaleLowerCase())));
  if (!hit) logLine(`output: "${name}" not found in WebView (${devs.map((d) => d.label || "?").join(", ")})`);
  return hit?.deviceId ?? "";
}

let applySeq = 0;

/** Seçimi kaset/librespot yoluna uygula. Seçilen aygıt takılı değilse varsayılan. */
async function applyWeb() {
  const seq = ++applySeq;
  const { outputDevice } = settings.get();
  const dev = outputDevice ? outputs.get().list.find((o) => o.id === outputDevice) : undefined;
  const sink = dev ? await webSinkFor(dev.name).catch(() => "") : "";
  if (seq === applySeq) setKasetSink(sink);
}

/** Aygıt seç ("" = sistemin varsayılanı). */
export function setOutput(id: string) {
  const dev = outputs.get().list.find((o) => o.id === id);
  setSetting("outputDevice", id);
  setSetting("outputName", id ? dev?.name ?? settings.get().outputName : "");
  logLine(`output: ${id ? dev?.name ?? id : "system default"}`);
}

/** Seçilen aygıt şu an takılı mı (varsayılanda true). */
export function outputPresent(): boolean {
  const id = settings.get().outputDevice;
  return !id || outputs.get().list.some((o) => o.id === id);
}

/** Menüde gösterilecek kısa ad: "Hoparlör (Realtek Audio)" → "Hoparlör". */
export function shortOutputName(name: string): string {
  const s = name.replace(/\s*\(.*\)\s*$/, "").trim();
  return s || name;
}

export function initOutput() {
  if (!isTauri) return;
  let last = "";
  const sync = () => {
    const key = `${settings.get().outputDevice}|${outputs.get().list.map((o) => o.id).join(",")}`;
    if (key === last) return;
    last = key;
    applyWeb();
    invoke("fx_capture_device", { device: settings.get().outputDevice }).catch(() => {});
  };
  settings.sub(sync);
  outputs.sub(sync);
  // Aygıt takılıp çıkarılınca ya da varsayılan değişince listeyi tazele.
  navigator.mediaDevices?.addEventListener?.("devicechange", () => refreshOutputs());
  refreshOutputs().then(sync);
}

/** Aygıtların menüde görünecek adları: kısa ad, aynı kısa ad birden çoksa tam ad. */
function labels(list: AudioOutput[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const o of list) count.set(shortOutputName(o.name), (count.get(shortOutputName(o.name)) ?? 0) + 1);
  return new Map(list.map((o) => [o.id, (count.get(shortOutputName(o.name)) ?? 0) > 1 ? o.name : shortOutputName(o.name)]));
}

/** Seçili çıkışın kısa adı ("Sistem varsayılanı" ya da aygıt). */
export function outputLabel(): string {
  const { outputDevice, outputName } = settings.get();
  if (!outputDevice) return "Sistem varsayılanı";
  const list = outputs.get().list;
  return labels(list).get(outputDevice) ?? shortOutputName(outputName || "Seçilen aygıt");
}

/** Çıkış seçenekleri: önce "Sistem varsayılanı", sonra aygıtlar. */
export function outputChoices(): { id: string; label: string; sub?: string; on: boolean; missing?: boolean }[] {
  const { outputDevice, outputName } = settings.get();
  const list = outputs.get().list;
  const names = labels(list);
  const def = list.find((o) => o.default);
  const out: { id: string; label: string; sub?: string; on: boolean; missing?: boolean }[] = [
    { id: "", label: "Sistem varsayılanı", sub: def ? `Şu an: ${shortOutputName(def.name)}` : undefined, on: !outputDevice },
    ...list.map((o) => ({ id: o.id, label: names.get(o.id) ?? o.name, sub: o.name, on: o.id === outputDevice })),
  ];
  if (outputDevice && !list.some((o) => o.id === outputDevice)) {
    out.push({ id: outputDevice, label: `${shortOutputName(outputName || "Seçilen aygıt")} (takılı değil)`, sub: "Takılınca buna geçer; şimdilik varsayılandan çalıyor", on: true, missing: true });
  }
  return out;
}

function setMenuItems(items: MenuItem[]) {
  const m = ui.get().menu;
  if (m) ui.set({ menu: { ...m, items } });
}

/** "Ses çıkışı" alt menüsü: üstte geri satırı, altında Sistem varsayılanı ve aygıtlar. */
function outputSubmenu(back: () => MenuItem[]): MenuItem[] {
  return [
    { label: "‹ Geri", raw: true, stay: true, run: () => setMenuItems(back()) },
    { label: "", sep: true },
    ...outputChoices().map((c) => ({ label: (c.on ? "● " : "  ") + c.label, raw: true, run: () => setOutput(c.id) })),
  ];
}

/** Efekt menüsüne eklenecek tek satır: "Ses çıkışı ›". Aygıtlar tıklayınca alt menüde açılır. */
export function outputMenuItems(back: () => MenuItem[]): MenuItem[] {
  if (!isTauri) return [];
  return [
    { label: "", sep: true },
    {
      label: "Ses çıkışı  ›",
      raw: true,
      stay: true,
      run: () => {
        setMenuItems(outputSubmenu(back));
        // Yeni takılan aygıt görünsün: liste tazelenince alt menü hâlâ açıksa yeniden çiz.
        refreshOutputs().then(() => {
          if (ui.get().menu?.items[0]?.label === "‹ Geri") setMenuItems(outputSubmenu(back));
        });
      },
    },
  ];
}

/** Menü açıkken liste tazelenince menüyü güncelle (yeni takılan aygıt görünsün). */
export function refreshOpenMenu(build: () => MenuItem[]) {
  const before = ui.get().menu;
  refreshOutputs().then(() => {
    const m = ui.get().menu;
    if (m && m === before) ui.set({ menu: { ...m, items: build() } });
  });
}
