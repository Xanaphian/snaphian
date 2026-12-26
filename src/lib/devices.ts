// Spotify Connect cihazları: çalmayı telefona, hoparlöre ya da başka bir bilgisayara aktarma
// (Spotify'daki "Bir cihaza bağlan" düğmesi). Aynı menüde bu bilgisayarın ses çıkışları da var.
import { sp } from "./spotify";
import { settings } from "./settings";
import { outputChoices, refreshOutputs, setOutput } from "./output";
import { isTauri } from "./tauri";
import { closeMenu, toast, toastError, ui, type MenuItem } from "./ui";

interface Device {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  is_restricted?: boolean;
}

const KIND: Record<string, string> = { computer: "Bilgisayar", smartphone: "Telefon", speaker: "Hoparlör", tv: "TV", tablet: "Tablet", automobile: "Araba", game_console: "Konsol", cast_video: "TV", cast_audio: "Hoparlör", avr: "Hoparlör", stb: "TV" };

const head = (label: string): MenuItem => ({ label, raw: true, disabled: true });

export async function openDevices(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  const at = { x: e.clientX, y: e.clientY };
  const show = (items: MenuItem[]) => {
    const menu = { ...at, items };
    ui.set({ menu });
    return menu;
  };
  const outs = (): MenuItem[] =>
    isTauri
      ? [
          { label: "", sep: true },
          { label: "Bu bilgisayarın ses çıkışı", raw: true, icon: "volume", sub: outputChoices().map((c) => ({ label: c.label, raw: true, icon: c.on ? "check" : undefined, run: () => setOutput(c.id) })) },
        ]
      : [];
  const wait = show([head("Cihazlar aranıyor…"), ...outs()]);
  const fresh = refreshOutputs();
  try {
    const list = ((await sp.devices()) as Device[]).filter((d) => d?.id && !d.is_restricted);
    await fresh; // yeni takılan aygıt da görünsün
    if (ui.get().menu !== wait) return; // bu arada kapatıldı
    const mine = settings.get().deviceName.toLowerCase();
    show([
      head("Çalma cihazı"),
      ...list.map((d): MenuItem => {
        const here = d.name.toLowerCase() === mine;
        return {
          label: `${here ? "Bu bilgisayar (Naphian)" : d.name}${here ? "" : ` · ${KIND[d.type?.toLowerCase()] ?? "Cihaz"}`}`,
          raw: true,
          icon: d.is_active ? "check" : here ? "volume" : "devices",
          run: () => {
            if (d.is_active) return;
            sp.transfer(d.id!, true).then(() => toast(`ÇALMA "${d.name.toLocaleUpperCase("tr-TR")}" CİHAZINA GEÇTİ`, "ok"), toastError);
          },
        };
      }),
      ...(list.length ? [] : [head("Başka cihaz yok. Telefonunda Spotify'ı açınca burada görünür.")]),
      ...outs(),
    ]);
  } catch (err) {
    if (ui.get().menu === wait) closeMenu();
    toastError(err);
  }
}
