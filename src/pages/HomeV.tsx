// Ana sayfa yerleşim önizlemeleri (?homeV=1..5). Yalnızca tasarım seçimi için.
import { Cover } from "../components/common";
import { Icon } from "../components/Icon";
import { bestImage } from "../lib/spotify";
import type { Artist, Playlist, Track } from "../lib/types";
import "./homev.css";
import { V2s } from "./HomeV2";
import { V3s } from "./HomeV3";
import { V4s } from "./HomeV4";

export type D = { recent: Track[]; topTracks: Track[]; topArtists: Artist[]; playlists: Playlist[]; albums: any[]; name: string; greet: string };

export const CHIPS = ["Tümü", "Müzik", "Podcastler", "Kasetler"];
export const artistsOf = (t: Track) => t.artists.map((a) => a.name).join(", ");
export const n2 = (i: number) => String(i + 1).padStart(2, "0");

export function Chips({ cls = "" }: { cls?: string }) {
  return (
    <div class={`home-chips ${cls}`}>
      {CHIPS.map((c, i) => (
        <button class={`pill ${i === 0 ? "on" : ""}`}>{c}</button>
      ))}
    </div>
  );
}

export function Head({ t, more = true }: { t: string; more?: boolean }) {
  return (
    <div class="hv-head">
      <h2>{t}</h2>
      <span class="hv-rule" />
      {more ? (
        <div class="hv-nav">
          <button>‹</button>
          <button>›</button>
          <a>TÜMÜ</a>
        </div>
      ) : null}
    </div>
  );
}

export function Disc({ img, title, sub, i, round }: { img?: string; title: string; sub?: string; i: number; round?: boolean }) {
  return (
    <div class="hv-disc">
      <div class="hv-art">
        <Cover src={img} size="100%" round={round} />
        <button class="hv-play">
          <Icon name="play" size={16} />
        </button>
      </div>
      <div class="hv-dno">
        DISC {n2(i)} <i />
      </div>
      <div class="hv-t">{title}</div>
      {sub ? <div class="hv-s">{sub}</div> : null}
    </div>
  );
}

export function Row({ items, cls = "" }: { items: { img?: string; title: string; sub?: string; round?: boolean }[]; cls?: string }) {
  return (
    <div class={`hv-row ${cls}`}>
      {items.map((x, i) => (
        <Disc {...x} i={i} />
      ))}
    </div>
  );
}

export const tr = (ts: Track[]) => ts.map((t) => ({ img: bestImage(t.album?.images), title: t.name, sub: artistsOf(t) }));
export const ar = (as: Artist[]) => as.map((a) => ({ img: bestImage(a.images), title: a.name, sub: "Sanatçı", round: true }));
export const pl = (ps: Playlist[]) => ps.map((p) => ({ img: bestImage(p.images), title: p.name, sub: p.owner.display_name ?? "" }));

