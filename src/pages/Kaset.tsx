// Kasetler: bilgisayardaki ses dosyaları ve kendi "mixtape"lerin.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import {
  coverSrc,
  editTrack,
  enqueueKaset,
  importPaths,
  kaset,
  playKaset,
  pruneMissing,
  removeTracks,
  saveTapes,
  type KasetTrack,
  type Tape,
} from "../lib/kaset";
import { Cover, Empty } from "../components/common";
import { KasetLike } from "../components/KasetLiked";
import { BigCassette } from "../components/Hifi";
import { dragStart } from "../lib/drag";
import { Icon } from "../components/Icon";
import { fmtTime, fmtTotal, plural } from "../lib/format";
import { isTauri } from "../lib/tauri";
import { askConfirm, askText, openMenu, toast, toastError, focusOnMount } from "../lib/ui";
import { player, setLiked } from "../lib/player";
import { useRowWindow } from "../lib/rowWindow";
import { hasSingleVideo, isPlaylistUrl, linkJob, playlistJob, runLinkImport, runPlaylistImport, stopPlaylistImport } from "../lib/linkImport";
import { settings } from "../lib/settings";
import { loadYtStatus, ytAccount, ytErrorText, ytPlaylists, type YtPlaylist } from "../lib/youtube";

/** Bağlı YouTube hesabının listeleri: seçilen liste MP3 olarak kendi kasetine iner. */
function YtAccountDialog({ onClose }: { onClose: () => void }) {
  const [lists, setLists] = useState<YtPlaylist[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const channel = useStore(ytAccount, (x) => x.status?.channel ?? null);
  useEffect(() => {
    ytPlaylists()
      .then(setLists)
      .catch((e) => setErr(ytErrorText(e)));
  }, []);
  const pick = (p: YtPlaylist) => {
    onClose();
    runPlaylistImport(p.url);
  };
  return (
    <div class="modal-back" onPointerDown={onClose}>
      <div class="modal panel yt-lists" onPointerDown={(e) => e.stopPropagation()}>
        <header class="modal-head">
          <span>YOUTUBE HESABIM{channel ? ` · ${channel.toLocaleUpperCase("tr-TR")}` : ""}</span>
          <button class="icon-btn" title="Kapat" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div class="modal-body">
          <div class="dim small">Bir liste seç: bütün şarkılar MP3 olarak iner ve liste adıyla kendi kasetine konur.</div>
          {err ? <div class="link-err">{err}</div> : null}
          {!lists && !err ? <div class="dim">Listeler yükleniyor…</div> : null}
          {lists?.map((p) => (
            <button key={p.id} type="button" class="yt-list-row" onClick={() => pick(p)}>
              {p.thumb ? <img src={p.thumb} alt="" loading="lazy" /> : <span class="yt-list-ph"><Icon name={p.id === "LL" ? "heart" : "queue"} /></span>}
              <span class="yt-list-name">{p.title}</span>
              <span class="dim small">{p.id === "LL" ? "beğendiğin şarkılar" : plural(p.count, "şarkı")}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * "Bağlantıdan ekle": YouTube / SoundCloud ya da doğrudan ses dosyası bağlantısını MP3 olarak indirip kasetlere ekler.
 * YouTube oynatma listesi bağlantısında bütün liste iner ve kendi kasetine (playlist) konur.
 */
function LinkImport({ tape }: { tape: Tape | null }) {
  const [url, setUrl] = useState("");
  const job = useStore(linkJob, (x) => x);
  const pl = useStore(playlistJob, (x) => x.busy);
  const isList = isPlaylistUrl(url);
  const go = async (e: Event, single = false) => {
    e.preventDefault();
    if (isList && !single) {
      setUrl("");
      runPlaylistImport(url);
      return;
    }
    if (await runLinkImport(url, tape?.id ?? null, true)) setUrl("");
  };
  return (
    <form class="link-import" onSubmit={(e) => go(e)}>
      <div class="link-row">
        <span class="link-plate">LINE IN</span>
        <Icon name="external" />
        <input
          class="input"
          placeholder="Bağlantıdan ekle: YouTube şarkı ya da playlist linki, SoundCloud ya da ses dosyası adresi yapıştır"
          value={url}
          disabled={job.busy}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
          spellcheck={false}
        />
        {isList && hasSingleVideo(url) && !job.busy ? (
          <button type="button" class="btn" onClick={(e) => go(e, true)}>
            Sadece bu şarkı
          </button>
        ) : null}
        <button class="btn primary" disabled={job.busy || !url.trim() || (isList && pl)}>
          {job.busy ? job.label : isList ? "Playlisti indir" : "MP3 olarak ekle"}
        </button>
      </div>
      {job.err ? <div class="link-err">{job.err}</div> : null}
    </form>
  );
}

/** İnen YouTube oynatma listesinin ilerlemesi ve iptal düğmesi. */
function PlaylistProgress({ onOpen }: { onOpen: (id: string) => void }) {
  const j = useStore(playlistJob, (x) => x);
  if (!j.busy && !j.err) return null;
  const pct = j.total ? Math.round((j.done / j.total) * 100) : 0;
  return (
    <div class={`pl-job ${j.busy ? "busy" : ""}`}>
      <div class="pl-job-row">
        <span class="link-plate">PLAYLIST</span>
        <span class="pl-job-text">
          {j.busy ? (
            <>
              <b>{j.name || "YouTube listesi"}</b>
              {j.total ? ` · ${j.done}/${j.total} şarkı` : ""}
              {j.failed ? ` · ${j.failed} inemedi` : ""}
              <span class="dim">
                {j.current ? ` · ${j.current}` : ""}
                {j.stage ? ` · ${j.stage}` : ""}
              </span>
            </>
          ) : (
            <b>{j.name || "Playlist"}</b>
          )}
        </span>
        {j.busy ? (
          <button class="btn" disabled={j.cancelling} onClick={() => stopPlaylistImport()}>
            İptal
          </button>
        ) : (
          <>
            {j.tapeId ? (
              <button class="btn" onClick={() => onOpen(j.tapeId!)}>
                Kaseti aç
              </button>
            ) : null}
            <button class="icon-btn" title="Kapat" onClick={() => playlistJob.set({ err: null })}>
              <Icon name="close" />
            </button>
          </>
        )}
      </div>
      {j.busy ? (
        <div class="pl-job-bar">
          <i style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {j.err ? <div class="link-err">{j.err}</div> : null}
    </div>
  );
}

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
            <input class="input" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} ref={focusOnMount} />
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
  // Yeni bir playlist inmeye başlayınca onun kasetine geç: şarkılar indikçe orada belirir.
  const plTape = useStore(playlistJob, (x) => (x.busy ? x.tapeId : null));
  useEffect(() => {
    if (plTape) setTab(plTape);
  }, [plTape]);
  const plBusy = useStore(playlistJob, (x) => x.busy);
  // YouTube hesabı düğmesi yalnız ayar açık ve hesap bağlıysa görünür.
  const ytOn = useStore(settings, (x) => x.ytAccount);
  const ytLinked = useStore(ytAccount, (x) => !!x.status?.logged_in);
  const [ytOpen, setYtOpen] = useState(false);
  useEffect(() => {
    if (ytOn) loadYtStatus();
  }, [ytOn]);
  const askPlaylist = async () => {
    const v = await askText("YOUTUBE PLAYLIST LİNKİ (TÜM ŞARKILAR MP3 OLARAK İNER)", "");
    if (!v?.trim()) return;
    if (!isPlaylistUrl(v)) {
      toast("BU BİR YOUTUBE PLAYLIST LİNKİ DEĞİL (İÇİNDE list= OLMALI)", "info");
      return;
    }
    runPlaylistImport(v);
  };

  // Pencereye dosya bırakma (Tauri sürükle-bırak olayı)
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    let dead = false;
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
        .then((u) => (dead ? u() : (un = u))),
    );
    // Dinleyici hazır olmadan sayfadan çıkıldıysa geldiği anda kapat (yoksa bırakılan dosya iki kez eklenir).
    return () => {
      dead = true;
      un?.();
    };
  }, []);

  const tape = s.lib.tapes.find((t) => t.id === tab) ?? null;
  const base = tape ? (tape.track_ids.map((id) => s.lib.tracks.find((t) => t.id === id)).filter(Boolean) as KasetTrack[]) : s.lib.tracks;
  const list = useMemo(() => {
    const n = filter.trim().toLocaleLowerCase("tr-TR");
    return n ? base.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLocaleLowerCase("tr-TR").includes(n)) : base;
  }, [base, filter]);
  const total = list.reduce((a, t) => a + t.duration_ms, 0);
  const rowsBox = useRef<HTMLDivElement>(null);
  const win = useRowWindow(rowsBox, list.length);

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
    // Yalnız ekrandaki seçili satırlar: başka sekmede ya da süzgeçte kalan seçimler sayılmasın
    const ids = sel.has(t.id) ? list.filter((x) => sel.has(x.id)).map((x) => x.id) : [t.id];
    const enqueue = (next: boolean) => {
      enqueueKaset(ids, next);
      toast(ids.length > 1 ? `${ids.length} ŞARKI SIRAYA EKLENDİ` : "SIRAYA EKLENDİ", "ok");
    };
    if (!sel.has(t.id)) setSel(new Set([t.id]));
    const uris = ids.map((id) => `kaset:${id}`);
    const allLiked = uris.every((u) => player.get().liked[u]);
    openMenu(e, [
      { label: "ÇAL", run: () => play(t) },
      { label: "SIRADAKİ OLARAK ÇAL", run: () => enqueue(true) },
      { label: "SIRAYA EKLE", run: () => enqueue(false) },
      { label: allLiked ? "BEĞENİLENLERDEN ÇIKAR" : "BEĞENİLENLERE EKLE", run: () => setLiked(uris, !allLiked) },
      { label: "", sep: true },
      ...s.lib.tapes.filter((tp) => tp.id !== tape?.id).map((tp) => ({ label: `KASETE EKLE: ${tp.name.toLocaleUpperCase("tr-TR")}`, run: () => addToTape(tp.id, ids) })),
      { label: "YENİ KASETE EKLE…", run: () => createTape(`Kaset ${s.lib.tapes.length + 1}`, ids) },
      { label: "", sep: true },
      ...(ids.length === 1 ? [{ label: "DÜZENLE", run: () => setEditing(t) }] : []),
      ...(tape ? [{ label: "BU KASETTEN ÇIKAR", run: () => removeFromTape(ids) }] : []),
      { label: ids.length > 1 ? `${ids.length} ŞARKIYI KİTAPLIKTAN KALDIR` : "KİTAPLIKTAN KALDIR", danger: true, run: async () => {
          // Geri alınamaz: yanlışlıkla tıklanınca kasetlerdeki yerleri de gider.
          if (!(await askConfirm(ids.length > 1 ? `${ids.length} ŞARKI KİTAPLIKTAN KALDIRILSIN MI? (DOSYALAR SİLİNMEZ)` : `"${t.title.toLocaleUpperCase("tr-TR")}" KİTAPLIKTAN KALDIRILSIN MI? (DOSYA SİLİNMEZ)`, "KALDIR", true))) return;
          await removeTracks(ids);
          setSel(new Set());
        },
      },
    ]);
  };

  return (
    <div class={`page kaset-page ${dragging ? "dragging" : ""}`}>
      <div class="kaset-head">
        <div class="deck-bay">
          <div class="bay-top">
            <span>CASSETTE DECK</span>
            <span>{source === "kaset" && s.playing ? "PLAY" : "STOP"}</span>
          </div>
          <div class="bay-door">
        <BigCassette
          title={(tape?.name ?? "TÜM KASETLER").toLocaleUpperCase("tr-TR")}
          sub={s.current && source === "kaset" ? `${s.current.title} · ${s.current.artist}` : plural(list.length, "ŞARKI")}
          progress={source === "kaset" && s.durationMs ? s.positionMs / s.durationMs : 0}
          playing={s.playing && source === "kaset"}
          color={tape?.color ?? undefined}
        />
          </div>
          <div class="bay-bottom">
            <span>TYPE II · CrO₂</span>
            <span class="bay-counter">{String(Math.floor((source === "kaset" ? s.positionMs : 0) / 1000) % 1000).padStart(3, "0")}</span>
          </div>
        </div>
        <div class="col-info">
          <div class="col-kind">KASETÇALAR</div>
          <h1 class="col-title">{tape?.name ?? "Kasetlerin"}</h1>
          <div class="col-meta">
            {plural(list.length, "şarkı")} · {fmtTotal(total)}
          </div>
          <div class="col-actions">
            <button class="btn primary big" disabled={!list.length} onClick={() => play()}>
              <Icon name="play" /> Çal
            </button>
            <button class="btn" onClick={() => pickFiles(false)}>
              <Icon name="plus" /> Dosya ekle
            </button>
            <button class="btn" onClick={() => pickFiles(true)}>
              <Icon name="folder" /> Klasör ekle
            </button>
            <button class="btn" disabled={plBusy} title="YouTube oynatma listesindeki bütün şarkıları indirip bir kasete koyar" onClick={askPlaylist}>
              <Icon name="queue" /> YouTube playlist
            </button>
            {ytOn && ytLinked ? (
              <button class="btn" disabled={plBusy} title="Bağlı YouTube / YouTube Music hesabındaki listelerden birini indir" onClick={() => setYtOpen(true)}>
                <Icon name="heart" /> YouTube hesabım
              </button>
            ) : null}
            <button
              class="icon-btn"
              title="Daha fazla"
              onClick={(e) =>
                openMenu(e, [
                  {
                    label: "BULUNAMAYAN DOSYALARI TEMİZLE",
                    run: async () => {
                      try {
                        const removed = await pruneMissing();
                        toast(removed ? `${removed} KAYIP DOSYA ÇIKARILDI` : "HER ŞEY YERİNDE", "ok");
                      } catch (e) {
                        toastError(e);
                      }
                    },
                  },
                  ...(tape?.source
                    ? [
                        {
                          label: "PLAYLİSTİ GÜNCELLE (YENİ ŞARKILARI İNDİR)",
                          run: () => {
                            if (playlistJob.get().busy) toast("ŞU AN BAŞKA BİR LİSTE İNİYOR", "info");
                            else runPlaylistImport(tape.source!, tape.id);
                          },
                        },
                      ]
                    : []),
                  ...(tape
                    ? [
                        {
                          label: "KASETİ YENİDEN ADLANDIR",
                          run: async () => {
                            const name = await askText("KASETİN YENİ ADI", tape.name);
                            if (name) saveTapes(s.lib.tapes.map((tp) => (tp.id === tape.id ? { ...tp, name } : tp)));
                          },
                        },
                        { label: "KASETİ SİL (ŞARKILAR KALIR)", danger: true, run: async () => {
                            if (!(await askConfirm(`"${tape.name.toLocaleUpperCase("tr-TR")}" KASETİ SİLİNSİN Mİ? (ŞARKILAR KİTAPLIKTA KALIR)`, "SİL", true))) return;
                            await saveTapes(s.lib.tapes.filter((tp) => tp.id !== tape.id));
                            setTab("all");
                          },
                        },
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

      <LinkImport tape={tape} />
      <PlaylistProgress onOpen={setTab} />

      <div class="tabs">
        <button class={`tab ${tab === "all" ? "on" : ""}`} onClick={() => setTab("all")}>
          Tümü
        </button>
        {s.lib.tapes.map((tp) => (
          <button key={tp.id} class={`tab ${tab === tp.id ? "on" : ""}`} onClick={() => setTab(tp.id)}>
            <span class="tape-dot" style={{ background: tp.color ?? "var(--accent)" }} />
            {tp.name}
            {tp.source ? <span class="tape-src" title="YouTube playlist">YT</span> : null}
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
          {tape?.source && plBusy
            ? "Playlist iniyor: şarkılar indikçe burada belirecek."
            : tape
            ? "Tümü sekmesinde şarkılara sağ tıklayıp bu kasete ekleyebilirsin."
            : "mp3, m4a, flac, wav, ogg dosyalarını bu pencereye sürükle, Dosya ekle'ye bas ya da yukarıya bir YouTube / SoundCloud linki yapıştır. YouTube playlist linki yapıştırırsan bütün liste iner ve kendi kasetine konur. Ad, sanatçı ve kapak dosyanın içinden okunur; dosyalar kopyalanmaz."}
        </Empty>
      ) : (
        <div class="tracklist cols-num-title-album-like-dur" tabIndex={0} ref={rowsBox}>
          <div class="tl-head">
            <span class="c-num">#</span>
            <span class="c-title">Başlık</span>
            <span class="c-album">Albüm</span>
            <span class="c-like" />
            <span class="c-dur">Süre</span>
          </div>
          {win.top ? <div key="gap" class="tl-gap" style={{ height: `${win.top}px` }} /> : null}
          {list.slice(win.from, win.to).map((t, k) => {
            const i = win.from + k;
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
                data-drop={tape && !filter ? `row:${i}` : undefined}
                onPointerDown={(e) => {
                  const box = (e.currentTarget as HTMLElement).parentElement!;
                  // Soldaki Beğenilen Şarkılar'a bırakılabilir; kasetin içinde satırın yeri de değişir
                  const many = sel.has(t.id) ? list.filter((x) => sel.has(x.id)) : [t];
                  dragStart(e, () => ({
                    kind: "songs",
                    label: many.length > 1 ? `${many.length} şarkı` : t.title,
                    uris: many.map((x) => `kaset:${x.id}`),
                    move: tape && !filter && many.length === 1 ? { list: box, from: i, to: moveInTape } : undefined,
                  }));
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
                <span class="c-like">
                  <KasetLike id={t.id} />
                </span>
                <span class="c-dur">{fmtTime(t.duration_ms)}</span>
              </div>
            );
          })}
          {win.bottom ? <div key="gap-end" class="tl-gap" style={{ height: `${win.bottom}px` }} /> : null}
        </div>
      )}
      {dragging ? <div class="drop-hint">BIRAK: KASETLERE EKLENECEK</div> : null}
      {editing ? <EditDialog track={editing} onClose={() => setEditing(null)} /> : null}
      {ytOpen ? <YtAccountDialog onClose={() => setYtOpen(false)} /> : null}
    </div>
  );
}
