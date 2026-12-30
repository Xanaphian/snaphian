// DJ görünümünün ortadaki ekranı: üstte sekmeler (Çalıyor, Kitaplık, Ara, Efekt, Mikser),
// fareyle tıklanır ve kaydırılır; sağ çeneyle de gezilir. Büyüt tuşuyla mikserin üstüne açılır.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../../lib/store";
import { focusOnMount } from "../../lib/ui";
import { next, playSpotify, prev, seek, togglePlay, useNow } from "../../lib/player";
import { settings } from "../../lib/settings";
import { library } from "../../lib/library";
import { kaset, playKaset, coverSrc, setFx, setFx16d } from "../../lib/kaset";
import { LIKED_TAPE, likedKasetIds, tapeIds } from "../../lib/kasetLikes";
import { bestImage, sp } from "../../lib/spotify";
import { fmtTime } from "../../lib/format";
import { Spectrum } from "../../components/Visualizer";
import { Icon } from "../../components/Icon";
import { TEMPO, isFast } from "../../lib/tempo";
import { pressSlowed, pressSpeedUp, speedUpLabel } from "../../lib/tempoApply";
import { FX_LIST } from "../WheelExtras";
import { DJ_NEUTRAL, MACROS, djEffective, djfx, djRange, resetDj, setDj, setMacro, type DjKey } from "../../lib/djfx";
import type { Track } from "../../lib/types";
import { osd } from "./parts";
import { RemixScreen } from "./Remix";

export type Tab = "now" | "lib" | "search" | "fx" | "mix" | "remix";
export const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "now", label: "ÇALIYOR", icon: "disc" },
  { id: "lib", label: "KİTAPLIK", icon: "library" },
  { id: "search", label: "ARA", icon: "search" },
  { id: "fx", label: "EFEKT", icon: "fx" },
  { id: "mix", label: "MİKSER", icon: "settings" },
  { id: "remix", label: "REMİKS", icon: "shuffle" },
];

export type LibPlace = { k: "home" } | { k: "lists" } | { k: "pl"; id: string; uri: string; name: string } | { k: "liked" } | { k: "tapes" } | { k: "tape"; id: string | null; name: string };

export interface Row {
  key: string;
  label: string;
  sub?: string;
  img?: string;
  on?: boolean;
  more?: boolean;
  run: () => void;
}

