// Ana sayfa önizlemeleri, dördüncü tur: 3 (Rack modülleri) çeşitlemeleri (?homeV=26..35).
import { Cover } from "../components/common";
import { bestImage } from "../lib/spotify";
import type { Artist, Playlist, Track } from "../lib/types";
import { CHIPS, Chips, Head, Row, artistsOf, n2, ar, type D } from "./HomeV";
import "./homev4.css";

const up = (s: string) => s.toLocaleUpperCase("tr-TR");
const AGO = ["2 DK", "9 DK", "21 DK", "1 SA", "2 SA", "DÜN", "DÜN", "DÜN", "2 GÜN", "2 GÜN"];

type Kind = "recent" | "top" | "artist" | "pl";
type It = { img?: string; a: string; b: string; right?: any; round?: boolean };

const items = (d: D, k: Kind, n: number): It[] => {
  if (k === "recent") return d.recent.slice(0, n).map((t, i) => ({ img: bestImage(t.album?.images, 64), a: t.name, b: artistsOf(t), right: <span class="hv3-ago">{AGO[i]}</span> }));
  if (k === "top")
    return d.topTracks.slice(0, n).map((t, i) => ({
      img: bestImage(t.album?.images, 64),
      a: t.name,
      b: artistsOf(t),
      right: (
        <span class="hv3-meter">
          <span style={{ width: `${96 - i * 9}%` }} />
        </span>
      ),
    }));
  if (k === "artist") return d.topArtists.slice(0, n).map((x: Artist, i) => ({ img: bestImage(x.images, 64), a: x.name, b: `${64 - i * 7} dinleme`, round: true }));
  return d.playlists.slice(0, n).map((p: Playlist, i) => ({ img: bestImage(p.images, 64), a: p.name, b: p.owner.display_name ?? "", right: <span class="hv3-ago">P{i + 1}</span> }));
};

function Li({ it, i, rank, size = 40 }: { it: It; i: number; rank?: boolean; size?: number }) {
  return (
    <div class={`hv3-li ${rank ? "chart" : ""}`}>
      {rank ? <span class="hv3-rank">#{n2(i)}</span> : <span class="hv3-no">{n2(i)}</span>}
      <Cover src={it.img} size={size} round={it.round} />
      <div class="hv3-tx">
        <b>{it.a}</b>
        <small>{it.b}</small>
      </div>
      {it.right}
    </div>
  );
}

function Mod({ title, its, rank, cls = "", size, cols = 1 }: { title: string; its: It[]; rank?: boolean; cls?: string; size?: number; cols?: number }) {
  return (
    <section class={`hv3-mod ${cls}`}>
      <i class="sc tl" />
      <i class="sc tr" />
      <div class="hv3-mh">
        {title} <a>TÜMÜ ›</a>
      </div>
      <div class="v4-lw" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {its.map((it, i) => (
          <Li it={it} i={i} rank={rank} size={size} />
        ))}
      </div>
    </section>
  );
}

function Lcd({ d, extra }: { d: D; extra?: any }) {
  return (
    <div class="hv3-lcd">
      <div class="hv3-greet">{up(d.greet)}</div>
      <div class="hv3-stat">BUGÜN 23 ŞARKI · 1 SA 12 DK · EN ÇOK: {up(d.topArtists[0]?.name ?? "")}</div>
      {extra}
    </div>
  );
}

function Pins({ d, n = 8, cls = "" }: { d: D; n?: number; cls?: string }) {
  return (
    <div class={`hv3-pins ${cls}`}>
      {d.playlists.slice(0, n).map((p) => (
        <div class="quick">
          <img src={bestImage(p.images, 64)} />
          <span>{p.name}</span>
        </div>
      ))}
    </div>
  );
}

function TopBar({ d }: { d: D }) {
  return (
    <div class="hv3-top">
      <Lcd d={d} />
      <Chips cls="col" />
    </div>
  );
}

/* 26 — Üç sütun modül */
function V26(d: D) {
  return (
    <div class="hv hv3">
      <TopBar d={d} />
      <Pins d={d} />
      <div class="v4-g3">
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 8)} />
        <Mod title="ÇOK DİNLEDİKLERİN" its={items(d, "top", 8)} rank />
        <Mod title="SANATÇILARIN" its={items(d, "artist", 8)} />
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 27 — LCD'de spektrum + iri kapaklı modüller */
function V27(d: D) {
  const bars = Array.from({ length: 48 }, (_, i) => 20 + Math.abs(Math.sin(i * 0.5) * 55 + Math.cos(i * 0.21) * 20));
  return (
    <div class="hv hv3">
      <div class="hv3-top">
        <Lcd
          d={d}
          extra={
            <div class="v4-spec">
              {bars.map((h) => (
                <span style={{ height: `${Math.min(h, 100)}%` }} />
              ))}
            </div>
          }
        />
        <Chips cls="col" />
      </div>
      <div class="v4-presets">
        {d.playlists.slice(0, 8).map((p, i) => (
          <div class={`v4-pre ${i === 0 ? "on" : ""}`}>
            <em>{i + 1}</em>
            <img src={bestImage(p.images, 64)} />
            <span>{p.name}</span>
          </div>
        ))}
      </div>
      <div class="hv3-grid">
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 6)} size={56} cls="big" />
        <Mod title="BU ARALAR ÇOK DİNLEDİKLERİN" its={items(d, "top", 6)} rank size={56} cls="big" />
      </div>
    </div>
  );
}

