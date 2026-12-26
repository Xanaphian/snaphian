// Şarkı sözü kartı: seçilen satırlar, kapak ve şarkı adıyla paylaşılacak görsel.
import { loadImg } from "./image";

export const CARD_COLORS = ["#8d3b2f", "#1e5f4e", "#2d4a8a", "#6b3a8a", "#a8551b", "#b03a63", "#2b2b30"];
export const MAX_LINES = 6;

export interface LyricCard {
  lines: string[];
  title: string;
  artist: string;
  cover?: string;
  color: string;
}

const W = 1080;
const PAD = 84;

/** Kartı çizer; yüksekliği satır sayısına göre uzar. */
export async function drawLyricCard(k: LyricCard): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = (w: number, s: number) => (g.font = `${w} ${s}px "Segoe UI", system-ui, sans-serif`);
  const fit = (s: string, max: number) => {
    if (g.measureText(s).width <= max) return s;
    while (s && g.measureText(s + "…").width > max) s = s.slice(0, -1);
    return s.trimEnd() + "…";
  };
  const size = k.lines.length > 4 ? 56 : 66;
  const lh = Math.round(size * 1.28);
  font(800, size);
  // Uzun satırı kelimelerden böl; bölünen satırlar arasında boşluk bırakılmaz
  const rows: { t: string; first: boolean }[] = [];
  for (const line of k.lines) {
    let cur = "";
    let first = true;
    for (const w of line.split(/\s+/)) {
      const n = cur ? `${cur} ${w}` : w;
      if (cur && g.measureText(n).width > W - PAD * 2) {
        rows.push({ t: cur, first });
        first = false;
        cur = w;
      } else cur = n;
    }
    if (cur) rows.push({ t: cur, first });
  }
  const gap = 18;
  const textH = rows.reduce((h, r, i) => h + lh + (r.first && i ? gap : 0), 0);
  const top = PAD + 130 + 56;
  c.width = W;
  c.height = Math.max(W, top + textH + 60 + 40 + PAD);
  const H = c.height;

  g.fillStyle = k.color;
  g.fillRect(0, 0, W, H);
  const shade = g.createLinearGradient(0, 0, W, H);
  shade.addColorStop(0, "rgba(255,255,255,.12)");
  shade.addColorStop(1, "rgba(0,0,0,.32)");
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);

  const img = await loadImg(k.cover);
  g.save();
  g.beginPath();
  g.roundRect(PAD, PAD, 130, 130, 14);
  g.clip();
  g.fillStyle = "rgba(255,255,255,.18)";
  g.fillRect(PAD, PAD, 130, 130);
  if (img) {
    // Kapak kare değilse ortasından kırp
    const s = Math.min(img.naturalWidth || 130, img.naturalHeight || 130);
    g.drawImage(img, ((img.naturalWidth || s) - s) / 2, ((img.naturalHeight || s) - s) / 2, s, s, PAD, PAD, 130, 130);
  }
  g.restore();
  g.fillStyle = "#fff";
  g.textBaseline = "alphabetic";
  const tx = PAD + 130 + 32;
  font(700, 44);
  g.fillText(fit(k.title, W - tx - PAD), tx, PAD + 58);
  g.globalAlpha = 0.8;
  font(500, 36);
  g.fillText(fit(k.artist, W - tx - PAD), tx, PAD + 108);
  g.globalAlpha = 1;

  font(800, size);
  // Az satır varsa yazı kalan boşluğun ortasında durur
  let y = top + Math.max(0, (H - PAD - 60 - top - textH) / 2);
  rows.forEach((r, i) => {
    if (r.first && i) y += gap;
    y += lh;
    g.fillText(r.t, PAD, y - lh * 0.26);
  });
  g.globalAlpha = 0.75;
  font(800, 30);
  g.fillText("NAPHIAN", PAD, H - PAD + 12);
  g.globalAlpha = 1;
  return c;
}

export const cardBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Görsel oluşturulamadı"))), "image/png"));
