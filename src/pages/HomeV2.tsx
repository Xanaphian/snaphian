// Ana sayfa yerleşim önizlemeleri, ikinci tur (?homeV=6..15).
import { Cover } from "../components/common";
import { Icon } from "../components/Icon";
import { bestImage } from "../lib/spotify";
import type { Track } from "../lib/types";
import { CHIPS, Chips, Head, Row, artistsOf, n2, tr, ar, type D } from "./HomeV";
import "./homev2.css";

const img = (t: Track, s?: number) => bestImage(t.album?.images, s);
const up = (s: string) => s.toLocaleUpperCase("tr-TR");

/* 6 — Kaset duvarı */
function Tape({ t, i }: { t: Track; i: number }) {
  return (
    <div class="v6-tape">
      <div class="v6-label">
        <span class="v6-side">{i % 2 ? "B" : "A"}</span>
        <span class="v6-name">{t.name}</span>
      </div>
      <div class="v6-win">
        <Cover src={img(t, 120)} size="100%" />
        <i class="v6-reel l" />
        <i class="v6-reel r" />
      </div>
      <div class="v6-foot">{artistsOf(t)}</div>
    </div>
  );
}
function V6(d: D) {
  return (
    <div class="hv v6">
      <div class="v6-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <Head t="SON ÇALINANLAR" />
      <div class="v6-wall">{d.recent.slice(0, 8).map((t, i) => <Tape t={t} i={i} />)}</div>
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <div class="v6-wall">{d.topTracks.slice(0, 8).map((t, i) => <Tape t={t} i={i + 1} />)}</div>
    </div>
  );
}

