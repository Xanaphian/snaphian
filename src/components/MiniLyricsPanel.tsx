// Mini oynatıcıdaki sözler: Sözler sayfasıyla aynı kaynak ve zamanlama, dar pencereye göre.
import { useEffect, useRef, useState } from "preact/hooks";
import { getLyrics, type Lyrics } from "../lib/lyrics";
import { seek, useNow } from "../lib/player";
import { LyricWords, useLyricSync } from "./FlowLyrics";

export function MiniLyricsPanel({ class: cls = "" }: { class?: string }) {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const idx = useLyricSync(lyr?.synced, box, now.durationMs);
  // kullanıcı kaydırdıysa bir süre otomatik kaydırmayı bırak
  const userAt = useRef(0);
  useEffect(() => {
    setLyr(undefined);
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name]);
  useEffect(() => {
    const el = box.current;
    if (!el || idx < 0 || Date.now() - userAt.current < 3500) return;
    const line = el.querySelector<HTMLElement>(`[data-l="${idx}"]`);
    if (line) el.scrollTo({ top: line.offsetTop - el.clientHeight / 2 + line.offsetHeight / 2, behavior: "smooth" });
  }, [idx, lyr]);
  const touched = () => (userAt.current = Date.now());
  const lines = lyr?.synced;
  let body;
  if (!now.item) body = <div class="mly-note">Bir şey çalmıyor.</div>;
  else if (lyr === undefined) body = <div class="mly-note">Sözler aranıyor…</div>;
  else if (lyr?.instrumental) body = <div class="mly-note">♪ Enstrümantal ♪</div>;
  else if (lines?.length)
    body = (
      <>
        <span class="mly-pad" />
        {lines.map((l, i) => (
          <button
            key={i}
            data-l={i}
            class={`mly-l ${i === idx ? "cur" : i < idx ? "past" : ""}`}
            onClick={() => {
              userAt.current = 0;
              seek(l.ms);
            }}
            title="Buraya atla"
          >
            <LyricWords text={l.text} />
          </button>
        ))}
        <span class="mly-pad" />
      </>
    );
  else if (lyr?.plain) body = <div class="mly-plain">{lyr.plain}</div>;
  else body = <div class="mly-note">Söz bulunamadı</div>;
  return (
    <div class={`mly ${cls}`} ref={box} onWheel={touched} onPointerDown={touched}>
      {body}
    </div>
  );
}
