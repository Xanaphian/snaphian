// Kasetler: bilgisayardaki ses dosyaları ve kendi "mixtape"lerin.
import { useEffect, useMemo, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import {
  coverSrc,
  editTrack,
  enqueueKaset,
  importPaths,
  kaset,
  playKaset,
  removeTracks,
  saveTapes,
  type KasetTrack,
  type Tape,
} from "../lib/kaset";
import { Cover, Empty } from "../components/common";
import { BigCassette } from "../components/Hifi";
import { Icon } from "../components/Icon";
import { fmtTime, fmtTotal, plural } from "../lib/format";
import { invoke, isTauri } from "../lib/tauri";
import { askText, openMenu, toast, toastError } from "../lib/ui";
import { player } from "../lib/player";

const TAPE_COLORS = ["#ff8a3d", "#3dd6ff", "#c3ff5c", "#ff5ca8", "#ffd65c", "#9b7bff"];

async function pickFiles(folder: boolean) {
  if (!isTauri) {
    toast("TARAYICI ÖNİZLEMESİNDE DOSYA SEÇİLEMEZ", "info");
    return;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: !folder,
    directory: folder,
    title: folder ? "Müzik klasörü seç" : "Ses dosyaları seç",
    filters: folder ? undefined : [{ name: "Ses", extensions: ["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "wma"] }],
  });
  if (!picked) return;
  const paths = Array.isArray(picked) ? picked : [picked];
  await doImport(paths.map(String));
}

async function doImport(paths: string[]) {
  if (!paths.length) return;
  toast("DOSYALAR OKUNUYOR…", "info");
  try {
    const r = await importPaths(paths);
    if (r.added.length) toast(`${r.added.length} ŞARKI EKLENDİ${r.skipped.length ? ` · ${r.skipped.length} ATLANDI` : ""}`, "ok");
    else toast(r.skipped.length ? "HEPSİ ZATEN EKLİ YA DA OKUNAMADI" : "SES DOSYASI BULUNAMADI", "info");
  } catch (e) {
    toastError(e);
  }
}

function EditDialog({ track, onClose }: { track: KasetTrack; onClose: () => void }) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [album, setAlbum] = useState(track.album);
  return (
    <div class="modal-back" onPointerDown={onClose}>
      <div class="modal panel" onPointerDown={(e) => e.stopPropagation()}>
        <header class="modal-head">
          <span>KASETİ DÜZENLE</span>
          <button class="icon-btn" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <form
          class="form modal-body"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await editTrack(track.id, title, artist, album);
              onClose();
            } catch (err) {
              toastError(err);
            }
          }}
        >
          <label>
            AD
            <input class="input" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} autoFocus />
          </label>
          <label>
            SANATÇI
            <input class="input" value={artist} onInput={(e) => setArtist((e.target as HTMLInputElement).value)} />
          </label>
          <label>
            ALBÜM
            <input class="input" value={album} onInput={(e) => setAlbum((e.target as HTMLInputElement).value)} />
          </label>
          <div class="dim small">{track.path}</div>
          <div class="form-actions">
            <button type="button" class="btn" onClick={onClose}>
              VAZGEÇ
            </button>
            <button class="btn primary" type="submit">
              KAYDET
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function KasetPage({ tape: tapeId }: { tape?: string }) {
  const s = useStore(kaset, (x) => ({ lib: x.library, current: x.current, playing: x.playing, error: x.error, positionMs: Math.floor(x.positionMs / 1000) * 1000, durationMs: x.durationMs }));
  const source = useStore(player, (x) => x.source);
  const [tab, setTab] = useState<string>(tapeId ?? "all");
  const [filter, setFilter] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<KasetTrack | null>(null);
  const [dragging, setDragging] = useState(false);
  const [newTape, setNewTape] = useState("");

  // Pencereye dosya bırakma (Tauri sürükle-bırak olayı)
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((ev) => {
          const p = ev.payload as any;
          if (p.type === "over" || p.type === "enter") setDragging(true);
          else if (p.type === "leave") setDragging(false);
          else if (p.type === "drop") {
            setDragging(false);
            doImport(p.paths ?? []);
          }
        })
        .then((u) => (un = u)),
    );
    return () => un?.();
  }, []);

  const tape = s.lib.tapes.find((t) => t.id === tab) ?? null;
  const base = tape ? (tape.track_ids.map((id) => s.lib.tracks.find((t) => t.id === id)).filter(Boolean) as KasetTrack[]) : s.lib.tracks;
  const list = useMemo(() => {
    const n = filter.trim().toLocaleLowerCase("tr-TR");
    return n ? base.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLocaleLowerCase("tr-TR").includes(n)) : base;
  }, [base, filter]);
  const total = list.reduce((a, t) => a + t.duration_ms, 0);

  const play = (t?: KasetTrack) => playKaset(list.map((x) => x.id), t?.id, tape?.id ?? null);

  const addToTape = async (tapeId: string, ids: string[]) => {
    const tapes = s.lib.tapes.map((tp) => (tp.id === tapeId ? { ...tp, track_ids: [...tp.track_ids, ...ids.filter((i) => !tp.track_ids.includes(i))] } : tp));
    await saveTapes(tapes);
    toast("KASETE EKLENDİ", "ok");
  };
  const removeFromTape = async (ids: string[]) => {
    if (!tape) return;
    await saveTapes(s.lib.tapes.map((tp) => (tp.id === tape.id ? { ...tp, track_ids: tp.track_ids.filter((i) => !ids.includes(i)) } : tp)));
  };
  const createTape = async (name: string, ids: string[] = []) => {
    const t: Tape = { id: `t${Date.now().toString(36)}`, name: name || "Yeni kaset", track_ids: ids, color: TAPE_COLORS[s.lib.tapes.length % TAPE_COLORS.length] };
    await saveTapes([...s.lib.tapes, t]);
    setTab(t.id);
    setNewTape("");
  };
  const moveInTape = async (from: number, to: number) => {
    if (!tape || filter) return;
    const ids = [...tape.track_ids];
    const [m] = ids.splice(from, 1);
    ids.splice(to, 0, m);
    await saveTapes(s.lib.tapes.map((tp) => (tp.id === tape.id ? { ...tp, track_ids: ids } : tp)));
  };

  const rowMenu = (e: MouseEvent, t: KasetTrack) => {
    const ids = sel.has(t.id) ? [...sel] : [t.id];
    if (!sel.has(t.id)) setSel(new Set([t.id]));
    openMenu(e, [
      { label: "ÇAL", run: () => play(t) },
      { label: "SIRADAKİ OLARAK ÇAL", run: () => enqueueKaset(ids, true) },
      { label: "SIRAYA EKLE", run: () => enqueueKaset(ids) },
      { label: "", sep: true },
      ...s.lib.tapes.filter((tp) => tp.id !== tape?.id).map((tp) => ({ label: `KASETE EKLE: ${tp.name.toLocaleUpperCase("tr-TR")}`, run: () => addToTape(tp.id, ids) })),
      { label: "YENİ KASETE EKLE…", run: () => createTape(`Kaset ${s.lib.tapes.length + 1}`, ids) },
      { label: "", sep: true },
      ...(ids.length === 1 ? [{ label: "DÜZENLE", run: () => setEditing(t) }] : []),
      ...(tape ? [{ label: "BU KASETTEN ÇIKAR", run: () => removeFromTape(ids) }] : []),
      { label: ids.length > 1 ? `${ids.length} ŞARKIYI KİTAPLIKTAN KALDIR` : "KİTAPLIKTAN KALDIR", danger: true, run: () => removeTracks(ids).then(() => setSel(new Set())) },
    ]);
  };

  return (
    <div class={`page kaset-page ${dragging ? "dragging" : ""}`}>
      <div class="kaset-head">
        <BigCassette
          title={(tape?.name ?? "TÜM KASETLER").toLocaleUpperCase("tr-TR")}
          sub={s.current && source === "kaset" ? `${s.current.title} · ${s.current.artist}` : plural(list.length, "ŞARKI")}
          progress={source === "kaset" && s.durationMs ? s.positionMs / s.durationMs : 0}
          playing={s.playing && source === "kaset"}
          color={tape?.color ?? undefined}
        />
        <div class="col-info">
          <div class="col-kind">KASETÇALAR</div>
          <h1 class="col-title">{tape?.name ?? "Kasetlerin"}</h1>
          <div class="col-meta">
            {plural(list.length, "ŞARKI")} · {fmtTotal(total)}
          </div>
          <div class="col-actions">
            <button class="btn primary big" disabled={!list.length} onClick={() => play()}>
              <Icon name="play" /> ÇAL
            </button>
            <button class="btn" onClick={() => pickFiles(false)}>
              <Icon name="plus" /> DOSYA EKLE
            </button>
            <button class="btn" onClick={() => pickFiles(true)}>
              <Icon name="folder" /> KLASÖR EKLE
            </button>
            <button
              class="icon-btn"
              title="Daha fazla"
              onClick={(e) =>
                openMenu(e, [
                  {
                    label: "BULUNAMAYAN DOSYALARI TEMİZLE",
                    run: async () => {
                      const r = await invoke<{ library: any; removed: number }>("kaset_prune");
                      kaset.set({ library: r.library });
                      toast(r.removed ? `${r.removed} KAYIP DOSYA ÇIKARILDI` : "HER ŞEY YERİNDE", "ok");
                    },
                  },
                  ...(tape
                    ? [
                        {
                          label: "KASETİ YENİDEN ADLANDIR",
                          run: async () => {
                            const name = await askText("KASETİN YENİ ADI", tape.name);
                            if (name) saveTapes(s.lib.tapes.map((tp) => (tp.id === tape.id ? { ...tp, name } : tp)));
                          },
                        },
                        { label: "KASETİ SİL (ŞARKILAR KALIR)", danger: true, run: () => saveTapes(s.lib.tapes.filter((tp) => tp.id !== tape.id)).then(() => setTab("all")) },
                      ]
                    : []),
                ])
              }
            >
              <Icon name="more" />
            </button>
          </div>
        </div>
      </div>

      <div class="tabs">
        <button class={`tab ${tab === "all" ? "on" : ""}`} onClick={() => setTab("all")}>
          TÜMÜ
        </button>
        {s.lib.tapes.map((tp) => (
          <button key={tp.id} class={`tab ${tab === tp.id ? "on" : ""}`} onClick={() => setTab(tp.id)}>
            <span class="tape-dot" style={{ background: tp.color ?? "var(--accent)" }} />
            {tp.name.toLocaleUpperCase("tr-TR")}
          </button>
        ))}
        <form
          class="new-tape"
          onSubmit={(e) => {
            e.preventDefault();
            if (newTape.trim()) createTape(newTape.trim());
          }}
        >
          <input class="input sm" placeholder="+ Yeni kaset adı" value={newTape} onInput={(e) => setNewTape((e.target as HTMLInputElement).value)} />
        </form>
        <span class="grow" />
        <input class="input sm" placeholder="Süz…" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
      </div>

      {s.error ? <div class="err-line">{s.error}</div> : null}

      {list.length === 0 ? (
        <Empty icon="tape" title={tape ? "BU KASET BOŞ" : "HENÜZ KASET YOK"}>
          {tape
            ? "Tümü sekmesinde şarkılara sağ tıklayıp bu kasete ekleyebilirsin."
            : "mp3, m4a, flac, wav, ogg dosyalarını bu pencereye sürükle ya da DOSYA EKLE'ye bas. Ad, sanatçı ve kapak dosyanın içinden okunur; dosyalar kopyalanmaz."}
        </Empty>
      ) : (
        <div class="tracklist kaset-list" tabIndex={0}>
          <div class="tl-head">
            <span class="c-num">#</span>
            <span class="c-title">BAŞLIK</span>
            <span class="c-album">ALBÜM</span>
            <span class="c-dur">SÜRE</span>
          </div>
          {list.map((t, i) => {
            const isNow = s.current?.id === t.id && source === "kaset";
            return (
              <div
                key={t.id}
                class={`tl-row ${sel.has(t.id) ? "sel" : ""} ${isNow ? "now" : ""}`}
                onClick={(e) => {
                  const n = new Set(e.ctrlKey || e.metaKey ? sel : []);
                  n.has(t.id) && (e.ctrlKey || e.metaKey) ? n.delete(t.id) : n.add(t.id);
                  setSel(n);
                }}
                onDblClick={() => play(t)}
                onContextMenu={(e) => rowMenu(e, t)}
                draggable={!!tape && !filter}
                onDragStart={(e) => e.dataTransfer?.setData("text/plain", String(i))}
                onDragOver={(e) => tape && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = Number(e.dataTransfer?.getData("text/plain"));
                  if (!isNaN(from) && from !== i) moveInTape(from, i);
                }}
              >
                <span class="c-num">
                  <span class="n">{isNow && s.playing ? <span class="eq-mini"><i /><i /><i /></span> : i + 1}</span>
                  <button
                    class="row-play"
                    onClick={(e) => {
                      e.stopPropagation();
                      play(t);
                    }}
                  >
                    <Icon name="play" size={12} />
                  </button>
                </span>
                <span class="c-title">
                  <Cover src={coverSrc(t)} size={36} label={t.title} />
                  <span class="tt">
                    <span class="t-name">{t.title}</span>
                    <span class="t-artist">{t.artist}</span>
                  </span>
                </span>
                <span class="c-album">{t.album}</span>
                <span class="c-dur">{fmtTime(t.duration_ms)}</span>
              </div>
            );
          })}
        </div>
      )}
      {dragging ? <div class="drop-hint">BIRAK: KASETLERE EKLENECEK</div> : null}
      {editing ? <EditDialog track={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
