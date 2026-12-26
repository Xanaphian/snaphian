// Listelerin ve albümlerin en son ne zaman çalındığı: kitaplıktaki "Son çalınanlar" sıralaması.
import { settings, type LibSort } from "./settings";
import { playingContext } from "./player";
import { soloist } from "./soloist";
import { sp } from "./spotify";
import { createStore } from "./store";

const KEY = "dalga.ctxAt.v1";
const read = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") || {};
  } catch {
    return {};
  }
};
export const playedLists = createStore<{ at: Record<string, number> }>({ at: read() });

function note(entries: [string, number][]) {
  const at = { ...playedLists.get().at };
  let changed = false;
  for (const [uri, t] of entries)
    if (t > (at[uri] ?? 0)) {
      at[uri] = t;
      changed = true;
    }
  if (!changed) return;
  const kept = Object.fromEntries(Object.entries(at).sort((a, b) => b[1] - a[1]).slice(0, 300));
  playedLists.set({ at: kept });
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {}
}

let last = "";
export function initRecentLists() {
  soloist.sub(() => {
    const s = soloist.get();
    const ctx = playingContext();
    if (s.status !== "playing" || !ctx || ctx === last) return;
    last = ctx;
    note([[last, Date.now()]]);
  });
  // Başka cihazda çalınanlar: yalnız bu sıralama kullanılıyorsa ve bir kez sorulur
  let asked = false;
  const ask = () => {
    if (asked || settings.get().libSort !== "recent") return;
    asked = true;
    sp.recentlyPlayed(10 * 60_000).then((l) => note(l.filter((x) => x.context?.uri).map((x) => [x.context.uri as string, Date.parse(x.played_at)] as [string, number])), () => (asked = false));
  };
  settings.sub(ask);
  window.setTimeout(ask, 4000);
}

export const SORT_NAMES: [LibSort, string][] = [
  ["custom", "Özel sıra"],
  ["recent", "Son çalınanlar"],
  ["owner", "Oluşturan"],
  ["az", "A → Z"],
  ["za", "Z → A"],
];

/** Kitaplık satırlarını sıralar. Hiç çalınmamışlar "Son çalınanlar"da kendi sırasıyla sonda kalır. */
export function sortLib<T>(list: T[], sort: LibSort, of: (x: T) => { name: string; uri?: string; owner?: string }): T[] {
  if (sort === "custom") return list;
  const at = playedLists.get().at;
  return [...list].sort((a, b) => {
    const x = of(a);
    const y = of(b);
    if (sort === "recent") return (at[y.uri ?? ""] ?? 0) - (at[x.uri ?? ""] ?? 0);
    if (sort === "owner") return (x.owner ?? "").localeCompare(y.owner ?? "", "tr") || x.name.localeCompare(y.name, "tr");
    return x.name.localeCompare(y.name, "tr") * (sort === "az" ? 1 : -1);
  });
}
