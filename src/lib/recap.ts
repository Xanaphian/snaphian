// Yıl özeti (Spotify Wrapped gibi). Dinleme geçmişi (history.ts) yalnız 60 gün saklanır; yıl için
// her dinlemede güncellenen küçük bir toplam tutulur. Her şey bu bilgisayarda kalır.
import { loadImg } from "./image";
import type { Play } from "./history";

export interface Tally {
  /** İlk kayıt */
  since: number;
  ms: number;
  n: number;
  /** uri → [kaç kez, ms, ad, sanatçı, kapak, son dinleme] */
  t: Record<string, [number, number, string, string, string, number]>;
  /** sanatçı → [kaç kez, ms] */
  a: Record<string, [number, number]>;
  /** saat başına ms */
  h: number[];
  /** "AA-GG" → ms */
  d: Record<string, number>;
}

const KEY = "naphian.recap.v1";
/** Depo dolmasın: en az dinlenen şarkılar bu sayının üstünde düşer. */
const MAX_TRACKS = 900;
const KEEP_TRACKS = 700;
const MAX_ARTISTS = 1200;
const KEEP_ARTISTS = 900;

const empty = (at: number): Tally => ({ since: at, ms: 0, n: 0, t: {}, a: {}, h: Array(24).fill(0), d: {} });
const p2 = (n: number) => String(n).padStart(2, "0");
const lead = (p: Play) => p.lead || p.artist.split(", ")[0];

