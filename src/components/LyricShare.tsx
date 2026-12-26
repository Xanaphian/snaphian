// "Sözleri paylaş" penceresi: art arda en çok 6 satır seçilir, kartın önizlemesi yanda görünür.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { CARD_COLORS, MAX_LINES, cardBlob, drawLyricCard } from "../lib/lyricCard";
import { copyImage, saveImage } from "../lib/image";
import { getLyrics, lineIndex, type Lyrics } from "../lib/lyrics";
import { positionNow, useNow } from "../lib/player";
import { toast, toastError } from "../lib/ui";
import { Icon } from "./Icon";

export function LyricShare() {
  const now = useNow();
  // Pencere açıkken şarkı değişse de seçilen sözler durur
  const [song] = useState(now.item);
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [color, setColor] = useState(CARD_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!song) return setLyr(null);
    getLyrics(song.name, song.artists[0]?.name ?? "", song.album?.name ?? "", song.durationMs).then((l) => {
      setLyr(l);
      // Şu an söylenen satır seçili gelsin
      const all = l?.synced ?? [];
      const cur = all.length ? all[Math.max(0, lineIndex(all, positionNow()))] : undefined;
      const at = cur?.text.trim() ? all.slice(0, all.indexOf(cur)).filter((x) => x.text.trim()).length : 0;
      setRange([at, at]);
      requestAnimationFrame(() => list.current?.querySelector(".on")?.scrollIntoView({ block: "center" }));
    });
  }, []);
  const lines = useMemo(() => (lyr?.synced?.length ? lyr.synced.map((l) => l.text) : (lyr?.plain ?? "").split("\n")).map((s) => s.trim()).filter((s) => s && s !== "♪"), [lyr]);
  const picked = lines.slice(range[0], range[1] + 1);

  /** Seçimin ucuna basınca uzar ya da kısalır; uzağa basınca seçim oradan başlar. */
  const pick = (i: number) => {
    const [a, b] = range;
    if (i === a && a === b) return;
    if (i === a) return setRange([a + 1, b]);
    if (i === b) return setRange([a, b - 1]);
    if (i > a && i < b) return setRange([a, i]);
    const n: [number, number] = i < a ? [i, b] : [a, i];
    if (n[1] - n[0] < MAX_LINES && (i === a - 1 || i === b + 1)) return setRange(n);
    setRange([i, i]);
  };

  const make = () => drawLyricCard({ lines: picked, title: song?.name ?? "", artist: song?.artists.map((a) => a.name).join(", ") ?? "", cover: song?.cover, color });
  useEffect(() => {
    if (!picked.length) return;
    let alive = true;
    make().then((c) => alive && box.current?.replaceChildren(c), toastError);
    return () => {
      alive = false;
    };
  }, [range, color, lines]);

  const share = async (how: "copy" | "save") => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = make().then(cardBlob);
      if (how === "copy") {
        await copyImage(blob);
        toast("GÖRSEL KOPYALANDI, İSTEDİĞİN YERE YAPIŞTIR", "ok");
      } else if (await saveImage(await blob, `${song?.name ?? "Sözler"}.png`.replace(/[\\/:*?"<>|]/g, " "))) toast("GÖRSEL KAYDEDİLDİ", "ok");
    } catch (e) {
      toastError(e);
    }
    setBusy(false);
  };

  if (lyr === undefined) return <div class="dim pad">Sözler aranıyor…</div>;
  if (!lines.length) return <div class="dim pad">Bu şarkının sözleri bulunamadı.</div>;
  return (
    <div class="lyr-share">
      <div class="ls-lines" ref={list} role="listbox" aria-multiselectable="true" aria-label="Satır seç">
        {lines.map((l, i) => (
          <button key={i} role="option" aria-selected={i >= range[0] && i <= range[1]} class={i >= range[0] && i <= range[1] ? "on" : ""} onClick={() => pick(i)}>
            {l}
          </button>
        ))}
      </div>
      <div class="ls-side">
        <div class="ls-card" ref={box} />
        <div class="ls-colors" role="group" aria-label="Kart rengi">
          {CARD_COLORS.map((c) => (
            <button key={c} class={color === c ? "on" : ""} style={{ background: c }} aria-label="Renk" aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
        </div>
        <div class="row gap">
          <button class="btn primary" disabled={busy} onClick={() => share("copy")}>
            <Icon name="share" size={14} /> Görseli kopyala
          </button>
          <button class="btn" disabled={busy} onClick={() => share("save")}>
            Kaydet
          </button>
        </div>
        <p class="note">Art arda en çok {MAX_LINES} satır seçebilirsin.</p>
      </div>
    </div>
  );
}
