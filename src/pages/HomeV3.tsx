// Ana sayfa yerleşim önizlemeleri, üçüncü tur (?homeV=16..25).
import { Cover } from "../components/common";
import { bestImage } from "../lib/spotify";
import type { Track } from "../lib/types";
import { CHIPS, Chips, Head, Row, artistsOf, n2, tr, ar, pl, type D } from "./HomeV";
import "./homev3.css";

const img = (t: Track, s?: number) => bestImage(t.album?.images, s);
const up = (s: string) => s.toLocaleUpperCase("tr-TR");

function Top({ d }: { d: D }) {
  return (
    <div class="v3-top">
      <h1 class="page-title greet">{d.greet}</h1>
      <Chips />
    </div>
  );
}

/* 16 — Pikap + plak sandığı */
function V16(d: D) {
  const t = d.recent[0];
  return (
    <div class="hv">
      <Top d={d} />
      <div class="v16">
        <div class="v16-tt">
          <div class="v16-plat">
            <div class="v16-rec">
              <span style={{ backgroundImage: `url(${img(t)})` }} />
            </div>
          </div>
          <div class="v16-arm" />
          <div class="v16-info">
            <div class="hv-vfdlabel">● 33⅓ RPM · KALDIĞIN YER</div>
            <b>{t.name}</b>
            <small>{artistsOf(t)}</small>
          </div>
        </div>
        <div class="v16-crate">
          <div class="v16-ch">PLAK SANDIĞI · SABİTLENENLER</div>
          <div class="v16-flip">
            {d.playlists.slice(0, 7).map((p, i) => (
              <div class="v16-sleeve" style={{ zIndex: 10 - i, transform: `translateY(${-i * 16}px) scale(${1 - i * 0.03})` }}>
                <Cover src={bestImage(p.images)} size="100%" />
                {i === 0 ? <span>{p.name}</span> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row cls="sm" items={tr(d.recent.slice(1, 9))} />
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row cls="sm" items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 17 — Kartoteks çekmeceleri */
function V17(d: D) {
  return (
    <div class="hv">
      <Top d={d} />
      <div class="v17-cab">
        {d.playlists.slice(0, 8).map((p, i) => (
          <div class={`v17-dr ${i === 2 ? "open" : ""}`}>
            <div class="v17-holder">
              <span>{up(p.name)}</span>
            </div>
            <div class="v17-pull" />
            {i === 2 ? (
              <div class="v17-cards">
                {d.recent.slice(0, 4).map((t) => (
                  <div class="v17-card">
                    <Cover src={img(t, 64)} size={36} />
                    <b>{t.name}</b>
                  </div>
                ))}
              </div>
            ) : (
              <div class="v17-thumb">
                <Cover src={bestImage(p.images, 120)} size="100%" />
              </div>
            )}
          </div>
        ))}
      </div>
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row cls="sm" items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 18 — Yığılmış cihazlar: her bölüm bir ünite */
function Unit({ name, model, children }: { name: string; model: string; children: any }) {
  return (
    <section class="v18-u">
      <i class="v18-sc a" />
      <i class="v18-sc b" />
      <i class="v18-sc c" />
      <i class="v18-sc e" />
      <div class="v18-face">
        <div class="v18-brand">
          <b>{name}</b>
          <small>{model}</small>
          <span class="v18-pw">
            <i /> POWER
          </span>
        </div>
        <div class="v18-body">{children}</div>
      </div>
    </section>
  );
}
function V18(d: D) {
  return (
    <div class="hv v18">
      <Top d={d} />
      <Unit name="TUNER" model="SABİTLENENLER · FM 8 PRESET">
        <div class="v18-pre">
          {d.playlists.slice(0, 8).map((p, i) => (
            <span class={i === 0 ? "on" : ""}>
              <em>{i + 1}</em>
              {p.name}
            </span>
          ))}
        </div>
      </Unit>
      <Unit name="CD-6" model="SON ÇALINANLAR · 6 DİSK">
        <div class="v18-discs">
          {d.recent.slice(0, 6).map((t, i) => (
            <div class="v18-d">
              <Cover src={img(t, 120)} size={70} />
              <div>
                <em>DISC {i + 1}</em>
                <b>{t.name}</b>
                <small>{artistsOf(t)}</small>
              </div>
            </div>
          ))}
        </div>
      </Unit>
      <Unit name="TAPE" model="ÇOK DİNLEDİKLERİN · AUTO REVERSE">
        <div class="v18-discs">
          {d.topTracks.slice(0, 6).map((t, i) => (
            <div class="v18-d">
              <Cover src={img(t, 120)} size={70} />
              <div>
                <em>#{n2(i)}</em>
                <b>{t.name}</b>
                <small>{artistsOf(t)}</small>
              </div>
            </div>
          ))}
        </div>
      </Unit>
    </div>
  );
}

/* 19 — Radar: sanatçılar ekranda nokta */
function V19(d: D) {
  const pos = [
    [50, 22, 92],
    [72, 38, 74],
    [30, 40, 70],
    [62, 66, 60],
    [36, 70, 56],
    [82, 62, 48],
    [18, 58, 44],
    [55, 85, 40],
  ];
  return (
    <div class="hv">
      <Top d={d} />
      <div class="v19">
        <div class="v19-scope">
          <div class="v19-sweep" />
          {d.topArtists.slice(0, 8).map((a, i) => (
            <div class="v19-dot" style={{ left: `${pos[i][0]}%`, top: `${pos[i][1]}%`, width: `${pos[i][2]}px`, height: `${pos[i][2]}px` }}>
              <Cover src={bestImage(a.images, 120)} size="100%" round />
              <span>{up(a.name)}</span>
            </div>
          ))}
          <div class="v19-lab">SANATÇI RADARI · YAKIN = DAHA ÇOK</div>
        </div>
        <div class="v19-side">
          <div class="v19-h">SON ÇALINANLAR</div>
          {d.recent.slice(0, 8).map((t, i) => (
            <div class="v19-r">
              <span>{n2(i)}</span>
              <Cover src={img(t, 64)} size={36} />
              <div>
                <b>{t.name}</b>
                <small>{artistsOf(t)}</small>
              </div>
            </div>
          ))}
        </div>
      </div>
      <Head t="BU ARALAR ÇOK DİNLEDİKLERİN" />
      <Row cls="sm" items={tr(d.topTracks.slice(0, 8))} />
    </div>
  );
}

/* 20 — Konser afişi tipografisi */
function V20(d: D) {
  return (
    <div class="hv v20">
      <div class="v20-poster">
        <div class="v20-small">NAPHIAN · CUMARTESİ 28 KASIM · {up(d.name)} İÇİN</div>
        <div class="v20-big">{up(d.greet.split(",")[0])}</div>
        <div class="v20-chips">
          <Chips />
        </div>
      </div>
      <div class="v20-cols">
        {[
          ["SON ÇALINANLAR", d.recent],
          ["ÇOK DİNLEDİKLERİN", d.topTracks],
        ].map(([h, ts]: any) => (
          <section>
            <div class="v20-h">{h}</div>
            {ts.slice(0, 9).map((t: Track, i: number) => (
              <div class="v20-r">
                <span>{n2(i)}</span>
                <b>{t.name}</b>
                <small>{artistsOf(t)}</small>
              </div>
            ))}
          </section>
        ))}
        <section>
          <div class="v20-h">SAHNEDE</div>
          <div class="v20-art">
            {d.topArtists.slice(0, 4).map((a) => (
              <div>
                <Cover src={bestImage(a.images, 120)} size="100%" />
                <b>{up(a.name)}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/* 21 — Bölünmüş ekran: sol yarı dev kapak */
function V21(d: D) {
  const t = d.recent[0];
  return (
    <div class="v21">
      <div class="v21-l">
        <img src={img(t)} />
        <div class="v21-ov">
          <Chips />
          <div class="v21-g">{d.greet}</div>
          <div class="hv-vfdlabel">● SON ÇALINAN</div>
          <b>{t.name}</b>
          <small>{artistsOf(t)}</small>
          <button class="btn primary">▶ DEVAM ET</button>
        </div>
      </div>
      <div class="v21-r">
        <div class="v21-h">SABİTLENENLER</div>
        <div class="v21-pins">
          {d.playlists.slice(0, 6).map((p) => (
            <div class="quick">
              <img src={bestImage(p.images, 64)} />
              <span>{p.name}</span>
            </div>
          ))}
        </div>
        <div class="v21-h">SON ÇALINANLAR</div>
        {d.recent.slice(1, 7).map((x) => (
          <div class="v21-row">
            <Cover src={img(x, 64)} size={40} />
            <div>
              <b>{x.name}</b>
              <small>{artistsOf(x)}</small>
            </div>
            <span>{Math.floor(x.duration_ms / 60000)}:{String(Math.floor((x.duration_ms / 1000) % 60)).padStart(2, "0")}</span>
          </div>
        ))}
        <div class="v21-h">SANATÇILAR</div>
        <div class="v21-art">
          {d.topArtists.slice(0, 6).map((a) => (
            <Cover src={bestImage(a.images, 120)} size={58} round />
          ))}
        </div>
      </div>
    </div>
  );
}

/* 22 — Kanal rehberi (EPG) */
function V22(d: D) {
  const rows: [string, Track[]][] = [
    ["SON ÇALINANLAR", d.recent],
    ["ÇOK DİNLEDİKLERİN", d.topTracks],
    ["SANA ÖZEL", [...d.topTracks].reverse()],
    ["GECE", d.recent.slice().reverse()],
  ];
  const widths = [3, 2, 2, 4, 2, 3, 2];
  return (
    <div class="hv">
      <Top d={d} />
      <div class="v22">
        <div class="v22-time">
          <span />
          {["14:00", "14:30", "15:00", "15:30", "16:00", "16:30"].map((x) => (
            <em>{x}</em>
          ))}
        </div>
        {rows.map(([n, ts], r) => (
          <div class="v22-row">
            <div class="v22-ch">
              <b>{String(r + 1).padStart(2, "0")}</b>
              <span>{n}</span>
            </div>
            <div class="v22-prog">
              {ts.slice(0, 5).map((t, i) => (
                <div class={`v22-p ${r === 0 && i === 0 ? "now" : ""}`} style={{ flex: widths[(i + r) % widths.length] }}>
                  <Cover src={img(t, 64)} size={40} />
                  <div>
                    <b>{t.name}</b>
                    <small>{artistsOf(t)}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
        <div class="v22-now" />
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 23 — Pad kontrolcüsü */
function V23(d: D) {
  const all = [...d.playlists.slice(0, 8).map((p) => ({ img: bestImage(p.images, 120), t: p.name, k: "pl" })), ...d.recent.slice(0, 8).map((t) => ({ img: img(t, 120), t: t.name, k: "tr" })), ...d.topTracks.slice(0, 8).map((t) => ({ img: img(t, 120), t: t.name, k: "top" }))];
  const cols = ["#ff9a3c", "#5ff5d6", "#ff5ca8"];
  return (
    <div class="hv">
      <Top d={d} />
      <div class="v23">
        <div class="v23-side">
          <div class="v23-lcd">
            <small>BANK A</small>
            <b>{up(d.recent[2].name)}</b>
          </div>
          {[
            ["LİSTELER", 0],
            ["SON ÇALINAN", 1],
            ["ÇOK DİNLENEN", 2],
          ].map(([n, c]: any) => (
            <div class="v23-leg">
              <i style={{ background: cols[c], boxShadow: `0 0 8px ${cols[c]}` }} />
              {n}
            </div>
          ))}
          <div class="v23-knobs">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
        <div class="v23-grid">
          {all.map((x, i) => {
            const c = cols[x.k === "pl" ? 0 : x.k === "tr" ? 1 : 2];
            return (
              <div class={`v23-pad ${i === 10 ? "hit" : ""}`} style={{ "--c": c } as any}>
                <Cover src={x.img} size="100%" />
                <span>{x.t}</span>
              </div>
            );
          })}
        </div>
      </div>
      <Head t="SANATÇILARIN" />
      <Row cls="sm" items={ar(d.topArtists.slice(0, 8))} />
    </div>
  );
}

/* 24 — Saatli radyo: günün saatine göre */
function V24(d: D) {
  const parts = [
    ["SABAH", "06–12", d.playlists[5]],
    ["ÖĞLE", "12–17", d.playlists[2]],
    ["AKŞAM", "17–22", d.playlists[0]],
    ["GECE", "22–06", d.playlists[7]],
  ] as const;
  return (
    <div class="hv">
      <div class="v24-clock">
        <div class="v24-flip">
          {["1", "4", ":", "4", "5"].map((c) => (c === ":" ? <em>:</em> : <span>{c}</span>))}
        </div>
        <div class="v24-txt">
          <b>{d.greet}</b>
          <small>CUMARTESİ · 28 KASIM · ÖĞLEDEN SONRA</small>
          <Chips />
        </div>
      </div>
      <div class="v24-parts">
        {parts.map(([n, h, p], i) => (
          <div class={`v24-p ${i === 1 ? "now" : ""}`}>
            <div class="v24-ph">
              <b>{n}</b>
              <small>{h}</small>
              {i === 1 ? <span>ŞİMDİ</span> : null}
            </div>
            <Cover src={bestImage(p?.images)} size="100%" />
            <div class="v24-pn">{p?.name}</div>
          </div>
        ))}
      </div>
      <Head t="SON ÇALINANLAR" />
      <Row cls="sm" items={tr(d.recent.slice(0, 8))} />
    </div>
  );
}

/* 25 — Stereo: iki hoparlör arasında içerik */
function Spk({ src }: { src?: string }) {
  return (
    <div class="v25-spk">
      <div class="v25-tw" />
      <div class="v25-wf">
        <span style={{ backgroundImage: `url(${src})` }} />
      </div>
      <div class="v25-port" />
    </div>
  );
}
function V25(d: D) {
  return (
    <div class="v25">
      <Spk src={img(d.recent[0])} />
      <div class="v25-mid">
        <div class="v25-lcd">
          <b>{up(d.greet)}</b>
          <div class="v25-src">
            {CHIPS.map((c, i) => (
              <em class={i === 0 ? "on" : ""}>{up(c)}</em>
            ))}
          </div>
        </div>
        <Head t="SON ÇALINANLAR" more={false} />
        <div class="v25-grid">
          {tr(d.recent.slice(0, 8)).map((x) => (
            <div class="v25-c">
              <Cover src={x.img} size="100%" />
              <b>{x.title}</b>
            </div>
          ))}
        </div>
        <Head t="ÇALMA LİSTELERİN" more={false} />
        <div class="v25-grid">
          {pl(d.playlists.slice(0, 8)).map((x) => (
            <div class="v25-c">
              <Cover src={x.img} size="100%" />
              <b>{x.title}</b>
            </div>
          ))}
        </div>
      </div>
      <Spk src={img(d.recent[1])} />
    </div>
  );
}

export const V3s = [V16, V17, V18, V19, V20, V21, V22, V23, V24, V25];