/* 7 — Jukebox: ortada döner kapak akışı + seçim tuşları */
function V7(d: D) {
  const r = d.recent.slice(0, 7);
  return (
    <div class="hv v7">
      <div class="v7-top">
        <Chips />
      </div>
      <div class="v7-arch">
        <div class="v7-title">{up(d.greet)}</div>
        <div class="v7-flow">
          {r.map((t, i) => {
            const k = i - 3;
            return (
              <div class="v7-c" style={{ transform: `translateX(${k * 150}px) translateZ(${-Math.abs(k) * 120}px) rotateY(${-k * 32}deg)`, zIndex: 10 - Math.abs(k) }}>
                <Cover src={img(t)} size="100%" />
              </div>
            );
          })}
        </div>
        <div class="v7-now">
          <b>{r[3].name}</b>
          <span>{artistsOf(r[3])}</span>
        </div>
      </div>
      <div class="v7-keys">
        {d.playlists.slice(0, 8).map((p, i) => (
          <div class="v7-k">
            <span class="v7-code">{"AB"[Math.floor(i / 4)]}{(i % 4) + 1}</span>
            <span class="v7-kn">{p.name}</span>
          </div>
        ))}
      </div>
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row cls="sm" items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 8 — Mikser kanalları */
function V8(d: D) {
  return (
    <div class="hv v8">
      <div class="v8-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <div class="v8-desk">
        {d.playlists.slice(0, 8).map((p, i) => (
          <div class="v8-ch">
            <div class="v8-no">CH {i + 1}</div>
            <Cover src={bestImage(p.images, 120)} size="100%" />
            <div class="v8-knobs">
              <i style={{ transform: `rotate(${-60 + i * 23}deg)` }} />
              <i style={{ transform: `rotate(${40 - i * 17}deg)` }} />
            </div>
            <div class="v8-fader">
              <span class="v8-led">
                {Array.from({ length: 10 }, (_, k) => (
                  <b class={k < 10 - ((i * 3) % 7) ? "on" : ""} />
                ))}
              </span>
              <span class="v8-track">
                <em style={{ bottom: `${20 + ((i * 29) % 60)}%` }} />
              </span>
            </div>
            <div class="v8-name">{p.name}</div>
          </div>
        ))}
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row cls="sm" items={tr(d.recent.slice(0, 8))} />
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row cls="sm" items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 9 — Spektrum: büyük analizör + çubuk grafik */
function V9(d: D) {
  const bars = Array.from({ length: 64 }, (_, i) => 18 + Math.abs(Math.sin(i * 0.43) * 60 + Math.cos(i * 0.17) * 22));
  return (
    <div class="hv v9">
      <div class="v9-scr">
        <div class="v9-row">
          <div>
            <div class="v9-g">{up(d.greet)}</div>
            <div class="v9-s">BU HAFTA 412 DAKİKA · 38 SANATÇI · EN ÇOK 21:00–23:00</div>
          </div>
          <Chips />
        </div>
        <div class="v9-spec">
          {bars.map((h) => (
            <span style={{ height: `${Math.min(h, 100)}%` }} />
          ))}
        </div>
      </div>
      <div class="v9-cols">
        <section class="v9-box">
          <div class="v9-h">BU ARALAR ÇOK DİNLEDİKLERİN</div>
          {d.topTracks.slice(0, 8).map((t, i) => (
            <div class="v9-bar">
              <span class="v9-i">{n2(i)}</span>
              <Cover src={img(t, 64)} size={34} />
              <div class="v9-bt">
                <b>{t.name}</b>
                <span class="v9-meter">
                  <span style={{ width: `${98 - i * 10}%` }} />
                </span>
              </div>
              <span class="v9-c">{48 - i * 5}×</span>
            </div>
          ))}
        </section>
        <section class="v9-box">
          <div class="v9-h">SANATÇILARIN</div>
          <div class="v9-ag">
            {d.topArtists.slice(0, 6).map((a) => (
              <div class="v9-a">
                <Cover src={bestImage(a.images, 120)} size={88} round />
                <b>{a.name}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row cls="sm" items={tr(d.recent.slice(0, 8))} />
    </div>
  );
}

/* 10 — Zaman çizelgesi: dinleme günlüğü */
function V10(d: D) {
  const times = ["14:31", "14:27", "14:22", "13:58", "13:51", "11:04", "10:58", "DÜN 23:40", "DÜN 23:36"];
  return (
    <div class="hv v10">
      <div class="v10-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <div class="v10-grid">
        <section class="v10-log">
          <div class="v10-h">DİNLEME GÜNLÜĞÜ</div>
          {d.recent.slice(0, 9).map((t, i) => (
            <div class={`v10-e ${i === 0 ? "now" : ""}`}>
              <span class="v10-t">{times[i]}</span>
              <span class="v10-dot" />
              <Cover src={img(t, 64)} size={46} />
              <div class="v10-x">
                <b>{t.name}</b>
                <small>
                  {artistsOf(t)} · {t.album?.name}
                </small>
              </div>
              {i === 0 ? <span class="v10-live">ŞİMDİ</span> : <Icon name="play" size={14} />}
            </div>
          ))}
        </section>
        <aside class="v10-side">
          <div class="v10-h">SABİTLENENLER</div>
          <div class="v10-pg">
            {d.playlists.slice(0, 6).map((p) => (
              <div class="v10-p">
                <Cover src={bestImage(p.images, 120)} size="100%" />
                <span>{p.name}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* 11 — CD rafı: sırtlar */
function V11(d: D) {
  const hues = ["#2b2d31", "#3a2a22", "#1f2b2a", "#2d2433", "#33301f", "#1e2633", "#332020", "#24301f"];
  const spines = [...d.recent, ...d.topTracks].slice(0, 22);
  return (
    <div class="hv v11">
      <div class="v11-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <div class="v11-feat">
        {d.recent.slice(0, 3).map((t, i) => (
          <div class="v11-case">
            <div class="v11-jc">
              <Cover src={img(t)} size="100%" />
            </div>
            <div>
              <div class="hv-vfdlabel">{["ŞU AN", "AZ ÖNCE", "BUGÜN"][i]}</div>
              <b>{t.name}</b>
              <small>{artistsOf(t)}</small>
            </div>
          </div>
        ))}
      </div>
      <Head t="RAFIN · SON ÇALINANLAR VE FAVORİLER" />
      <div class="v11-shelf">
        {spines.map((t, i) => (
          <div class={`v11-sp ${i === 4 ? "out" : ""}`} style={{ background: hues[i % hues.length] }}>
            <i style={{ backgroundImage: `url(${img(t, 64)})` }} />
            <span>{up(t.name)}</span>
            <em>{artistsOf(t)}</em>
          </div>
        ))}
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 12 — Makaralı teyp başlığı */
function V12(d: D) {
  const t = d.recent[0];
  return (
    <div class="hv v12">
      <div class="v12-deck">
        <div class="v12-reel">
          <span style={{ backgroundImage: `url(${img(t)})` }} />
        </div>
        <div class="v12-mid">
          <Chips />
          <div class="v12-lcd">
            <div class="hv-vfdlabel">{up(d.greet)} · KALDIĞIN YER</div>
            <b>{up(t.name)}</b>
            <small>{up(artistsOf(t))}</small>
            <div class="v12-cnt">
              <span>0</span>
              <span>4</span>
              <span>1</span>
              <span>2</span>
            </div>
          </div>
          <div class="v12-btns">
            {["◀◀", "▶", "■", "▶▶", "●"].map((b, i) => (
              <button class={i === 1 ? "on" : ""}>{b}</button>
            ))}
          </div>
        </div>
        <div class="v12-reel">
          <span style={{ backgroundImage: `url(${img(d.recent[1])})` }} />
        </div>
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row items={tr(d.recent.slice(1, 9))} />
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 13 — Bant seçici: büyük kadran + iri kartlar */
function V13(d: D) {
  return (
    <div class="hv v13">
      <div class="v13-dial">
        <div class="v13-g">{d.greet}</div>
        <div class="v13-band">
          <div class="v13-scale">
            {Array.from({ length: 41 }, (_, i) => (
              <i class={i % 5 ? "" : "big"} />
            ))}
          </div>
          <div class="v13-marks">
            {CHIPS.map((c, i) => (
              <span class={i === 1 ? "on" : ""}>{up(c)}</span>
            ))}
          </div>
          <div class="v13-needle" />
        </div>
        <div class="v13-knob" />
      </div>
      <Head t="SENİN İÇİN" />
      <div class="v13-big">
        {[...d.playlists.slice(0, 2), ...d.playlists.slice(4, 6)].map((p, i) => (
          <div class="v13-card">
            <Cover src={bestImage(p.images)} size="100%" />
            <div class="v13-ov">
              <div class="hv-vfdlabel">{["SON DİNLEDİĞİN", "SIK ÇALDIĞIN", "YENİ EKLENEN", "PAZAR"][i]}</div>
              <b>{p.name}</b>
              <small>{(p as any).items?.total ?? (p as any).tracks?.total ?? 20} şarkı</small>
            </div>
          </div>
        ))}
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row cls="sm" items={tr(d.recent.slice(0, 8))} />
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 14 — Yelpaze: üst üste binen kart desteleri */
function Fan({ title, ts }: { title: string; ts: Track[] }) {
  return (
    <section class="v14-sec">
      <div class="v14-h">
        <b>{title}</b>
        <small>{ts.length} ŞARKI</small>
        <button class="btn primary">▶ HEPSİNİ ÇAL</button>
      </div>
      <div class="v14-fan">
        {ts.map((t, i) => (
          <div class="v14-c" style={{ zIndex: 20 - i }}>
            <Cover src={img(t)} size="100%" />
            <span>{t.name}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
function V14(d: D) {
  return (
    <div class="hv v14">
      <div class="v14-top">
        <h1 class="page-title greet">{d.greet}</h1>
        <Chips />
      </div>
      <div class="v14-pins">
        {d.playlists.slice(0, 8).map((p) => (
          <div class="quick">
            <img src={bestImage(p.images, 64)} />
            <span>{p.name}</span>
          </div>
        ))}
      </div>
      <Fan title="Son çalınanlar" ts={d.recent.slice(0, 10)} />
      <Fan title="Bu aralar çok dinlediklerin" ts={d.topTracks.slice(0, 10)} />
      <Fan title="Gece için seçtiklerimiz" ts={[...d.topTracks].reverse().slice(0, 10)} />
    </div>
  );
}

/* 15 — Tek dev VFD ekran */
function V15(d: D) {
  return (
    <div class="hv v15">
      <div class="v15-glass">
        <div class="v15-bar">
          <span>{up(d.greet)}</span>
          <span class="v15-src">
            {CHIPS.map((c, i) => (
              <em class={i === 0 ? "on" : ""}>{up(c)}</em>
            ))}
          </span>
          <span>CMT 14:39</span>
        </div>
        <div class="v15-h">▸ SABİTLENENLER</div>
        <div class="v15-pins">
          {d.playlists.slice(0, 8).map((p, i) => (
            <span>
              P{i + 1} {up(p.name)}
            </span>
          ))}
        </div>
        <div class="v15-h">▸ SON ÇALINANLAR</div>
        <div class="v15-grid">
          {d.recent.slice(0, 8).map((t) => (
            <div class="v15-c">
              <div class="v15-img">
                <Cover src={img(t)} size="100%" />
              </div>
              <b>{up(t.name)}</b>
              <small>{up(artistsOf(t))}</small>
            </div>
          ))}
        </div>
        <div class="v15-h">▸ SANATÇILARIN</div>
        <div class="v15-grid">
          {d.topArtists.slice(0, 8).map((a) => (
            <div class="v15-c">
              <div class="v15-img round">
                <Cover src={bestImage(a.images)} size="100%" />
              </div>
              <b>{up(a.name)}</b>
            </div>
          ))}
        </div>
        <div class="v15-h">▸ BU ARALAR ÇOK DİNLEDİKLERİN</div>
        <div class="v15-list">
          {d.topTracks.slice(0, 8).map((t, i) => (
            <div>
              <span>{n2(i)}</span> {up(t.name)} <em>— {up(artistsOf(t))}</em>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const V2s = [V6, V7, V8, V9, V10, V11, V12, V13, V14, V15];
