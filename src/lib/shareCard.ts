// Paylaşım kartı: şarkı, albüm, liste, sanatçı ya da podcast için büyük kapaklı görsel (hikâye boyu).
import { loadImg } from "./image";
import { history } from "./history";
import { recapYears } from "./recap";
import { idFromUri, bestImage, sp } from "./spotify";

export interface ShareInfo {
  title: string;
  sub: string;
  kind: string;
  cover?: string;
  /** "Naphian'da 34 kez dinledim" */
  stat?: string;
  /** Sanatçı fotoğrafı yuvarlak çizilir */
  round?: boolean;
}

/** Karta isteğe bağlı yazılan kendi dinleme sayın: şarkıda kaç kez, sanatçıda kaç dakika. */
function statOf(uri: string, name: string): string | undefined {
  let n = 0;
  let ms = 0;
  for (const y of Object.values(recapYears(history()))) {
    n += y.t[uri]?.[0] ?? 0;
    ms += y.a[name]?.[1] ?? 0;
  }
  if (uri.startsWith("spotify:track:")) return n > 1 ? `${n.toLocaleString("tr-TR")} kez dinledim` : undefined;
  const min = Math.round(ms / 60000);
  return min > 4 ? `${min.toLocaleString("tr-TR")} dakika dinledim` : undefined;
}

export async function shareInfo(uri: string): Promise<ShareInfo | null> {
  const type = uri.split(":")[1];
  const r = await sp.byLink({ type, id: idFromUri(uri) });
  const t = r.tracks?.items[0];
  if (t) return { stat: statOf(uri, ""), title: t.name, sub: t.artists.map((a) => a.name).join(", "), kind: t.type === "episode" ? "PODCAST BÖLÜMÜ" : "ŞARKI", cover: bestImage(t.images?.length ? t.images : t.album?.images, 600) };
  const al = r.albums?.items[0];
  if (al) return { title: al.name, sub: (al.artists ?? []).map((a) => a.name).join(", "), kind: al.album_type === "single" ? "TEKLİ" : "ALBÜM", cover: bestImage(al.images, 600) };
  const p = r.playlists?.items[0];
  if (p) return { title: p.name, sub: p.owner.display_name ?? "", kind: "ÇALMA LİSTESİ", cover: bestImage(p.images, 600) };
  const a = r.artists?.items[0];
  if (a) return { stat: statOf(uri, a.name), title: a.name, sub: "", kind: "SANATÇI", cover: bestImage(a.images, 600), round: true };
  const s = r.shows?.items[0];
  if (s) return { title: s.name, sub: s.publisher ?? "", kind: "PODCAST", cover: bestImage(s.images, 600) };
  return null;
}

const W = 1080;
const PAD = 100;
const SIDE = W - PAD * 2;

export async function drawShareCard(k: ShareInfo, color: string): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  const H = k.stat ? 1410 : 1350;
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const font = (w: number, s: number) => (g.font = `${w} ${s}px "Segoe UI", system-ui, sans-serif`);
  const fit = (s: string) => {
    if (g.measureText(s).width <= SIDE) return s;
    while (s && g.measureText(s + "…").width > SIDE) s = s.slice(0, -1);
    return s.trimEnd() + "…";
  };
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "rgba(255,255,255,.14)");
  shade.addColorStop(1, "rgba(0,0,0,.5)");
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);

  const box = () => {
    g.beginPath();
    if (k.round) g.arc(W / 2, PAD + SIDE / 2, SIDE / 2, 0, Math.PI * 2);
    else g.roundRect(PAD, PAD, SIDE, SIDE, 28);
  };
  g.save();
  g.shadowColor = "rgba(0,0,0,.45)";
  g.shadowBlur = 60;
  g.shadowOffsetY = 24;
  g.fillStyle = "#26262b";
  box();
  g.fill();
  g.restore();
  const img = await loadImg(k.cover);
  if (img) {
    g.save();
    box();
    g.clip();
    const s = Math.min(img.naturalWidth || SIDE, img.naturalHeight || SIDE);
    g.drawImage(img, ((img.naturalWidth || s) - s) / 2, ((img.naturalHeight || s) - s) / 2, s, s, PAD, PAD, SIDE, SIDE);
    g.restore();
  }
  g.fillStyle = "#fff";
  // Uzun ad önce küçülür, yine sığmazsa kısalır
  let size = 76;
  font(800, size);
  while (size > 50 && g.measureText(k.title).width > SIDE) font(800, (size -= 2));
  let y = PAD + SIDE + 112;
  g.fillText(fit(k.title), PAD, y);
  if (k.sub) {
    g.globalAlpha = 0.85;
    font(500, 44);
    g.fillText(fit(k.sub), PAD, (y += 66));
  }
  if (k.stat) {
    g.globalAlpha = 1;
    font(700, 40);
    g.fillText(fit(k.stat), PAD, y + 66);
  }
  g.globalAlpha = 0.75;
  font(800, 30);
  g.fillText("NAPHIAN", PAD, H - 72);
  g.textAlign = "right";
  g.fillText(k.kind, W - PAD, H - 72);
  return c;
}

/** Kapak rengini beyaz yazının okunacağı kadar koyulaştırır. */
export function deepen(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return "#" + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * 0.62).toString(16).padStart(2, "0")).join("");
}
