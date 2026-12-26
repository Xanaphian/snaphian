// Başka uygulamadan liste taşıma: yapıştırılan şarkı adları (ya da dışa aktarılmış CSV) Spotify'da
// aranır, bulunanlardan çalma listesi yapılır. Her satır bir arama isteğidir.
import { parseLink, sp, SpotifyError } from "./spotify";
import type { Track } from "./types";

/** Bir seferde en çok bu kadar satır: Spotify'ın istek sınırına takılmasın. */
export const MAX_LINES = 100;

export interface Line {
  /** Aranan metin: "sanatçı şarkı" */
  text: string;
  /** Satır zaten şarkı bağlantısıysa kimliği */
  id?: string;
}

/** Tırnaklı alanları da okuyan tek satırlık CSV ayırıcı. */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') (cur += '"'), i++;
      else quoted = !quoted;
    } else if (c === sep && !quoted) out.push(cur), (cur = "");
    else cur += c;
  }
  return [...out, cur].map((x) => x.trim());
}

const TITLE = /^(track ?name|track|title|song|song ?name|name|şarkı|şarkı adı|parça|başlık)$/i;
const ARTIST = /^(artist ?name\(?s?\)?|artists?|sanatçı|sanatçılar|sanatçı adı)$/i;
const LINK = /^(track ?uri|track ?url|spotify ?(track )?(id|uri|url)|spotify - id|uri)$/i;

/** "03. ", "12) ", sondaki süre ve "(Official Video)" gibi ekler aramayı bozar. */
const tidy = (s: string) =>
  s
    .replace(/^\s*(\d{1,3}\s*[.)\]]|[•*–—-])\s+/, "")
    .replace(/[([][^)\]]*(official|video|audio|lyrics?|clip|klip|sözleri|visuali[sz]er|remaster(ed)?|hd|4k)[^)\]]*[)\]]/gi, "")
    .replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

const linkId = (s: string) => {
  const l = parseLink(s);
  return l?.type === "track" ? l.id : undefined;
};

/** Metni aranacak satırlara çevirir. İlk satır tanıdık bir CSV başlığıysa şarkı ve sanatçı sütunları alınır. */
export function readLines(text: string): Line[] {
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!rows.length) return [];
  const sep = [",", ";", "\t"].map((s) => [s, rows[0].split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const head = cells(rows[0], sep);
  const title = head.findIndex((h) => TITLE.test(h));
  const artist = head.findIndex((h) => ARTIST.test(h));
  let out: Line[];
  if (title >= 0 && head.length > 1) {
    const link = head.findIndex((h) => LINK.test(h));
    out = rows.slice(1).map((r) => {
      const c = cells(r, sep);
      return { text: tidy(`${c[artist] ?? ""} ${c[title] ?? ""}`), id: link >= 0 ? linkId(c[link] ?? "") : undefined };
    });
  } else out = rows.map((r) => ({ text: tidy(r), id: linkId(r) }));
  const seen = new Set<string>();
  return out.filter((l) => {
    const k = l.id ?? words(l.text).join(" ");
    return k && !seen.has(k) && seen.add(k);
  });
}

/** Karşılaştırma için: küçük harf, aksansız, noktalamasız sözcükler. */
function words(s: string): string[] {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Satırdaki sözcüklerin ne kadarı bu şarkıda geçiyor (0-1) ve şarkı adının ne kadarı satırda var. */
export function score(line: string, t: Track): number {
  const want = words(line);
  const have = new Set(words(`${t.name} ${t.artists.map((a) => a.name).join(" ")} ${t.album?.name ?? ""}`));
  const given = new Set(want);
  const name = words(t.name.replace(/\s*[-(].*$/, ""));
  if (!want.length || !name.length) return 0;
  const inLine = name.filter((w) => given.has(w)).length / name.length;
  return (want.filter((w) => have.has(w)).length / want.length) * 0.6 + inLine * 0.4;
}
const ENOUGH = 0.65;

/** Satırın Spotify'daki karşılığı; yeterince benzeyen yoksa null. */
export async function findSong(l: Line): Promise<Track | null> {
  if (l.id) return sp.track(l.id);
  const r = await sp.search(l.text.replace(/\s[-–—|]\s/g, " ").slice(0, 200), ["track"], 0, 5);
  let best: Track | null = null;
  let top = ENOUGH;
  for (const t of r.tracks?.items ?? []) {
    const s = score(l.text, t);
    if (s > top) (best = t), (top = s); // eşitlikte Spotify'ın sırası geçerli
  }
  return best;
}

export type Found = Track | null | "error" | undefined;

/** Satırları üçer üçer arar. `put` her sonuçta çağrılır; Spotify "bekle" derse durur ve hatayı atar. */
export async function findAll(lines: Line[], done: Found[], put: (i: number, t: Found) => void, alive: () => boolean) {
  const left = lines.map((_, i) => i).filter((i) => done[i] === undefined || done[i] === "error");
  let stop: unknown = null;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (left.length && alive() && !stop) {
        const i = left.shift()!;
        try {
          put(i, await findSong(lines[i]));
        } catch (e) {
          put(i, "error");
          if ((e as SpotifyError)?.status === 429 || (e as SpotifyError)?.status === 401) stop = e;
        }
      }
    }),
  );
  if (stop && alive()) throw stop;
}
