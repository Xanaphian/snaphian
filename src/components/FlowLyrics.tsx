// Akan sözler: çalan satır kelime kelime dolar, arkada kapağın renkleri sıvı gibi yavaşça akar.
// Sözler sayfası (normal ve Standart görünüm), çark ekranı ve mini oynatıcılar aynı zamanlamayı kullanır.
import { useEffect, useRef, useState } from "preact/hooks";
import type { RefObject } from "preact";
import { getLyrics, lineIndex, wordSpans, type LyricLine, type Lyrics } from "../lib/lyrics";
import { kaset } from "../lib/kaset";
import { player, positionNow, useNow } from "../lib/player";
import { settings } from "../lib/settings";

/** Hareketli süslemeler açık ve tasarruf modunda değil. */
const moving = () => settings.get().motion && settings.get().perf !== "eco";

/** Bir söz satırı, kelime kelime. Satır "cur" olunca kelimeler useLyricSync ile dolar. */
export function LyricWords({ text }: { text: string }) {
  if (!text) return <>♪</>;
  return (
    <>
      {text.split(/\s+/).map((w, i) => (
        <>
          {i ? " " : ""}
          <span class="kw">{w}</span>
        </>
      ))}
    </>
  );
}

/**
 * Çalan satırın sırasını izler ve o satırdaki (box içinde .cur) kelimeleri doldurur. Doluluk doğrudan
 * CSS değişkenine yazılır; her karede bileşen yeniden çizilmez.
 */
