// "Liste taşı" penceresi: başka uygulamadan kopyalanan şarkı adlarını Spotify'da bulup liste yapar.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { findAll, MAX_LINES, readLines, type Found, type Line } from "../lib/listImport";
import { bestImage } from "../lib/spotify";
import type { Track } from "../lib/types";
import { toastError, ui } from "../lib/ui";
import { Cover } from "./common";
import { Icon } from "./Icon";

const isTrack = (f: Found): f is Track => !!f && f !== "error";

export function ListImport() {
  const [text, setText] = useState("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);
  const read = useMemo(() => readLines(text), [text]);

  const search = async (list: Line[], have: Found[]) => {
    setLines(list);
    setBusy(true);
    try {
      await findAll(list, have, (i, t) => live.current && setFound((f) => ((f = [...f]), (f[i] = t), f)), () => live.current);
    } catch (e) {
      toastError(e);
    }
    if (live.current) setBusy(false);
  };
  const file = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) setText((await f.text()).slice(0, 200_000));
  };

  if (!lines)
    return (
      <div class="list-import">
        <p class="lead">Şarkıları her satıra bir tane gelecek şekilde yapıştır. "Sanatçı - Şarkı" yazman yeterli, Spotify bağlantısı da olur. Başka bir uygulamadan dışa aktardığın CSV dosyasını da seçebilirsin.</p>
        <textarea class="input" rows={9} spellcheck={false} placeholder={"Barış Manço - Dönence\nSezen Aksu - Firuze\nDuman - Senden Daha Güzel"} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
        {read.length > MAX_LINES ? <p class="dim">{read.length} şarkı var. Bir seferde ilk {MAX_LINES} tanesi aranır, kalanını sonra ayrıca ekleyebilirsin.</p> : null}
        <div class="form-actions">
          <label class="btn li-file">
            <Icon name="folder" size={14} /> Dosya seç
            <input type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" onChange={file} />
          </label>
          <button class="btn primary" disabled={!read.length} onClick={() => search(read.slice(0, MAX_LINES), [])}>
            {read.length ? `${Math.min(read.length, MAX_LINES)} şarkıyı bul` : "Şarkıları bul"}
          </button>
        </div>
      </div>
    );

  const seen = lines.filter((_, i) => found[i] !== undefined).length;
  const failed = lines.filter((_, i) => found[i] === "error" || (!busy && found[i] === undefined)).length;
  const picked = lines.flatMap((_, i) => (isTrack(found[i]) && !off.has(i) ? [(found[i] as Track).uri] : []));
  const flip = (i: number) => setOff((s) => ((s = new Set(s)), s.has(i) ? s.delete(i) : s.add(i), s));
  return (
    <div class="list-import">
      <p class="lead">{busy ? `Aranıyor: ${seen} / ${lines.length}` : `${lines.length} şarkıdan ${lines.filter((_, i) => isTrack(found[i])).length} tanesi bulundu. Yanlış eşleşenin işaretini kaldır.`}</p>
      <div class="li-rows">
        {lines.map((l, i) => {
          const f = found[i];
          return isTrack(f) ? (
            <label class={`li-row ${off.has(i) ? "off" : ""}`} key={i}>
              <input type="checkbox" checked={!off.has(i)} onChange={() => flip(i)} />
              <Cover src={bestImage(f.album?.images, 40)} size={36} label={f.name} />
              <span class="tt">
                <span class="t-name">{f.name}</span>
                <span class="t-artist">{f.artists.map((a) => a.name).join(", ")}</span>
              </span>
              <span class="li-raw" title={l.text}>{l.id ? "" : l.text}</span>
            </label>
          ) : (
            <div class="li-row none" key={i}>
              <span class="li-mark">{f === undefined && busy ? "…" : "?"}</span>
              <span class="li-raw" title={l.text}>{l.text}</span>
              <span class="dim">{f === "error" ? "Aranamadı" : f === null ? "Bulunamadı" : ""}</span>
            </div>
          );
        })}
      </div>
      <div class="form-actions">
        <button class="btn" disabled={busy} onClick={() => (setLines(null), setFound([]), setOff(new Set()))}>
          Geri
        </button>
        {!busy && failed ? (
          <button class="btn" onClick={() => search(lines, found)}>
            Kalanları yeniden ara
          </button>
        ) : null}
        <button class="btn primary" disabled={busy || !picked.length} onClick={() => ui.set({ dialog: { kind: "newPlaylist", uris: [...new Set(picked)] } })}>
          {picked.length ? `${new Set(picked).size} şarkıyla liste yap` : "Liste yap"}
        </button>
      </div>
    </div>
  );
}