/** Mikser sekmesindeki sürgüler: ad, aralık, gösterim. */
const MIX_ROWS: { k: DjKey; label: string; show: (v: number) => string }[] = [
  { k: "gain", label: "Kazanç", show: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB` },
  { k: "hi", label: "Tiz", show: (v) => (v <= -29 ? "KESİK" : `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`) },
  { k: "mid", label: "Orta", show: (v) => (v <= -29 ? "KESİK" : `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`) },
  { k: "lo", label: "Bas", show: (v) => (v <= -29 ? "KESİK" : `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`) },
  { k: "filter", label: "Renk filtresi", show: (v) => (Math.abs(v) < 0.03 ? "kapalı" : v < 0 ? `boğuk %${Math.round(-v * 100)}` : `ince %${Math.round(v * 100)}`) },
  { k: "res", label: "Rezonans", show: (v) => `%${Math.round(v * 100)}` },
  { k: "drive", label: "Sürüş", show: (v) => `%${Math.round(v * 100)}` },
  { k: "crush", label: "Bit ezici", show: (v) => `%${Math.round(v * 100)}` },
  { k: "flanger", label: "Flanger", show: (v) => `%${Math.round(v * 100)}` },
  { k: "flRate", label: "Flanger hızı", show: (v) => `${(0.05 + v * 2.5).toFixed(2)} Hz` },
  { k: "gate", label: "Gate", show: (v) => `%${Math.round(v * 100)}` },
  { k: "gateMs", label: "Gate adımı", show: (v) => `${Math.round(v)} ms` },
  { k: "echo", label: "Yankı", show: (v) => `%${Math.round(v * 100)}` },
  { k: "echoMs", label: "Yankı süresi", show: (v) => `${Math.round(v)} ms` },
  { k: "echoFb", label: "Yankı tekrarı", show: (v) => `%${Math.round(v * 100)}` },
  { k: "reverb", label: "Oda", show: (v) => `%${Math.round(v * 100)}` },
  { k: "room", label: "Oda büyüklüğü", show: (v) => `%${Math.round(v * 100)}` },
  { k: "width", label: "Stereo genişlik", show: (v) => (v < 0.03 ? "mono" : `%${Math.round(v * 100)}`) },
  { k: "pan", label: "Balans", show: (v) => (Math.abs(v) < 0.03 ? "orta" : v < 0 ? `sol %${Math.round(-v * 100)}` : `sağ %${Math.round(v * 100)}`) },
];

function MixSlider({ k, label, show }: { k: DjKey; label: string; show: (v: number) => string }) {
  const p = useStore(djfx, (s) => s.p[k]);
  const eff = useStore(djfx, (s) => djEffective(s)[k]);
  const [a, b] = djRange(k);
  const step = b - a > 50 ? 1 : b - a > 10 ? 0.5 : 0.01;
  const changed = Math.abs(p - DJ_NEUTRAL[k]) > step / 2;
  return (
    <div class={`dj-mx ${changed ? "on" : ""}`}>
      <span class="dj-mx-l">{label}</span>
      <input
        type="range"
        min={a}
        max={b}
        step={step}
        value={p}
        onInput={(e) => setDj({ [k]: Number((e.target as HTMLInputElement).value) })}
        onDblClick={() => setDj({ [k]: DJ_NEUTRAL[k] })}
        title="Çift tık: başlangıç değeri"
      />
      <span class="dj-mx-v">{show(eff)}</span>
    </div>
  );
}

export function Screen({ tab, setTab, place, setPlace, sel, setSel, rowsOut, big, setBig, pos, dur, booting }: { tab: Tab; setTab: (t: Tab) => void; place: LibPlace; setPlace: (p: LibPlace) => void; sel: number; setSel: (n: number) => void; rowsOut: (r: Row[]) => void; big: boolean; setBig: (b: boolean) => void; pos: number; dur: number; booting: boolean }) {
  const now = useNow();
  const vol = useStore(settings, (s) => s.volume);
  const fx = useStore(settings, (s) => ({ mode: s.fxMode, amount: s.fxAmount, d16: s.fx16d, tempo: s.tempo }));
  const dj = useStore(djfx, (s) => s);
  const lib = useStore(library, (s) => ({ playlists: s.playlists, me: s.me }));
  const tapes = useStore(kaset, (s) => s.library);
  const kLikes = useStore(settings, (s) => s.kasetLiked);
  const likedTapes = likedKasetIds(tapes, kLikes).length;
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const shownPlace = useRef<LibPlace | null>(null);
  const shown = useRef<Row[]>([]);

  // Kitaplık ve arama satırları
  useEffect(() => {
    let dead = false;
    const set = (r: Row[]) => {
      if (dead) return;
      shown.current = r;
      setRows(r);
      rowsOut(r);
    };
    const trackRows = (ts: Track[], play: (t: Track) => void): Row[] =>
      ts.filter(Boolean).map((t, i) => ({ key: `${t.uri}:${i}`, label: t.name, sub: t.artists.map((a) => a.name).join(", "), img: bestImage(t.album?.images, 64) ?? "", on: now.item?.uri === t.uri, run: () => (play(t), setTab("now")) }));
    if (tab !== "lib") shownPlace.current = null;
    if (tab === "search") {
      const qq = q.trim();
      if (!qq) {
        set([]);
        return;
      }
      const t = setTimeout(() => {
        // Spotify geliştirici modunda aramada en çok 10 sonuç veriyor (fazlası "Invalid limit" hatası)
        sp.search(qq, ["track"], 0, 10)
          .then((r) => {
            const rows = trackRows(r.tracks?.items ?? [], (x) => playSpotify({ uris: [x.uri], radio: x }));
            set(rows.length ? rows : [{ key: "none", label: "Sonuç yok", sub: "Başka bir ad dene", run: () => {} }]);
          })
          .catch((e) => set([{ key: "err", label: "Arama yapılamadı", sub: e instanceof Error ? e.message.toLocaleLowerCase("tr-TR") : String(e), run: () => {} }]));
      }, 350);
      return () => ((dead = true), clearTimeout(t));
    }
    if (tab === "remix") return; // satırları remiks ekranı kendisi verir
    if (tab !== "lib") {
      set([]);
      return;
    }
    // Şarkı değişince yalnız işaret yenilenir: açık liste "Yükleniyor"a dönüp başa sarmasın
    const fresh = shownPlace.current !== place;
    // o yenileme başarısız olursa ekrandaki liste yerine hata yazısı gelmesin
    const failed = (label: string) => (fresh || shown.current[0]?.key === "load") && set([{ key: "err", label, run: () => setPlace({ k: "home" }) }]);
    shownPlace.current = place;
    switch (place.k) {
      case "home":
        set([
          { key: "liked", label: "Beğenilen şarkılar", sub: "Spotify'da beğendiklerin", more: true, img: "", run: () => setPlace({ k: "liked" }) },
          ...(likedTapes ? [{ key: "likedTapes", label: "Beğenilen kasetler", sub: `${likedTapes} şarkı · yalnız Naphian'da`, more: true, img: "", run: () => setPlace({ k: "tape" as const, id: LIKED_TAPE, name: "Beğenilen kasetler" }) }] : []),
          { key: "tapes", label: "Kasetler", sub: `${tapes.tracks.length} şarkı · bilgisayarındaki dosyalar`, more: true, img: "", run: () => setPlace({ k: "tapes" }) },
          ...lib.playlists.map((p) => ({ key: p.id, label: p.name, sub: p.owner.display_name ?? "Çalma listesi", img: bestImage(p.images, 64) ?? "", more: true, run: () => setPlace({ k: "pl", id: p.id, uri: p.uri, name: p.name }) })),
        ]);
        break;
      case "lists":
        setPlace({ k: "home" });
        break;
      case "pl": {
        const s = place;
        if (fresh) set([{ key: "load", label: "Yükleniyor…", run: () => {} }]);
        sp.playlistItems(s.id, 0, 100)
          .then((pg) => set([{ key: "all", label: "▶ Listeyi baştan çal", sub: s.name, run: () => (playSpotify({ contextUri: s.uri }), setTab("now")) }, ...trackRows(pg.items, (t) => playSpotify({ contextUri: s.uri, startUri: t.uri }))]))
          .catch(() => failed("Liste açılamadı"));
        break;
      }
      case "liked":
        if (fresh) set([{ key: "load", label: "Yükleniyor…", run: () => {} }]);
        Promise.all([sp.savedTracks(0, 50), sp.savedTracks(50, 50).catch(() => null)])
          .then(([a, b]) => {
            const ts = [...a.items, ...(b?.items ?? [])].filter(Boolean);
            const me = library.get().me;
            set(trackRows(ts, (t) => (me ? playSpotify({ contextUri: `spotify:user:${me.id}:collection`, startUri: t.uri }) : playSpotify({ uris: ts.map((x) => x.uri), startUri: t.uri }))));
          })
          .catch(() => failed("Beğenilenler açılamadı"));
        break;
      case "tapes":
        set([
          { key: "all", label: "Tüm kasetler", sub: `${tapes.tracks.length} şarkı`, more: true, run: () => setPlace({ k: "tape", id: null, name: "Tüm kasetler" }) },
          ...tapes.tapes.map((t) => ({ key: t.id, label: t.name, sub: `${t.track_ids.length} şarkı`, more: true, run: () => setPlace({ k: "tape", id: t.id, name: t.name }) })),
        ]);
        break;
      case "tape": {
        const id = place.id;
        const ids = tapeIds(tapes, id);
        const byId = new Map(tapes.tracks.map((t) => [t.id, t]));
        set(
          ids
            .map((i) => byId.get(i))
            .filter((t): t is NonNullable<typeof t> => !!t)
            .map((t) => ({ key: t.id, label: t.title, sub: t.artist, img: coverSrc(t) ?? "", on: now.item?.uri === `kaset:${t.id}`, run: () => (playKaset(ids, t.id, id), setTab("now")) })),
        );
        break;
      }
    }
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, place, q, lib.playlists, tapes, kLikes, now.item?.uri]);

  useEffect(() => {
    listRef.current?.querySelector(".dj-row.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel, rows]);

  const fxLabel = [fx.mode !== "off" ? FX_LIST.find((f) => f.id === fx.mode)?.label : "", fx.d16 ? "16D" : "", ...MACROS.filter((m) => (dj.macro[m.id] ?? 0) > 0.01).map((m) => m.label.toLocaleLowerCase("tr-TR"))].filter(Boolean).join(" · ");
  const crumb = place.k === "home" ? "" : place.k === "pl" || place.k === "tape" ? place.name : place.k === "liked" ? "Beğenilenler" : place.k === "tapes" ? "Kasetler" : "";

  if (booting) return <Boot />;
  return (
    <>
      <div class="dj-tabs">
        {TABS.map((t) => (
          <button key={t.id} class={`dj-tab ${tab === t.id ? "on" : ""}`} onClick={() => (setTab(t.id), t.id === "lib" && tab === "lib" && setPlace({ k: "home" }))} title={t.label}>
            <Icon name={t.icon} size={11} />
            <span>{t.label}</span>
          </button>
        ))}
        <button class="dj-tab dj-big" onClick={() => setBig(!big)} title={big ? "Ekranı küçült" : "Ekranı büyüt"}>
          <Icon name={big ? "minus" : "expand"} size={11} />
        </button>
      </div>
      <div class="dj-body-s">
        {tab === "now" ? (
          <NowScreen pos={pos} dur={dur} fxLabel={fxLabel} vol={vol} onLib={() => setTab("lib")} />
        ) : tab === "lib" || tab === "search" ? (
          <div class="dj-list" ref={listRef}>
            {tab === "search" ? <input class="dj-q" placeholder="Şarkı ya da sanatçı ara…" value={q} onInput={(e) => (setQ((e.target as HTMLInputElement).value), setSel(0))} ref={focusOnMount} /> : null}
            {tab === "lib" && crumb ? (
              <button class="dj-crumb" onClick={() => setPlace(place.k === "tape" ? { k: "tapes" } : { k: "home" })}>
                <Icon name="back" size={10} /> {crumb}
              </button>
            ) : null}
            {rows.length === 0 && tab === "lib" ? <div class="dj-empty">Burada bir şey yok</div> : null}
            {rows.map((r, i) => (
              <button key={r.key} class={`dj-row ${i === sel ? "sel" : ""} ${r.on ? "on" : ""}`} onClick={() => (setSel(i), r.run())} onMouseEnter={() => setSel(i)} tabIndex={-1}>
                {r.img !== undefined ? <span class="dj-ri">{r.img ? <img src={r.img} alt="" /> : <Icon name={r.key === "liked" || r.key === "likedTapes" ? "heart" : r.key === "tapes" || r.key === "all" ? "tape" : "disc"} size={12} />}</span> : null}
                <span class="dj-rt">
                  <b>{r.label}</b>
                  {r.sub ? <small>{r.sub}</small> : null}
                </span>
                {r.on ? <span class="dj-dot" /> : r.more ? <span class="dj-more">›</span> : null}
              </button>
            ))}
          </div>
        ) : tab === "remix" ? (
          <RemixScreen sel={sel} setSel={setSel} rowsOut={rowsOut} />
        ) : tab === "fx" ? (
          <div class="dj-list dj-pad-s">
            <div class="dj-sec">SES EFEKTİ</div>
            <div class="dj-chips">
              {FX_LIST.map((f) => (
                <button key={f.id} class={`dj-chip ${fx.mode === f.id ? "on" : ""}`} onClick={() => (setFx(f.id), osd(`EFEKT: ${f.label.toLocaleUpperCase("tr-TR")}`))} title={f.sub}>
                  {f.label}
                </button>
              ))}
              <button class={`dj-chip ${fx.d16 ? "on" : ""}`} onClick={() => setFx16d(!fx.d16)} title="Ses kafanın etrafında döner">
                16D
              </button>
            </div>
            <div class="dj-mx">
              <span class="dj-mx-l">Etkisi</span>
              <input type="range" min={0} max={1} step={0.01} value={fx.amount} onInput={(e) => setFx(settings.get().fxMode, Number((e.target as HTMLInputElement).value))} />
              <span class="dj-mx-v">%{Math.round(fx.amount * 100)}</span>
            </div>
            <div class="dj-sec">HIZ · yalnız kasetlerde</div>
            <div class="dj-chips">
              <button class={`dj-chip ${fx.tempo === "slowrev" ? "on" : ""}`} onClick={() => (pressSlowed(), osd(TEMPO[settings.get().tempo].label.toUpperCase()))} title="Yavaş, kalın, yankılı">
                Slowed + Reverb
              </button>
              <button class={`dj-chip ${isFast(fx.tempo) ? "on" : ""}`} onClick={() => (pressSpeedUp(), osd(TEMPO[settings.get().tempo].label.toUpperCase()))} title="Bastıkça: Speed Up + Reverb, Speed Up, Normal">
                {speedUpLabel(fx.tempo)}
              </button>
            </div>
            <div class="dj-sec">HAZIR KARIŞIMLAR · tıkla aç/kapa, sürgüyle miktar</div>
            {MACROS.map((m) => {
              const v = dj.macro[m.id] ?? 0;
              return (
                <div key={m.id} class={`dj-mx ${v > 0.01 ? "on" : ""}`}>
                  <button class={`dj-chip sm ${v > 0.01 ? "on" : ""}`} onClick={() => (setMacro(m.id, v > 0.01 ? 0 : 0.8), osd(`${m.label} ${v > 0.01 ? "KAPALI" : "AÇIK"}`))} title={m.desc}>
                    {m.label}
                  </button>
                  <input type="range" min={0} max={1} step={0.01} value={v} onInput={(e) => setMacro(m.id, Number((e.target as HTMLInputElement).value))} />
                  <span class="dj-mx-v">{v > 0.01 ? `%${Math.round(v * 100)}` : m.desc}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div class="dj-list dj-pad-s">
            <button class="dj-reset" onClick={() => (resetDj(), osd("MİKSER SIFIRLANDI"))}>
              <Icon name="refresh" size={10} /> Mikseri sıfırla
            </button>
            {MIX_ROWS.map((r) => (
              <MixSlider key={r.k} {...r} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function Boot() {
  const lines = ["NAPHIAN DJ-2 · ÖZ DENETİM", "DECK A ........... TAMAM", "DECK B ........... TAMAM", "MİKSER ........... TAMAM", "SES MOTORU ....... TAMAM"];
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((v) => v + 1), 300);
    return () => clearInterval(t);
  }, []);
  return (
    <div class="dj-boot">
      <span class="dj-boot-logo">NAPHIAN</span>
      <div class="dj-boot-lines">
        {lines.slice(0, n).map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div class="dj-boot-bar">
        <i style={{ width: `${Math.min(100, (n / lines.length) * 100)}%` }} />
      </div>
    </div>
  );
}

function NowScreen({ pos, dur, fxLabel, vol, onLib }: { pos: number; dur: number; fxLabel: string; vol: number; onLib: () => void }) {
  const now = useNow();
  const it = now.item;
  if (!it)
    return (
      <div class="dj-now empty" onClick={onLib}>
        <b>Çalan bir şey yok</b>
        <small>KİTAPLIK sekmesinden bir liste ya da kaset seç</small>
      </div>
    );
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  return (
    <div class="dj-now">
      <div class="dj-now-top">
        <div class="dj-art">{it.cover ? <img src={it.cover} alt="" /> : <Icon name="disc" size={36} />}</div>
        <div class="dj-meta">
          <small>
            {now.source === "kaset" ? "KASET" : "SPOTIFY"} · {now.playing ? "ÇALIYOR" : "DURDU"} · SES {vol}
          </small>
          <b>{it.name}</b>
          <span>{it.artists.map((a) => a.name).join(", ")}</span>
          <em>{fxLabel || "efekt yok"}</em>
        </div>
      </div>
      <div class="dj-wave">
        <Spectrum bars={40} height={30} segs={8} class="dj-spec" />
      </div>
      <div
        class="dj-prog"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          if (dur) seek(((e.clientX - r.left) / r.width) * dur);
        }}
      >
        <i style={{ width: `${pct}%` }} />
        <span class="dj-ph" style={{ left: `${pct}%` }} />
      </div>
      <div class="dj-times">
        <span>{fmtTime(pos)}</span>
        <span class="dj-tr">
          <button onClick={() => prev()} title="Önceki şarkı" tabIndex={-1}>
            <Icon name="prev" size={11} />
          </button>
          <button class="pp" onClick={() => togglePlay()} title={now.playing ? "Duraklat" : "Çal"} tabIndex={-1}>
            <Icon name={now.playing ? "pause" : "play"} size={13} />
          </button>
          <button onClick={() => next()} title="Sonraki şarkı" tabIndex={-1}>
            <Icon name="next" size={11} />
          </button>
        </span>
        <span>−{fmtTime(Math.max(0, dur - pos))}</span>
      </div>
    </div>
  );
}