/* 28 — Tam genişlik, içte iki sütun */
function V28(d: D) {
  return (
    <div class="hv hv3">
      <TopBar d={d} />
      <Pins d={d} />
      <Mod title="SON ÇALINANLAR" its={items(d, "recent", 8)} cols={2} />
      <Mod title="BU ARALAR ÇOK DİNLEDİKLERİN" its={items(d, "top", 8)} cols={2} rank />
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 29 — Sol büyük modül, sağ dar kolon */
function V29(d: D) {
  return (
    <div class="hv hv3">
      <TopBar d={d} />
      <div class="v4-split">
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 10)} size={46} />
        <div class="v4-col">
          <Mod title="SABİTLENENLER" its={items(d, "pl", 6)} size={32} cls="slim" />
          <Mod title="ÇOK DİNLEDİKLERİN" its={items(d, "top", 5)} rank size={32} cls="slim" />
        </div>
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 30 — Sekmeli tek modül */
function V30(d: D) {
  return (
    <div class="hv hv3">
      <TopBar d={d} />
      <Pins d={d} />
      <section class="hv3-mod v4-tabbed">
        <i class="sc tl" />
        <i class="sc tr" />
        <div class="v4-tabs">
          {["SON ÇALINANLAR", "ÇOK DİNLEDİKLERİN", "SANATÇILAR", "ALBÜMLER"].map((t, i) => (
            <button class={i === 1 ? "on" : ""}>
              <i />
              {t}
            </button>
          ))}
        </div>
        <div class="v4-lw" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
          {items(d, "top", 10).map((it, i) => (
            <Li it={it} i={i} rank size={44} />
          ))}
        </div>
      </section>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 31 — Amber ekran */
function V31(d: D) {
  return (
    <div class="hv hv3 v4-amber">
      <TopBar d={d} />
      <Pins d={d} />
      <div class="hv3-grid">
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 7)} />
        <Mod title="BU ARALAR ÇOK DİNLEDİKLERİN" its={items(d, "top", 7)} rank />
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 32 — Her modülün başında öne çıkan kayıt */
function Feat({ title, t, label, rest, rank }: { title: string; t: Track; label: string; rest: It[]; rank?: boolean }) {
  return (
    <section class="hv3-mod">
      <i class="sc tl" />
      <i class="sc tr" />
      <div class="hv3-mh">
        {title} <a>TÜMÜ ›</a>
      </div>
      <div class="v4-feat">
        <Cover src={bestImage(t.album?.images)} size={120} />
        <div>
          <div class="hv-vfdlabel">{label}</div>
          <b>{up(t.name)}</b>
          <small>{artistsOf(t)}</small>
          <button class="btn primary">▶ ÇAL</button>
        </div>
      </div>
      <div class="v4-lw">
        {rest.map((it, i) => (
          <Li it={it} i={i + 1} rank={rank} size={36} />
        ))}
      </div>
    </section>
  );
}
function V32(d: D) {
  return (
    <div class="hv hv3">
      <TopBar d={d} />
      <Pins d={d} />
      <div class="hv3-grid">
        <Feat title="SON ÇALINANLAR" t={d.recent[0]} label="● AZ ÖNCE" rest={items(d, "recent", 6).slice(1)} />
        <Feat title="BU ARALAR ÇOK DİNLEDİKLERİN" t={d.topTracks[0]} label="★ NUMARA 1" rest={items(d, "top", 6).slice(1)} rank />
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 33 — Sabitlenenler de modül: üç sütun, ince başlık şeridi */
function V33(d: D) {
  return (
    <div class="hv hv3">
      <div class="v4-strip">
        <div class="v4-sg">{up(d.greet)}</div>
        <div class="v4-ss">23 ŞARKI · 1 SA 12 DK</div>
        <Chips />
      </div>
      <div class="v4-g3">
        <Mod title="SABİTLENENLER" its={items(d, "pl", 8)} />
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 8)} />
        <Mod title="ÇOK DİNLEDİKLERİN" its={items(d, "top", 8)} rank />
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 34 — Döner kaynak düğmesi + albüm modülü */
function V34(d: D) {
  return (
    <div class="hv hv3">
      <div class="hv3-top">
        <Lcd d={d} />
        <div class="v4-rot">
          <div class="v4-knob" />
          {CHIPS.map((c, i) => (
            <span class={`v4-rl p${i} ${i === 0 ? "on" : ""}`}>{up(c)}</span>
          ))}
        </div>
      </div>
      <Pins d={d} />
      <div class="hv3-grid">
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 6)} />
        <Mod title="BU ARALAR ÇOK DİNLEDİKLERİN" its={items(d, "top", 6)} rank />
      </div>
      <section class="hv3-mod">
        <i class="sc tl" />
        <i class="sc tr" />
        <div class="hv3-mh">
          KAYDETTİĞİN ALBÜMLER <a>TÜMÜ ›</a>
        </div>
        <div class="v4-albums">
          {d.albums.slice(0, 8).map((a: any) => (
            <div class="v4-al">
              <Cover src={bestImage(a.images, 120)} size="100%" />
              <b>{up(a.name)}</b>
              <small>{a.artists?.map((x: any) => x.name).join(", ")}</small>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* 35 — 2×2 modül ızgarası */
function V35(d: D) {
  return (
    <div class="hv hv3">
      <TopBar d={d} />
      <div class="v4-g22">
        <Mod title="SON ÇALINANLAR" its={items(d, "recent", 6)} />
        <Mod title="ÇOK DİNLEDİKLERİN" its={items(d, "top", 6)} rank />
        <Mod title="SABİTLENENLER" its={items(d, "pl", 6)} />
        <Mod title="SANATÇILARIN" its={items(d, "artist", 6)} />
      </div>
    </div>
  );
}

export const V4s = [V26, V27, V28, V29, V30, V31, V32, V33, V34, V35];
