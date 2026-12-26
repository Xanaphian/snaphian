// Paylaşım pencerelerinin ortak yanı (önizleme, renk, kopyala / kaydet) ve şarkı, albüm, liste kartı.
import { useEffect, useRef, useState } from "preact/hooks";
import { copyImage, saveImage } from "../lib/image";
import { CARD_COLORS, cardBlob } from "../lib/lyricCard";
import { deepen, drawShareCard, shareInfo, type ShareInfo } from "../lib/shareCard";
import { openLink } from "../lib/spotify";
import { coverColor } from "../lib/stdBg";
import { toast, toastError } from "../lib/ui";
import { Icon } from "./Icon";
import { Switch } from "./SettingBits";

/** `draw` boşsa önizleme boş kalır. `deps` değişince yeniden çizilir. */
export function ShareSide({ draw, deps, name, colors, color, onColor, note, link }: { draw: (() => Promise<HTMLCanvasElement>) | null; deps: unknown[]; name: string; colors: string[]; color: string; onColor: (c: string) => void; note?: string; link?: string }) {
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!draw) return;
    let alive = true;
    draw().then((c) => alive && box.current?.replaceChildren(c), toastError);
    return () => {
      alive = false;
    };
  }, deps);
  const share = async (how: "copy" | "save") => {
    if (busy || !draw) return;
    setBusy(true);
    try {
      const blob = draw().then(cardBlob);
      if (how === "copy") {
        await copyImage(blob);
        toast("GÖRSEL KOPYALANDI, İSTEDİĞİN YERE YAPIŞTIR", "ok");
      } else if (await saveImage(await blob, `${name}.png`.replace(/[\\/:*?"<>|]/g, " "))) toast("GÖRSEL KAYDEDİLDİ", "ok");
    } catch (e) {
      toastError(e);
    }
    setBusy(false);
  };
  return (
    <div class="ls-side">
      <div class="ls-card" ref={box} />
      <div class="ls-colors" role="group" aria-label="Kart rengi">
        {colors.map((c) => (
          <button key={c} class={color === c ? "on" : ""} style={{ background: c }} aria-label="Renk" aria-pressed={color === c} onClick={() => onColor(c)} />
        ))}
      </div>
      <div class="row gap ls-btns">
        <button class="btn primary" disabled={busy} onClick={() => share("copy")}>
          <Icon name="share" size={14} /> Görseli kopyala
        </button>
        <button class="btn" disabled={busy} onClick={() => share("save")}>
          Kaydet
        </button>
        {link ? (
          <button class="btn" onClick={() => navigator.clipboard.writeText(link).then(() => toast("BAĞLANTI KOPYALANDI", "ok"), toastError)}>
            Bağlantı
          </button>
        ) : null}
      </div>
      {note ? <p class="note">{note}</p> : null}
    </div>
  );
}

export function ShareCard({ uri }: { uri: string }) {
  const [info, setInfo] = useState<ShareInfo | null | undefined>(undefined);
  const [colors, setColors] = useState(CARD_COLORS);
  const [color, setColor] = useState(CARD_COLORS[6]);
  const [stat, setStat] = useState(true);
  useEffect(() => {
    shareInfo(uri).then(
      async (i) => {
        const own = i?.cover ? await coverColor(i.cover) : null;
        if (own) {
          const c = deepen(own);
          setColors([c, ...CARD_COLORS.slice(0, 6)]);
          setColor(c);
        }
        setInfo(i);
      },
      (e) => (setInfo(null), toastError(e)),
    );
  }, [uri]);
  if (info === undefined) return <div class="dim pad">Kart hazırlanıyor…</div>;
  if (!info) return <div class="dim pad">Bilgi alınamadı.</div>;
  return (
    <div class="share-card">
      <ShareSide draw={() => drawShareCard(stat ? info : { ...info, stat: undefined }, color)} deps={[info, color, stat]} name={info.title} colors={colors} color={color} onColor={setColor} link={openLink(uri)} />
      {info.stat ? (
        <label class="row gap sc-stat">
          <Switch label="Dinleme sayımı yaz" value={stat} onChange={setStat} /> Dinleme sayımı yaz
        </label>
      ) : null}
    </div>
  );
}
