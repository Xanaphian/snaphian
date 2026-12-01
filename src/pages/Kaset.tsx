// Kasetler: bilgisayardaki ses dosyaları ve kendi "mixtape"lerin.
import { useEffect, useMemo, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import {
  coverSrc,
  editTrack,
  enqueueKaset,
  importPaths,
  importUrl,
  kaset,
  playKaset,
  pruneMissing,
  removeTracks,
  saveTapes,
  type KasetTrack,
  type Tape,
} from "../lib/kaset";
import { Cover, Empty } from "../components/common";
import { BigCassette } from "../components/Hifi";
import { Icon } from "../components/Icon";
import { fmtTime, fmtTotal, plural } from "../lib/format";
import { isTauri, listen } from "../lib/tauri";
import { askConfirm, askText, openMenu, toast, toastError } from "../lib/ui";
import { player } from "../lib/player";

const URL_ERRORS: Record<string, string> = {
  bad_url: "Bu bir bağlantı değil. https:// ile başlayan bir adres yapıştır.",
  not_audio_page: "Bu bağlantı bir web sayfası, ses dosyası değil. Dosyanın kendisine giden bağlantıyı (…mp3, …flac) yapıştır.",
  not_audio: "Bu bağlantıda bir ses dosyası bulunamadı.",
  too_big: "Dosya çok büyük (en çok 600 MB).",
  http_status: "Sunucu dosyayı vermedi",
  media_private: "Bu şarkı özel ya da giriş istiyor, indirilemedi.",
  media_unavailable: "Bu şarkı artık yok ya da kaldırılmış.",
  media_geo: "Bu şarkı bulunduğun ülkede indirilemiyor.",
  windows_only: "Bağlantıdan MP3 indirme şimdilik sadece Windows'ta çalışır.",
  network: "Bağlantı kurulamadı. İnternetini kontrol et.",
};

function urlErrorText(e: unknown) {
  const s = String(e);
  if (s.startsWith("streaming_site:")) {
    const name = s.split(":")[1];
    return `${name} bağlantıları desteklenmiyor: bu servis şarkıları kopya korumalı yayınlıyor ya da indirmeye izin vermiyor. Doğrudan bir ses dosyası bağlantısı (mp3, flac, m4a…) yapıştır.`;
  }
  if (s.startsWith("media_failed:")) return `İndirilemedi: ${s.slice(13)}`;
  for (const [k, v] of Object.entries(URL_ERRORS)) if (s.startsWith(k)) return k === "http_status" ? `${v} (${s.split(":")[1]}).` : v;
  return s.slice(0, 200);
}

const STAGE_TEXT: Record<string, string> = {
  tools: "İlk kullanım: indirme araçları kuruluyor",
  download: "İndiriliyor",
  convert: "MP3'e çevriliyor…",
};

/** "Bağlantıdan ekle": YouTube / SoundCloud ya da doğrudan ses dosyası bağlantısını MP3 olarak indirip kasetlere ekler. */
function LinkImport({ tape }: { tape: Tape | null }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  useEffect(() => {
    const uns: (() => void)[] = [];
    let dead = false;
    const add = (p: Promise<() => void>) => p.then((u) => (dead ? u() : uns.push(u)));
    add(listen<{ received: number; total: number | null }>("kaset-download", (p) => setPct(p.total ? Math.round((p.received / p.total) * 100) : null)));
    add(listen<{ stage: string; pct: number | null }>("kaset-stage", (p) => {
      setStage(p.stage);
      setPct(p.pct == null ? null : Math.round(p.pct));
    }));
    return () => {
      dead = true;
      uns.forEach((u) => u());
    };
  }, []);
  const go = async (e: Event) => {
    e.preventDefault();
    const u = url.trim();
    if (!u || busy) return;
    if (!isTauri) {
      toast("TARAYICI ÖNİZLEMESİNDE İNDİRME YOK", "info");
      return;
    }
    setBusy(true);
    setErr(null);
    setPct(null);
    setStage(null);
    try {
      const r = await importUrl(u);
      if (r.added.length) {
        if (tape) await saveTapes(kaset.get().library.tapes.map((t) => (t.id === tape.id ? { ...t, track_ids: [...t.track_ids, ...r.added.map((a) => a.id)] } : t)));
        toast(`"${r.added[0].title}" KASETLERE EKLENDİ`.toLocaleUpperCase("tr-TR"), "ok");
        setUrl("");
      } else setErr("Dosya indi ama okunamadı ya da zaten ekli.");
    } catch (e) {
      setErr(urlErrorText(e));
    }
    setBusy(false);
    setPct(null);
    setStage(null);
  };
  const label = stage && STAGE_TEXT[stage] ? `${STAGE_TEXT[stage]}${stage !== "convert" && pct !== null ? ` %${pct}` : ""}` : pct !== null ? `İndiriliyor %${pct}` : "İndiriliyor…";
  return (
    <form class="link-import" onSubmit={go}>
      <div class="link-row">
        <span class="link-plate">LINE IN</span>
        <Icon name="external" />
        <input
          class="input"
          placeholder="Bağlantıdan ekle: YouTube / SoundCloud linkini ya da ses dosyası adresini yapıştır"
          value={url}
          disabled={busy}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
          spellcheck={false}
        />
        <button class="btn primary" disabled={busy || !url.trim()}>
          {busy ? label : "MP3 olarak ekle"}
        </button>
      </div>
      {err ? <div class="link-err">{err}</div> : null}
    </form>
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

      <div class="tabs">
        <button class={`tab ${tab === "all" ? "on" : ""}`} onClick={() => setTab("all")}>
          Tümü
        </button>
        {s.lib.tapes.map((tp) => (
          <button key={tp.id} class={`tab ${tab === tp.id ? "on" : ""}`} onClick={() => setTab(tp.id)}>
            <span class="tape-dot" style={{ background: tp.color ?? "var(--accent)" }} />
            {tp.name}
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
            : "mp3, m4a, flac, wav, ogg dosyalarını bu pencereye sürükle, Dosya ekle'ye bas ya da yukarıya bir YouTube / SoundCloud linki yapıştır. Ad, sanatçı ve kapak dosyanın içinden okunur; dosyalar kopyalanmaz."}
        </Empty>
      ) : (
        <div class="tracklist kaset-list" tabIndex={0}>
          <div class="tl-head">
            <span class="c-num">#</span>
            <span class="c-title">Başlık</span>
            <span class="c-album">Albüm</span>
            <span class="c-dur">Süre</span>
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
