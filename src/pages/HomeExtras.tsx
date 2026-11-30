// Hi-Fi Raf ana sayfası için 10 ek modül. Hiçbiri yeni Spotify isteği atmaz:
// veriler ya zaten yüklenmiş ana sayfa verisinden ya da yerel dinleme geçmişinden gelir.
import { useEffect, useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Cover } from "../components/common";
import { Icon } from "../components/Icon";
import { bestImage } from "../lib/spotify";
import { playSpotify } from "../lib/player";
import { history, type Play } from "../lib/history";
import { kaset, playKaset, coverSrc } from "../lib/kaset";
import { useStore } from "../lib/store";
import type { HomeData } from "./Home";

const DAY = 86400000;
const up = (s: string) => s.toLocaleUpperCase("tr-TR");
const DOW = ["PZ", "PT", "SA", "ÇA", "PE", "CU", "CT"];
const dayKey = (t: number) => new Date(t).toDateString();
const fmtMin = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} SA ${m % 60} DK` : `${m} DK`;
};

function Panel({ title, hint, cls = "", children }: { title: string; hint?: string; cls?: string; children: ComponentChildren }) {
  return (
    <section class={`rk-mod hx ${cls}`}>
      <div class="rk-mh">
        <h2>{title}</h2>
        {hint ? <span class="hx-hint">{hint}</span> : null}
      </div>
      <div class="rk-body hx-body">{children}</div>
    </section>
  );
}

/** 1 · Dijital saat */
function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    <Panel title="SAAT" cls="hx-lcdp">
      <div class="hx-clock">
        {p(now.getHours())}
        <i class={now.getSeconds() % 2 ? "off" : ""}>:</i>
        {p(now.getMinutes())}
        <small>{p(now.getSeconds())}</small>
      </div>
      <div class="hx-date">{up(now.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }))}</div>
    </Panel>
  );
}

/** 2 · Haftalık dinleme: LED'li ekolayzır çubukları */
function Week({ h }: { h: Play[] }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const t = Date.now() - (6 - i) * DAY;
    const ms = h.filter((p) => dayKey(p.at) === dayKey(t)).reduce((a, p) => a + p.ms, 0);
    return { l: DOW[new Date(t).getDay()], ms };
  });
  const max = Math.max(1, ...days.map((d) => d.ms));
  return (
    <Panel title="HAFTALIK SEVİYE" hint={fmtMin(days.reduce((a, d) => a + d.ms, 0))}>
      <div class="hx-eq">
        {days.map((d, i) => (
          <div key={i} class="hx-col" title={fmtMin(d.ms)}>
            <div class="hx-led" style={{ "--n": Math.round((d.ms / max) * 10) } as any} />
            <small>{d.l}</small>
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** 3 · Günün saatleri ısı şeridi */
function Hours({ h }: { h: Play[] }) {
  const hrs = Array.from({ length: 24 }, (_, i) => h.filter((p) => new Date(p.at).getHours() === i).reduce((a, p) => a + p.ms, 0));
  const max = Math.max(1, ...hrs);
  const peak = hrs.indexOf(Math.max(...hrs));
  return (
    <Panel title="DİNLEME SAATLERİ" hint={h.length ? `ZİRVE ${String(peak).padStart(2, "0")}:00` : ""}>
      <div class="hx-heat">
        {hrs.map((v, i) => (
          <span key={i} title={`${i}:00 · ${fmtMin(v)}`} style={{ "--a": (v / max).toFixed(2) } as any} />
        ))}
      </div>
      <div class="hx-axis">
        <small>00</small>
        <small>06</small>
        <small>12</small>
        <small>18</small>
        <small>24</small>
      </div>
    </Panel>
  );
}

/** 4 · Mekanik kilometre sayacı */
function Odometer({ h }: { h: Play[] }) {
  const min = Math.round(h.reduce((a, p) => a + p.ms, 0) / 60000);
  const digits = String(min).padStart(6, "0").split("");
  return (
    <Panel title="TOPLAM DİNLEME" hint="SON 60 GÜN">
      <div class="hx-odo">
        {digits.map((d, i) => (
          <b key={i}>{d}</b>
        ))}
        <small>DAKİKA</small>
      </div>
      <div class="hx-date">{h.length} ŞARKI KAYDI</div>
    </Panel>
  );
}

/** 5 · Seri lambaları */
function Streak({ h }: { h: Play[] }) {
  const set = new Set(h.map((p) => dayKey(p.at)));
  const lamps = Array.from({ length: 14 }, (_, i) => set.has(dayKey(Date.now() - (13 - i) * DAY)));
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    if (set.has(dayKey(Date.now() - i * DAY))) streak++;
    else if (i > 0) break;
  }
  return (
    <Panel title="ARALIKSIZ GÜN" hint={`${streak} GÜN`}>
      <div class="hx-lamps">
        {lamps.map((on, i) => (
          <span key={i} class={on ? "on" : ""} />
        ))}
      </div>
      <div class="hx-date">SON 14 GÜN</div>
    </Panel>
  );
}

/** 6 · Dönen plak: en çok dinlenen sanatçı */
function Vinyl({ h, data }: { h: Play[]; data: HomeData | null }) {
  const count: Record<string, { n: number; cover?: string }> = {};
  for (const p of h) {
    const a = p.artist.split(",")[0].trim();
    if (!a) continue;
    count[a] = { n: (count[a]?.n ?? 0) + 1, cover: count[a]?.cover ?? p.cover };
  }
  const best = Object.entries(count).sort((a, b) => b[1].n - a[1].n)[0];
  const fb = data?.topArtists[0];
  const name = best?.[0] ?? fb?.name;
  const img = best?.[1].cover ?? (fb ? bestImage(fb.images, 128) : undefined);
  return (
    <Panel title="AYIN SANATÇISI" cls="hx-vin">
      <div class="hx-rec">
        <div class="hx-disc">
          <Cover src={img} size={46} round label={name} />
        </div>
        <div class="hx-recx">
          <b>{name ? up(name) : "—"}</b>
          <small>{best ? `${best[1].n} DİNLEME` : "SANATÇILARIN"}</small>
          {fb && !best ? (
            <button class="hx-btn" onClick={() => playSpotify({ contextUri: fb.uri })}>
              <Icon name="play" size={12} /> ÇAL
            </button>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

/** 7 · Günün şarkısı: tarihe göre sabit seçim, kaset etiketi görünümü */
function Daily({ data }: { data: HomeData | null }) {
  const pool = data ? [...data.topTracks, ...data.recent] : [];
  if (!pool.length) return null;
  const d = new Date();
  const t = pool[(d.getFullYear() * 366 + d.getMonth() * 31 + d.getDate()) % pool.length];
  return (
    <Panel title="GÜNÜN ŞARKISI" cls="hx-tape">
      <button class="hx-label" onClick={() => playSpotify({ uris: [t.uri], startUri: t.uri, radio: t })} title="Çal">
        <Cover src={bestImage(t.album?.images, 64)} size={44} label={t.name} />
        <span>
          <b>{up(t.name)}</b>
          <small>{up(t.artists.map((a) => a.name).join(", "))}</small>
        </span>
        <Icon name="play" size={16} />
      </button>
    </Panel>
  );
}

/** 8 · Şans kaseti */
function Lucky() {
  const tracks = useStore(kaset, (s) => s.library.tracks);
  const [i, setI] = useState(() => Math.floor(Math.random() * 1000));
  if (!tracks.length) return null;
  const t = tracks[i % tracks.length];
  return (
    <Panel title="ŞANS KASETİ" hint={`${tracks.length} KASET`}>
      <div class="hx-lucky">
        <Cover src={coverSrc(t)} size={52} label={t.title} />
        <span class="hx-lt">
          <b>{up(t.title)}</b>
          <small>{up(t.artist)}</small>
        </span>
        <button class="hx-btn" onClick={() => setI(Math.floor(Math.random() * 1000))} title="Başka">
          ↻
        </button>
        <button class="hx-btn" onClick={() => playKaset(tracks.map((x) => x.id), t.id)} title="Çal">
          <Icon name="play" size={12} />
        </button>
      </div>
    </Panel>
  );
}

/** 9 · Kaynak halkası: Spotify / kaset payı */
function Source({ h }: { h: Play[] }) {
  const sp = h.filter((p) => p.source === "spotify").reduce((a, p) => a + p.ms, 0);
  const ks = h.filter((p) => p.source === "kaset").reduce((a, p) => a + p.ms, 0);
  const pct = sp + ks ? Math.round((sp / (sp + ks)) * 100) : 0;
  return (
    <Panel title="KAYNAK DAĞILIMI">
      <div class="hx-ring-w">
        <div class="hx-ring" style={{ "--p": `${pct}%` } as any}>
          <span>{sp + ks ? `${pct}%` : "—"}</span>
        </div>
        <div class="hx-leg">
          <small>
            <i /> SPOTIFY {fmtMin(sp)}
          </small>
          <small>
            <i class="k" /> KASET {fmtMin(ks)}
          </small>
        </div>
      </div>
    </Panel>
  );
}

/** 10 · Frekans kadranı: sanatçılar ibre konumları */
function Tuner({ data }: { data: HomeData | null }) {
  const artists = data?.topArtists.slice(0, 8) ?? [];
  const [sel, setSel] = useState(0);
  if (!artists.length) return null;
  const a = artists[Math.min(sel, artists.length - 1)];
  return (
    <Panel title="SANATÇI KADRANI" hint={`${(88 + (sel * 20) / 8).toFixed(1)} MHz`}>
      <div class="hx-dial">
        <div class="hx-scale">
          {artists.map((x, i) => (
            <button key={x.id} class={i === sel ? "on" : ""} style={{ left: `${6 + (i * 88) / Math.max(1, artists.length - 1)}%` }} onClick={() => setSel(i)} title={x.name} />
          ))}
        </div>
        <div class="hx-dn">
          <b>{up(a.name)}</b>
          <button class="hx-btn" onClick={() => playSpotify({ contextUri: a.uri })}>
            <Icon name="play" size={12} /> ÇAL
          </button>
        </div>
      </div>
    </Panel>
  );
}

export function HomeExtras({ data, music, kasetOn }: { data: HomeData | null; music: boolean; kasetOn: boolean }) {
  const h = useMemo(() => history(), []);
  return (
    <div class="hx-grid">
      {music ? (
        <>
          <Clock />
          <Daily data={data} />
          <Vinyl h={h} data={data} />
          <Week h={h} />
          <Hours h={h} />
          <Odometer h={h} />
          <Streak h={h} />
          <Source h={h} />
          <Tuner data={data} />
        </>
      ) : null}
      {kasetOn ? <Lucky /> : null}
    </div>
  );
}
