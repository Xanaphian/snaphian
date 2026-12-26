// "Kapak yap": çalma listesine renk, desen ve yazıyla kapak çizer (Spotify'daki kapak oluşturucu gibi).
export const PATTERNS = [
  ["waves", "Dalga"],
  ["rings", "Halka"],
  ["bars", "Çubuk"],
  ["dots", "Nokta"],
  ["plain", "Düz"],
] as const;
export type Pattern = (typeof PATTERNS)[number][0];

export const COVER_COLORS: [string, string][] = [
  ["#5b2be0", "#19c8c0"],
  ["#d81f5b", "#ffb03a"],
  ["#0f8a5f", "#c9d63a"],
  ["#1a3f9c", "#5ec8f2"],
  ["#b3261e", "#f28b30"],
  ["#6a1b9a", "#ef6fa8"],
  ["#37474f", "#90a4ae"],
  ["#17171b", "#4a4a55"],
];

export interface CoverPick {
  colors: [string, string];
  pattern: Pattern;
  text: string;
}

const S = 640;

/** Yazıyı en çok 3 satıra böler; sığana kadar küçülür. */
function fitText(g: CanvasRenderingContext2D, text: string): { rows: string[]; size: number } {
  const max = S - 96;
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (let size = 96; size >= 36; size -= 6) {
    g.font = `800 ${size}px "Segoe UI", system-ui, sans-serif`;
    const rows: string[] = [];
    let cur = "";
    for (const w of words) {
      const n = cur ? `${cur} ${w}` : w;
      if (cur && g.measureText(n).width > max) {
        rows.push(cur);
        cur = w;
      } else cur = n;
    }
    if (cur) rows.push(cur);
    if ((rows.length <= 3 && rows.every((r) => g.measureText(r).width <= max)) || size === 36) return { rows: rows.slice(0, 5), size };
  }
  return { rows: [], size: 36 };
}

export function drawCover(p: CoverPick): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const bg = g.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, p.colors[0]);
  bg.addColorStop(1, p.colors[1]);
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = g.fillStyle = "#fff";
  if (p.pattern === "waves") {
    g.lineWidth = 10;
    for (let i = 0; i < 5; i++) {
      g.globalAlpha = 0.5 - i * 0.08;
      g.beginPath();
      for (let x = -10; x <= S + 10; x += 10) g.lineTo(x, 110 + i * 44 + Math.sin(x / 95 + i * 0.5) * 46);
      g.stroke();
    }
  } else if (p.pattern === "rings") {
    g.lineWidth = 12;
    for (let i = 0; i < 7; i++) {
      g.globalAlpha = 0.46 - i * 0.055;
      g.beginPath();
      g.arc(S * 0.74, S * 0.28, 40 + i * 52, 0, Math.PI * 2);
      g.stroke();
    }
  } else if (p.pattern === "bars") {
    for (let i = 0; i < 13; i++) {
      const h = 70 + 190 * Math.abs(Math.sin(i * 1.7 + 0.6));
      g.globalAlpha = 0.18 + 0.03 * (i % 6);
      g.beginPath();
      g.roundRect(48 + i * 42.4, 300 - h, 28, h, 14);
      g.fill();
    }
  } else if (p.pattern === "dots") {
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 12; x++) {
        g.globalAlpha = 0.42;
        g.beginPath();
        g.arc(56 + x * 48, 56 + y * 48, Math.max(1, 13 - y * 1.7), 0, Math.PI * 2);
        g.fill();
      }
  }
  g.globalAlpha = 1;
  const { rows, size } = fitText(g, p.text);
  g.font = `800 ${size}px "Segoe UI", system-ui, sans-serif`;
  g.shadowColor = "rgba(0,0,0,.35)";
  g.shadowBlur = 18;
  rows.forEach((r, i) => g.fillText(r, 48, S - 52 - (rows.length - 1 - i) * size * 1.08));
  return c;
}