/* 1 — Kaldığın yerden: büyük ön panel + tek sıra raflar */
function V1(d: D) {
  const t = d.recent[0];
  return (
    <div class="hv hv1">
      <div class="hv1-top">
        <Chips />
        <h1 class="page-title greet">{d.greet}</h1>
      </div>
      <div class="hv1-hero">
        <div class="hv1-now">
          <Cover src={bestImage(t.album?.images)} size={196} />
          <div class="hv1-info">
            <div class="hv-vfdlabel">● KALDIĞIN YERDEN</div>
            <div class="hv1-title">{t.name}</div>
            <div class="hv1-sub">
              {artistsOf(t)} · {t.album?.name}
            </div>
            <div class="hv1-bar">
              <span style={{ width: "42%" }} />
            </div>
            <div class="hv1-btns">
              <button class="btn primary">▶ DEVAM ET</button>
              <button class="btn">ALBÜME GİT</button>
            </div>
          </div>
        </div>
        <div class="hv1-pins">
          <div class="hv-vfdlabel">SABİTLENENLER</div>
          {d.playlists.slice(0, 6).map((p, i) => (
            <div class="hv1-pin">
              <span class="hv-pn">P{i + 1}</span>
              <Cover src={bestImage(p.images, 64)} size={34} />
              <span class="hv1-pname">{p.name}</span>
              <Icon name="play" size={12} />
            </div>
          ))}
        </div>
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row items={tr(d.recent.slice(1, 9))} />
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 2 — Hafıza tuşları: radyo preset şeridi + kompakt raflar */
function V2(d: D) {
  return (
    <div class="hv hv2">
      <div class="hv2-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <div class="hv2-strip">
        <div class="hv2-lab">
          MEMORY
          <small>PRESET 1–8</small>
        </div>
        {d.playlists.slice(0, 8).map((p, i) => (
          <div class={`hv2-key ${i === 0 ? "on" : ""}`}>
            <div class="hv2-cap">
              <Cover src={bestImage(p.images, 120)} size="100%" />
            </div>
            <div class="hv2-num">
              <i />
              {i + 1}
            </div>
            <div class="hv2-name">{p.name}</div>
          </div>
        ))}
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row cls="sm" items={tr(d.recent.slice(0, 8))} />
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row cls="sm" items={tr(d.topTracks.slice(0, 8))} />
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 3 — Rack modülleri: iki sütun VFD liste + liste tablosu */
function V3(d: D) {
  return (
    <div class="hv hv3">
      <div class="hv3-top">
        <div class="hv3-lcd">
          <div class="hv3-greet">{d.greet.toLocaleUpperCase("tr-TR")}</div>
          <div class="hv3-stat">
            BUGÜN 23 ŞARKI · 1 SA 12 DK · EN ÇOK: {d.topArtists[0]?.name.toLocaleUpperCase("tr-TR")}
          </div>
        </div>
        <Chips cls="col" />
      </div>
      <div class="hv3-pins">
        {d.playlists.slice(0, 8).map((p) => (
          <div class="quick">
            <img src={bestImage(p.images, 64)} />
            <span>{p.name}</span>
          </div>
        ))}
      </div>
      <div class="hv3-grid">
        <section class="hv3-mod">
          <i class="sc tl" />
          <i class="sc tr" />
          <div class="hv3-mh">
            SON ÇALINANLAR <a>TÜMÜ ›</a>
          </div>
          {d.recent.slice(0, 7).map((t, i) => (
            <div class="hv3-li">
              <span class="hv3-no">{n2(i)}</span>
              <Cover src={bestImage(t.album?.images, 64)} size={40} />
              <div class="hv3-tx">
                <b>{t.name}</b>
                <small>{artistsOf(t)}</small>
              </div>
              <span class="hv3-ago">{["2 DK", "9 DK", "21 DK", "1 SA", "2 SA", "DÜN", "DÜN"][i]}</span>
            </div>
          ))}
        </section>
        <section class="hv3-mod">
          <i class="sc tl" />
          <i class="sc tr" />
          <div class="hv3-mh">
            BU ARALAR ÇOK DİNLEDİKLERİN <a>TÜMÜ ›</a>
          </div>
          {d.topTracks.slice(0, 7).map((t, i) => (
            <div class="hv3-li chart">
              <span class="hv3-rank">#{n2(i)}</span>
              <Cover src={bestImage(t.album?.images, 64)} size={40} />
              <div class="hv3-tx">
                <b>{t.name}</b>
                <small>{artistsOf(t)}</small>
              </div>
              <span class="hv3-meter">
                <span style={{ width: `${96 - i * 11}%` }} />
              </span>
            </div>
          ))}
        </section>
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 4 — Mozaik: farklı boyda modüllerden oluşan pano */
function V4(d: D) {
  const t = d.recent[0];
  return (
    <div class="hv hv4">
      <div class="hv4-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <div class="hv4-bento">
        <div class="hv4-tile big">
          <img class="hv4-bg" src={bestImage(t.album?.images)} />
          <div class="hv4-over">
            <div class="hv-vfdlabel">● SON ÇALINAN</div>
            <div class="hv4-bt">{t.name}</div>
            <div class="hv4-bs">{artistsOf(t)}</div>
            <button class="btn primary">▶ ÇAL</button>
          </div>
        </div>
        <div class="hv4-tile pins">
          <div class="hv4-h">SABİTLENENLER</div>
          <div class="hv4-pg">
            {d.playlists.slice(0, 4).map((p) => (
              <div class="hv4-p">
                <Cover src={bestImage(p.images, 64)} size={40} />
                <span>{p.name}</span>
              </div>
            ))}
          </div>
        </div>
        <div class="hv4-tile artist">
          <div class="hv4-h">EN ÇOK DİNLEDİĞİN SANATÇI</div>
          <Cover src={bestImage(d.topArtists[0]?.images)} size={120} round />
          <b>{d.topArtists[0]?.name}</b>
          <small>Bu ay 64 kez</small>
        </div>
        <div class="hv4-tile list">
          <div class="hv4-h">BU HAFTANIN LİSTESİ</div>
          <div class="hv4-lg">
          {d.topTracks.slice(0, 5).map((x, i) => (
            <div class="hv4-li">
              <span>{i + 1}</span>
              <Cover src={bestImage(x.album?.images, 64)} size={34} />
              <div>
                <b>{x.name}</b>
                <small>{artistsOf(x)}</small>
              </div>
            </div>
          ))}
          </div>
        </div>
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row items={tr(d.recent.slice(1, 9))} />
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row items={tr(d.topTracks.slice(5, 12))} />
    </div>
  );
}

/* 5 — Kaynak seçici sol kolon + plak kılıfı rafları */
function Sleeve({ img, title, sub }: { img?: string; title: string; sub?: string }) {
  return (
    <div class="hv5-sl">
      <div class="hv5-pack">
        <div class="hv5-rec">
          <span style={{ backgroundImage: `url(${img})` }} />
        </div>
        <div class="hv5-cv">
          <Cover src={img} size="100%" />
        </div>
      </div>
      <div class="hv-t">{title}</div>
      {sub ? <div class="hv-s">{sub}</div> : null}
    </div>
  );
}
function V5(d: D) {
  return (
    <div class="hv hv5">
      <aside class="hv5-side">
        <div class="hv5-clock">
          <small>{d.greet.split(",")[0].toLocaleUpperCase("tr-TR")}</small>
          <b>{d.name.toLocaleUpperCase("tr-TR")}</b>
          <span>CMT 28 KAS · 14:26</span>
        </div>
        <div class="hv5-src">
          <div class="hv-vfdlabel">KAYNAK</div>
          {CHIPS.map((c, i) => (
            <button class={i === 0 ? "on" : ""}>
              <i />
              {c}
            </button>
          ))}
        </div>
        <div class="hv5-pins">
          <div class="hv-vfdlabel">HIZLI ERİŞİM</div>
          <div class="hv5-pg">
            {d.playlists.slice(0, 6).map((p) => (
              <Cover src={bestImage(p.images, 120)} size="100%" />
            ))}
          </div>
        </div>
      </aside>
      <div class="hv5-main">
        <Head t="SON ÇALINANLAR" />
        <div class="hv5-row">
          {tr(d.recent.slice(0, 6)).map((x) => (
            <Sleeve {...x} />
          ))}
        </div>
        <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
        <div class="hv5-row">
          {tr(d.topTracks.slice(0, 6)).map((x) => (
            <Sleeve {...x} />
          ))}
        </div>
        <Head t="ÇALMA LİSTELERİN" />
        <div class="hv5-row">
          {pl(d.playlists.slice(0, 6)).map((x) => (
            <Sleeve {...x} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeV({ n, d }: { n: number; d: D }) {
  if (!d.recent.length) return <div class="page" />;
  return <div class="page home">{[V1, V2, V3, V4, V5, ...V2s, ...V3s, ...V4s][n - 1](d)}</div>;
}