function count(y: Tally, p: Play) {
  const d = new Date(p.at);
  y.since = Math.min(y.since, p.at);
  y.ms += p.ms;
  y.n++;
  // Karışımlara katılmayanlar süreye sayılır ama sıralamalara girmez
  if (!p.off) rank(y, p);
  y.h[d.getHours()] += p.ms;
  const k = `${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  y.d[k] = (y.d[k] ?? 0) + p.ms;
}

function rank(y: Tally, p: Play) {
  const t = y.t[p.uri] ?? [0, 0, p.name, p.artist, "", 0];
  y.t[p.uri] = [t[0] + 1, t[1] + p.ms, p.name || t[2], p.artist || t[3], p.cover?.startsWith("http") ? p.cover : t[4], p.at];
  const who = lead(p);
  if (who) {
    const a = y.a[who] ?? [0, 0];
    y.a[who] = [a[0] + 1, a[1] + p.ms];
  }
}

function prune(y: Tally) {
  const t = Object.entries(y.t);
  if (t.length > MAX_TRACKS) y.t = Object.fromEntries(t.sort((a, b) => b[1][0] - a[1][0] || b[1][5] - a[1][5]).slice(0, KEEP_TRACKS));
  const a = Object.entries(y.a);
  if (a.length > MAX_ARTISTS) y.a = Object.fromEntries(a.sort((x, z) => z[1][1] - x[1][1]).slice(0, KEEP_ARTISTS));
}

/** Verilen dinlemelerin toplamı (ör. yalnız bu ay). */
export function tally(plays: Play[]): Tally {
  const y = empty(Date.now());
  for (const p of plays) count(y, p);
  return y;
}

function read(): Record<string, Tally> | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Yıllara göre toplamlar; ilk kullanımda eldeki geçmişten kurulur. */
function years(hist: Play[]): Record<string, Tally> {
  const saved = read();
  if (saved) return saved;
  const out: Record<string, Tally> = {};
  for (const p of hist) count((out[new Date(p.at).getFullYear()] ??= empty(p.at)), p);
  return out;
}

/** Yeni dinlemeyi yılın toplamına ekler. `hist`: bu dinlemeden önceki geçmiş. */
export function addToRecap(p: Play, hist: Play[]) {
  const all = years(hist);
  const now = new Date(p.at).getFullYear();
  const y = (all[now] ??= empty(p.at));
  count(y, p);
  prune(y);
  for (const k of Object.keys(all)) if (Number(k) < now - 1) delete all[k];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}

export const recapYears = (hist: Play[]) => years(hist);

/** Naphian'da kaç kez dinlendi: şarkı adresine göre (bu yıl ve geçen yıl). */
export function playCounts(hist: Play[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const y of Object.values(years(hist))) for (const [uri, t] of Object.entries(y.t)) out.set(uri, (out.get(uri) ?? 0) + t[0]);
  return out;
}

/**
 * Dinleme yaşı: çok dinlenenlerin en yoğun olduğu 5 yılda 16-21 yaşında olan birinin yaşı.
 * Herkes yeni şarkı da dinlediği için eski yıllar biraz daha ağır sayılır.
 */
export function listeningAge(tracks: { album?: { release_date?: string } }[], now = new Date().getFullYear()): { age: number; from: number } | null {
  const w = new Map<number, number>();
  let n = 0;
  tracks.forEach((t, i) => {
    const y = Number(t.album?.release_date?.slice(0, 4)) || 0;
    if (y < 1930 || y > now) return;
    n++;
    w.set(y, (w.get(y) ?? 0) + (1 - i / (tracks.length * 1.5)) * (1 + (now - y) / 25));
  });
  if (n < 10) return null;
  let best = { from: 0, sum: 0 };
  for (let from = 1930; from <= now - 4; from++) {
    let sum = 0;
    for (let y = from; y < from + 5; y++) sum += w.get(y) ?? 0;
    if (sum > best.sum) best = { from, sum };
  }
  return { age: now - (best.from + 2) + 18, from: best.from };
}

export interface Recap {
  minutes: number;
  plays: number;
  since: number;
  tracks: { uri: string; name: string; artist: string; cover: string; n: number }[];
  artists: { name: string; n: number; minutes: number; cover: string }[];
  trackCount: number;
  artistCount: number;
  hours: number[];
  peakHour: number;
  /** En çok dinlenen gün */
  best: { date: Date; minutes: number } | null;
  /** Art arda dinlenen en uzun gün dizisi */
  streak: number;
}

export function recapOf(y: Tally, year: number): Recap {
  const tracks = Object.entries(y.t)
    .map(([uri, [n, ms, name, artist, cover]]) => ({ uri, n, ms, name, artist, cover }))
    .sort((a, b) => b.n - a.n || b.ms - a.ms);
  const artists = Object.entries(y.a)
    .map(([name, [n, ms]]) => ({ name, n, minutes: Math.round(ms / 60000), ms, // "Ece" için "Ece Seçkin"in kapağı gelmesin: ad tam eşleşir ya da konuk sanatçıyla sürer
      cover: tracks.find((t) => t.cover && (t.artist === name || t.artist.startsWith(`${name}, `)))?.cover ?? "" }))
    .sort((a, b) => b.ms - a.ms);
  const days = Object.entries(y.d)
    .map(([k, ms]) => ({ date: new Date(year, Number(k.slice(0, 2)) - 1, Number(k.slice(3))), ms }))
    .sort((a, b) => +a.date - +b.date);
  let streak = 0;
  let run = 0;
  let prev = 0;
  for (const { date } of days) {
    // Gün farkı yuvarlanır: yaz/kış saati geçişinde gün 23 ya da 25 saat
    run = prev && Math.round((+date - prev) / 86400_000) === 1 ? run + 1 : 1;
    prev = +date;
    streak = Math.max(streak, run);
  }
  const best = days.reduce<(typeof days)[number] | null>((b, x) => (!b || x.ms > b.ms ? x : b), null);
  return {
    minutes: Math.round(y.ms / 60000),
    plays: y.n,
    since: y.since,
    tracks: tracks.slice(0, 5),
    artists: artists.slice(0, 5),
    trackCount: tracks.length,
    artistCount: artists.length,
    hours: y.h,
    peakHour: y.h.indexOf(Math.max(...y.h)),
    best: best && { date: best.date, minutes: Math.round(best.ms / 60000) },
    streak,
  };
}

/** En çok dinlenen saate göre kısa bir lakap. */
export function listenerType(peak: number): { name: string; text: string } {
  if (peak < 5) return { name: "Gece kuşu", text: "Herkes uyurken sen dinliyorsun." };
  if (peak < 11) return { name: "Sabahçı", text: "Güne müzikle başlıyorsun." };
  if (peak < 17) return { name: "Gündüz yolcusu", text: "Günün ortasında hep bir şarkı var." };
  if (peak < 22) return { name: "Akşamcı", text: "Müzik günün sonunda açılıyor." };
  return { name: "Gece kuşu", text: "Geceyi şarkıyla kapatıyorsun." };
}

// ---- Paylaşılacak görsel (1080 × 1920) ----

export async function recapImage(r: Recap, title: string, who: string): Promise<Blob> {
  const W = 1080;
  const H = 1920;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const font = (w: number, s: number) => (g.font = `${w} ${s}px "Segoe UI", system-ui, sans-serif`);
  /** Sığmayan yazıyı "…" ile keser. */
  const fit = (s: string, max: number) => {
    if (g.measureText(s).width <= max) return s;
    while (s && g.measureText(s + "…").width > max) s = s.slice(0, -1);
    return s.trimEnd() + "…";
  };
  const box = (x: number, y: number, w: number, h: number, rad: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, rad);
  };
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#2a1068");
  bg.addColorStop(0.55, "#8a1f6b");
  bg.addColorStop(1, "#f0672b");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#fff";
  g.lineWidth = 10;
  for (let i = 0; i < 6; i++) {
    g.globalAlpha = 0.16 - i * 0.022;
    g.beginPath();
    g.moveTo(-40, 520 + i * 46);
    g.bezierCurveTo(260, 330 + i * 60, 520, 800 + i * 30, 1120, 440 + i * 52);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.textBaseline = "alphabetic";
  g.fillStyle = "#fff";
  font(800, 40);
  g.fillText("NAPHIAN", 80, 120);
  font(500, 40);
  g.textAlign = "right";
  g.fillText(fit(who, 520), W - 80, 120);
  g.textAlign = "left";
  font(800, 92);
  g.fillText(fit(title, W - 160), 80, 262);
  font(900, 190);
  g.fillText(r.minutes.toLocaleString("tr-TR"), 74, 470);
  font(600, 48);
  g.fillText("dakika müzik", 80, 540);

  const covers = await Promise.all(r.tracks.map((t) => loadImg(t.cover)));
  const list = (head: string, y: number, rows: { a: string; b: string; img?: HTMLImageElement | null }[], x: number, w: number) => {
    g.fillStyle = "rgba(0,0,0,.28)";
    box(x, y, w, 110 + rows.length * 118, 36);
    g.fill();
    g.fillStyle = "#ffd9a8";
    font(700, 38);
    g.fillText(head, x + 40, y + 68);
    rows.forEach((row, i) => {
      const ry = y + 104 + i * 118;
      let tx = x + 100;
      g.fillStyle = "#ffd9a8";
      font(800, 44);
      g.fillText(String(i + 1), x + 40, ry + 62);
      if (row.img !== undefined) {
        g.save();
        box(tx, ry, 92, 92, 12);
        g.clip();
        g.fillStyle = "rgba(255,255,255,.18)";
        g.fillRect(tx, ry, 92, 92);
        if (row.img) g.drawImage(row.img, tx, ry, 92, 92);
        g.restore();
        tx += 116;
      }
      g.fillStyle = "#fff";
      font(700, 42);
      g.fillText(fit(row.a, x + w - tx - 40), tx, ry + 42);
      g.globalAlpha = 0.8;
      font(500, 32);
      g.fillText(fit(row.b, x + w - tx - 40), tx, ry + 84);
      g.globalAlpha = 1;
    });
  };
  list("En çok dinlediğin şarkılar", 610, r.tracks.map((t, i) => ({ a: t.name, b: t.artist, img: covers[i] })), 80, W - 160);
  const y2 = 610 + 110 + r.tracks.length * 118 + 36;
  const names = r.artists.slice(0, 5);
  g.fillStyle = "rgba(0,0,0,.28)";
  box(80, y2, W - 160, 380, 36);
  g.fill();
  g.fillStyle = "#ffd9a8";
  font(700, 38);
  g.fillText("Sanatçıların", 120, y2 + 68);
  names.forEach((a, i) => {
    g.fillStyle = "#ffd9a8";
    font(800, 40);
    g.fillText(String(i + 1), 120, y2 + 128 + i * 54);
    g.fillStyle = "#fff";
    font(700, 40);
    g.fillText(fit(a.name, 700), 172, y2 + 128 + i * 54);
  });
  g.fillStyle = "#fff";
  font(700, 44);
  g.fillText(fit(`${listenerType(r.peakHour).name} · ${r.streak} gün art arda · ${r.trackCount.toLocaleString("tr-TR")} farklı şarkı`, W - 160), 80, H - 90);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Görsel oluşturulamadı"))), "image/png"));
}