export function useLyricSync(lines: LyricLine[] | null | undefined, box: RefObject<HTMLElement | null>, durationMs: number): number {
  const [idx, setIdx] = useState(-1);
  // Süre sonradan netleşince (kaset dosyası, eksik şarkı bilgisi) takip baştan başlamasın
  const dur = useRef(durationMs);
  dur.current = durationMs;
  useEffect(() => {
    setIdx(-1);
    if (!lines?.length) return;
    let raf = 0;
    let timer: number | undefined;
    let last = 0;
    let rawPos = -1;
    let rawAt = 0;
    let shown = -1;
    let spans: { from: number; to: number }[] = [];
    // Dolacak kelime yokken (duraklatılmış, hareket kapalı, tasarruf) her karede uyanmaya gerek yok
    const next = (busy: boolean) => {
      if (busy) raf = requestAnimationFrame(tick);
      else timer = window.setTimeout(() => tick(performance.now()), 200);
    };
    const tick = (t: number) => {
      if (t - last < (settings.get().perf === "full" ? 0 : 31)) return next(true);
      last = t;
      // Kasetin konumu saniyede birkaç kez gelir: çalarken aradaki kareleri tamamla.
      const raw = positionNow();
      const tape = player.get().source === "kaset" && kaset.get().playing;
      next(moving() && (tape || raw !== rawPos));
      if (raw !== rawPos) {
        rawPos = raw;
        rawAt = t;
      }
      const pos = raw + (tape ? Math.min(300, t - rawAt) : 0);
      const i = lineIndex(lines, pos);
      if (i !== shown) {
        // Biten satırın doluluğu kalmasın (geri sarınca dolu görünür); yeni satır bir sonraki karede yazılır
        box.current?.querySelectorAll<HTMLElement>(".kw[style]").forEach((w) => w.style.removeProperty("--p"));
        shown = i;
        spans = i < 0 ? [] : wordSpans(lines, i, dur.current);
        setIdx(i);
        return;
      }
      if (!spans.length || !moving()) return;
      const words = box.current?.querySelectorAll<HTMLElement>(".cur .kw");
      if (words?.length !== spans.length) return;
      spans.forEach((s, k) => {
        const p = Math.max(0, Math.min(1, (pos + 150 - s.from) / Math.max(1, s.to - s.from))).toFixed(3);
        if (words[k].style.getPropertyValue("--p") !== p) words[k].style.setProperty("--p", p);
      });
    };
    next(true);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [lines]);
  return idx;
}

/**
 * Mini oynatıcılardaki sözler: önceki, çalan ve sonraki satır. Yeni satır gelince şerit yavaşça
 * yukarı kayar (sözler sayfasındaki gibi), çalan satır büyür ve kelime kelime dolar.
 */
export function LyricRoll({ class: cls = "" }: { class?: string }) {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const idx = useLyricSync(lyr?.synced, box, now.durationMs);
  useEffect(() => {
    setLyr(undefined);
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name, now.item?.artists[0]?.name]);
  const lines = lyr?.synced;
  if (!lines?.length) {
    const msg = lyr === undefined ? "Sözler aranıyor…" : lyr?.instrumental ? "♪ Enstrümantal ♪" : lyr?.plain ? "Sözler zamanlamasız" : "Söz bulunamadı";
    return (
      <div class={`lroll lroll-msg ${cls}`}>
        <div class="lroll-l">{msg}</div>
      </div>
    );
  }
  // İlk satırdan önce ortada bir ♪ durur; böylece çalan satır hep ortadaki sırada kalır.
  const at = idx + 1;
  return (
    <div class={`lroll ${cls}`} ref={box} title={lines[idx]?.text || undefined}>
      <div class="lroll-track" style={{ transform: `translateY(calc(var(--lroll-h) * ${-at}))` }}>
        <div class={`lroll-l ${at === 0 ? "cur" : "past"}`}>♪</div>
        {lines.map((l, i) => (
          <div key={i} class={`lroll-l ${i === idx ? "cur" : i < idx ? "past" : ""}`}>
            <LyricWords text={l.text} />
          </div>
        ))}
      </div>
    </div>
  );
}

const W = 160;
const H = 100;
const S = 96;

/**
 * Kapaktan akan arka plan. Küçücük bir tuvale çizilip CSS ile büyütülür ve bulanıklaştırılır:
 * tam ekran bulanık katman döndürmekten çok daha ucuz. Hareket kapalıysa tek kare çizilir.
 */
export function FlowBackground({ cover }: { cover?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const art = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g) return;
    // Kapak yoksa ya da açılamazsa önceki şarkının renkleri ekranda kalmasın
    const wipe = () => {
      g.clearRect(0, 0, W, H);
      art.current = null;
    };
    if (!cover) return wipe();
    const first = !art.current;
    const base = (art.current ??= Object.assign(document.createElement("canvas"), { width: S, height: S }));
    const blob = Object.assign(document.createElement("canvas"), { width: S, height: S });
    const bg = base.getContext("2d")!;
    const lg = blob.getContext("2d")!;
    const mask = lg.createRadialGradient(S / 2, S / 2, S * 0.12, S / 2, S / 2, S / 2);
    mask.addColorStop(0, "#000");
    mask.addColorStop(1, "transparent");

    const makeBlob = () => {
      lg.globalCompositeOperation = "copy";
      lg.drawImage(base, 0, 0);
      lg.globalCompositeOperation = "destination-in";
      lg.fillStyle = mask;
      lg.fillRect(0, 0, S, S);
    };
    const put = (c: HTMLCanvasElement, x: number, y: number, size: number, rot: number) => {
      g.save();
      g.translate(x * W, y * H);
      g.rotate(rot);
      g.drawImage(c, -size / 2, -size / 2, size, size);
      g.restore();
    };
    const draw = (t: number) => {
      const s = t / 1000;
      put(base, 0.5, 0.5, 215, s * 0.06);
      put(blob, 0.22 + 0.12 * Math.sin(s * 0.17), 0.72 + 0.14 * Math.cos(s * 0.13), 150, -s * 0.16);
      put(blob, 0.8 + 0.12 * Math.cos(s * 0.15), 0.3 + 0.16 * Math.sin(s * 0.19), 130, s * 0.21 + 2);
    };

    let raf = 0;
    let timer: number | undefined;
    let last = 0;
    let fade = 0;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      const mix = (a: number) => {
        bg.globalAlpha = a;
        bg.filter = "blur(7px)";
        // kenarlar bulanıklıkla saydamlaşmasın diye biraz taşır
        bg.drawImage(img, -12, -12, S + 24, S + 24);
        makeBlob();
      };
      if (first || !moving()) mix(1);
      else fade = 30; // yeni kapak eskisinin üstüne yaklaşık bir saniyede karışır
      const tick = (t: number) => {
        // Hareket kapalıyken çizim yok; yalnız ayarın yeniden açılıp açılmadığına ara sıra bakılır
        if (moving() || fade) raf = requestAnimationFrame(tick);
        else timer = window.setTimeout(() => tick(performance.now()), 1000);
        if (t - last < (document.hasFocus() ? 31 : 64)) return;
        last = t;
        if (fade) mix(--fade ? 0.12 : 1);
        if (moving() || fade) draw(t);
      };
      if (!first) makeBlob();
      draw(performance.now());
      raf = requestAnimationFrame(tick);
    };
    img.onerror = () => live && wipe();
    img.src = cover;
    return () => {
      live = false;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [cover]);
  return (
    <div class="lyr-flow" aria-hidden="true">
      <canvas ref={ref} width={W} height={H} />
    </div>
  );
}
