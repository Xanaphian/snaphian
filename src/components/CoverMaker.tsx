// "Kapak yap" penceresi: seçimler anında önizlenir, Kaydet kapağı Spotify'daki listeye yükler.
import { useEffect, useRef, useState } from "preact/hooks";
import { COVER_COLORS, PATTERNS, drawCover, type CoverPick } from "../lib/coverMaker";
import { library } from "../lib/library";
import { uploadCover } from "../lib/playlistCover";
import { Icon } from "./Icon";
import { Segmented } from "./SettingBits";

export function CoverMaker({ id, onDone }: { id: string; onDone: () => void }) {
  const [p, setP] = useState<CoverPick>(() => ({ colors: COVER_COLORS[id.charCodeAt(id.length - 1) % 6], pattern: "waves", text: library.get().playlists.find((x) => x.id === id)?.name ?? "" }));
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void box.current?.replaceChildren(drawCover(p)), [p]);
  const save = async () => {
    setBusy(true);
    if (await uploadCover(id, drawCover(p).toDataURL("image/jpeg", 0.9))) onDone();
    else setBusy(false);
  };
  return (
    <div class="cover-maker">
      <div class="cm-prev" ref={box} />
      <div class="cm-side">
        <label>
          Yazı
          <input class="input" maxLength={60} value={p.text} onInput={(e) => setP({ ...p, text: (e.target as HTMLInputElement).value })} />
        </label>
        <div>
          Desen
          <Segmented small value={p.pattern} options={PATTERNS} onChange={(pattern) => setP({ ...p, pattern })} />
        </div>
        <div>
          Renk
          <div class="ls-colors" role="group" aria-label="Renk">
            {COVER_COLORS.map((c) => (
              <button key={c[0]} type="button" class={p.colors[0] === c[0] ? "on" : ""} aria-pressed={p.colors[0] === c[0]} aria-label="Renk" style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]})` }} onClick={() => setP({ ...p, colors: c })} />
            ))}
            <label class="cm-own" title="Kendi rengin">
              <Icon name="plus" size={12} />
              <input type="color" value={p.colors[0]} onInput={(e) => setP({ ...p, colors: [(e.target as HTMLInputElement).value, "#17171b"] })} />
            </label>
          </div>
        </div>
        <button type="button" class="btn primary" disabled={busy} onClick={save}>
          {busy ? "Yükleniyor…" : "Kapağı kaydet"}
        </button>
      </div>
    </div>
  );
}
