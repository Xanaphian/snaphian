// Çark menüsünün ek ekranları için üst bilgi şeritleri: "Bu şarkı", "Ses efektleri" ve
// "Çok dinlediklerin / Favori sanatçıların" (dönem sekmeleri). Satırların kendisi Wheel.tsx'te
// sıradan liste satırlarıdır: çarkla gezilir, ortadaki tuşla seçilir.
import { useEffect, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { Cover } from "../components/common";
import { useStore } from "../lib/store";
import { player, positionNow, useNow } from "../lib/player";
import { settings, type FxMode } from "../lib/settings";
import { fmtTime } from "../lib/format";
import { sp } from "../lib/spotify";

export type TopRange = "short_term" | "medium_term" | "long_term";
export const TOP_RANGES: [TopRange, string][] = [
  ["short_term", "4 hafta"],
  ["medium_term", "6 ay"],
  ["long_term", "1 yıl"],
];

export const FX_LIST: { id: FxMode; icon: string; label: string; sub: string }[] = [
  { id: "off", icon: "power", label: "Kapalı", sub: "Ses olduğu gibi" },
  { id: "plak", icon: "disc", label: "Plak", sub: "Sıcak ton, iğne cızırtısı" },
  { id: "kaset", icon: "tape", label: "Kaset", sub: "Hafif dalgalanma, yumuşak tiz" },
  { id: "radyo", icon: "podcast", label: "Radyo", sub: "Dar bantlı eski radyo sesi" },
  { id: "salon", icon: "home", label: "Salon", sub: "Geniş oda, yankılı" },
  { id: "bas", icon: "volume", label: "Bas+", sub: "Güçlü alt frekanslar" },
  { id: "lofi", icon: "moon", label: "Lo-fi", sub: "Boğuk, sakin, çalışırken" },
  { id: "gramofon", icon: "disc", label: "Gramofon", sub: "78 devirlik taş plak, borulu ses" },
  { id: "konser", icon: "mic", label: "Konser", sub: "Büyük salon, geniş ve canlı" },
  { id: "telefon", icon: "podcast", label: "Telefon", sub: "Ahizeden gelen dar ses" },
  { id: "sualti", icon: "moon", label: "Su altı", sub: "Boğuk, dalgalanan, derin" },
  { id: "oyun", icon: "star", label: "8-bit", sub: "Eski oyun konsolu gibi" },
  { id: "eko", icon: "repeat", label: "Eko", sub: "Bant yankısı, sesler tekrar eder" },
  { id: "uzay", icon: "moon", label: "Uzay", sub: "Sağdan sola seken sonsuz yankı" },
  { id: "robot", icon: "settings", label: "Robot", sub: "Metalik, mekanik ses" },
  { id: "megafon", icon: "volume", label: "Megafon", sub: "Sert, bozuk, borulu" },
  { id: "ruya", icon: "heart", label: "Rüya", sub: "Geniş koro, sisli yankı" },
];
export const FX_AMOUNTS: [string, number, string][] = [
  ["Az", 0.25, "minus"],
  ["Orta", 0.55, "fx"],
  ["Çok", 1, "plus"],
];

const AYLAR = ["OCA", "ŞUB", "MAR", "NİS", "MAY", "HAZ", "TEM", "AĞU", "EYL", "EKİ", "KAS", "ARA"];

/** "5 DK", "2 SA", "DÜN", "3 GÜN", daha eskiyse "12 KAS"; daysOnly: gün içindeyse "BUGÜN" */
export function ago(when: string | number | undefined, daysOnly = false): string {
  if (!when) return "";
  const t = typeof when === "number" ? when : Date.parse(when);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (daysOnly && s < 86400) return "BUGÜN";
  if (s < 60) return "ŞİMDİ";
  if (s < 3600) return `${Math.floor(s / 60)} DK`;
  if (s < 86400) return `${Math.floor(s / 3600)} SA`;
  const d = Math.floor(s / 86400);
  if (d === 1) return "DÜN";
  if (d < 7) return `${d} GÜN`;
  const dt = new Date(t);
  return `${dt.getDate()} ${AYLAR[dt.getMonth()]}`;
}

/** Spotify çıkış tarihi ("2025-11-14", "2025-11" ya da "2025") → zaman damgası; gün yoksa null. */
export function releaseAt(d?: string): number | null {
  if (!d || d.length < 10) return null;
  const t = Date.parse(d + "T12:00:00");
  return Number.isFinite(t) ? t : null;
}

// ---- Bu şarkı ----

const metaCache = new Map<string, { year?: string; explicit?: boolean }>();

export function InfoHero() {
  const now = useNow();
  const it = now.item;
  const liked = useStore(player, (s) => (it ? !!s.liked[it.uri] : false));
  const [meta, setMeta] = useState(() => (it ? metaCache.get(it.uri) : undefined));
  const [pos, setPos] = useState(() => positionNow());
  useEffect(() => {
    const t = setInterval(() => setPos(positionNow()), 500);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setMeta(it ? metaCache.get(it.uri) : undefined);
    if (!it?.uri.startsWith("spotify:track:") || metaCache.has(it.uri)) return;
    let dead = false;
    sp.track(it.uri.split(":")[2])
      .then((t) => {
        const m = { year: (t?.album?.release_date ?? "").slice(0, 4) || undefined, explicit: t?.explicit };
        metaCache.set(it.uri, m);
        if (!dead) setMeta(m);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [it?.uri]);
  if (!it) {
    return (
      <div class="wx-hero wx-info empty">
        <span class="wx-badge">
          <Icon name="disc" size={18} />
        </span>
        <span class="wx-ht">
          <small>Bu şarkı</small>
          <b>Şu an bir şey çalmıyor</b>
        </span>
      </div>
    );
  }
  const dur = now.durationMs || it.durationMs;
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  const src = now.source === "kaset" ? "Kaset" : it.type === "episode" ? "Podcast" : "Spotify";
  return (
    <div class="wx-hero wx-info">
      <span class="wx-art">
        <Cover src={it.cover} size={58} label={it.name} />
      </span>
      <span class="wx-ht">
        <small>
          {src}
          {liked ? <em class="wx-tag">♥ Beğenildi</em> : null}
          {meta?.explicit ? <em class="wx-tag">E</em> : null}
        </small>
        <b title={it.name}>{it.name}</b>
        <span class="wx-a">{it.artists.map((a) => a.name).join(", ") || "—"}</span>
        <span class="wx-m">{[it.album?.name, meta?.year].filter(Boolean).join(" · ")}</span>
        <span class="wx-prog">
          <i>{fmtTime(pos)}</i>
          <span class="wx-bar">
            <span style={{ width: `${pct}%` }} />
          </span>
          <i>{fmtTime(dur)}</i>
        </span>
      </span>
    </div>
  );
}

// ---- Ses efektleri ----

export function FxHero() {
  const fx = useStore(settings, (s) => ({ mode: s.fxMode, amount: s.fxAmount }));
  const cur = FX_LIST.find((f) => f.id === fx.mode) ?? FX_LIST[0];
  const on = fx.mode !== "off";
  const N = 12;
  const lit = on ? Math.round(fx.amount * N) : 0;
  return (
    <div class={`wx-hero wx-fx ${on ? "on" : ""}`}>
      <span class="wx-badge">
        <Icon name="fx" size={18} />
      </span>
      <span class="wx-ht">
        <small>Ses efekti</small>
        <b class="wx-lcd">{cur.label}</b>
        <span class="wx-a">{cur.sub}</span>
      </span>
      <span class="wx-meter" title={on ? `Etki: %${Math.round(fx.amount * 100)}` : "Kapalı"}>
        {Array.from({ length: N }, (_, i) => (
          <i key={i} class={i < lit ? "on" : ""} style={{ height: `${30 + (i / (N - 1)) * 70}%` }} />
        ))}
      </span>
    </div>
  );
}

// ---- Çok dinlediklerin / Favori sanatçıların ----

export function TopHero({ what, range, count, onRange }: { what: "tracks" | "artists"; range: TopRange; count: number; onRange: (r: TopRange) => void }) {
  return (
    <div class="wx-top">
      <div class="wx-hero">
        <span class="wx-badge">
          <Icon name={what === "tracks" ? "stats" : "star"} size={18} />
        </span>
        <span class="wx-ht">
          <small>Dinleme karnen</small>
          <b>{what === "tracks" ? "Çok dinlediğin şarkılar" : "Favori sanatçıların"}</b>
        </span>
        {count ? (
          <span class="wx-count">
            <b>{count}</b>
            <small>{what === "tracks" ? "şarkı" : "sanatçı"}</small>
          </span>
        ) : null}
      </div>
      <div class="wh-sfil" role="tablist">
        {TOP_RANGES.map(([id, label]) => (
          <button key={id} type="button" role="tab" class={`wh-sf ${range === id ? "on" : ""}`} onClick={() => onRange(id)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- Profilim ----

export interface ProfStats {
  todayMin: number;
  weekMin: number;
  weekSongs: number;
  streak: number;
  /** son 7 gün, en eskisi başta: [gün harfi, dakika] */
  days: [string, number][];
  topArtist?: string;
}

const GUN = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];

/** Naphian'ın kendi dinleme kaydından (30 sn'den uzun dinlenenler) haftalık özet. */
export function profStats(plays: { at: number; ms: number; artist: string }[]): ProfStats {
  const day0 = new Date();
  day0.setHours(0, 0, 0, 0);
  const start = (k: number) => day0.getTime() - k * 86400_000;
  const days: [string, number][] = [];
  for (let k = 6; k >= 0; k--) {
    const a = start(k),
      b = a + 86400_000;
    const ms = plays.filter((p) => p.at >= a && p.at < b).reduce((s, p) => s + p.ms, 0);
    days.push([GUN[new Date(a).getDay()], Math.round(ms / 60000)]);
  }
  const week = plays.filter((p) => p.at >= start(6));
  const by = new Map<string, number>();
  for (const p of week) if (p.artist) by.set(p.artist, (by.get(p.artist) ?? 0) + p.ms);
  const topArtist = [...by.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  // seri: bugünden (bugün henüz dinlemediysen dünden) geriye kesintisiz dinlenen gün sayısı
  let streak = 0;
  for (let k = 0; k < 60; k++) {
    const a = start(k);
    const any = plays.some((p) => p.at >= a && p.at < a + 86400_000);
    if (any) streak++;
    else if (k > 0 || streak) break;
  }
  return { todayMin: days[6][1], weekMin: days.reduce((s, d) => s + d[1], 0), weekSongs: week.length, streak, days, topArtist };
}

export const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk` : `${m} dk`);

export const PROFILE_STYLES = ["Kartvizit", "Haftalık grafik", "Üye kartı", "Merkez", "Kaset etiketi", "Plak", "VU göstergesi", "Bilet", "Polaroid", "Sade"];

type ProfProps = { v: number; name: string; avatar?: string; meta: string; st: ProfStats; onPhoto?: () => void; onMeta?: () => void };

/** Profilim: üst şerit (fotoğraf, ad). Düzen 1..10. */
export function ProfileHead({ v, name, avatar, meta, st, onPhoto, onMeta }: ProfProps) {
  // fotoğrafa tıklayınca yeni fotoğraf seçilir
  const av = (size: number, round = true) => (
    <button type="button" class={`wx-avbtn ${round ? "round" : ""}`} onClick={onPhoto} title="Profil fotoğrafını değiştir" disabled={!onPhoto}>
      <Cover src={avatar} size={size} round={round} label={name} />
      <span class="wx-avedit">
        <Icon name="plus" size={14} />
      </span>
    </button>
  );
  switch (v) {
    case 3:
      return (
        <div class="wx-hero wx-ph p3">
          <span class="wx-p3-id">
            <span class="wx-p3-av">{av(34, false)}</span>
          </span>
          <span class="wx-ht">
            <em class="wx-p3-tag">ÜYE</em>
            <b class="wx-vfd">{name}</b>
            <span class="wx-m">{meta}</span>
          </span>
        </div>
      );
    case 4:
      return (
        <div class="wx-hero wx-ph p4">
          <span class="wx-p4-av">{av(46)}</span>
          <b>{name}</b>
          {onMeta ? (
            <button type="button" class="wx-m wx-metabtn" onClick={onMeta} title="Takip ve takipçiler">
              {meta} ›
            </button>
          ) : (
            <span class="wx-m">{meta}</span>
          )}
        </div>
      );
    case 5:
      return (
        <div class="wx-hero wx-ph p5">
          <span class="wx-p5-label">
            <span class="wx-p5-side">A</span>
            <span class="wx-ht">
              <small>Naphian · C-90</small>
              <b>{name}</b>
              <span class="wx-p5-lines" />
            </span>
            {av(34, false)}
          </span>
        </div>
      );
    case 6:
      return (
        <div class="wx-hero wx-ph p6">
          <span class="wx-p6-disc">
            <span class="wx-p6-lbl">{av(22)}</span>
          </span>
          <span class="wx-ht">
            <small>33⅓ · Profilim</small>
            <b>{name}</b>
            <span class="wx-m">{meta}</span>
          </span>
        </div>
      );
    case 8:
      return (
        <div class="wx-hero wx-ph p8">
          <span class="wx-p8-main">
            <span class="wx-ht">
              <small>Giriş bileti · Tek kişilik</small>
              <b>{name}</b>
              <span class="wx-m">{meta}</span>
            </span>
          </span>
          <span class="wx-p8-stub">{av(32, false)}</span>
        </div>
      );
    case 9:
      return (
        <div class="wx-hero wx-ph p9">
          <span class="wx-p9-pol">
            {av(40, false)}
            <i>{name.split(" ")[0]}</i>
          </span>
          <span class="wx-ht">
            <small>Profilim</small>
            <b>{name}</b>
            <span class="wx-m">{meta}</span>
          </span>
        </div>
      );
    case 10:
      return (
        <div class="wx-hero wx-ph p10">
          {av(20)}
          <b>{name}</b>
          <span class="wx-m">{meta}</span>
        </div>
      );
    default: {
      // 1, 2, 7: yuvarlak fotoğraf + ad
      const ring = v === 1;
      return (
        <div class={`wx-hero wx-ph p${v}`}>
          <span class={ring ? "wx-p1-av" : "wx-p2-av"}>{av(ring ? 42 : 34)}</span>
          <span class="wx-ht">
            <small>Profilim</small>
            <b>{name}</b>
            <span class="wx-m">{v === 7 && st.topArtist ? `Bu haftanın sesi: ${st.topArtist}` : meta}</span>
          </span>
        </div>
      );
    }
  }
}

/** Profilim: ekranın en altında duran dinleme özeti. Düzen 1..10. */
export function ProfileBand({ v, st }: { v: number; st: ProfStats }) {
  const three: [number, string][] = [
    [st.todayMin, "dk bugün"],
    [st.weekMin, "dk bu hafta"],
    [st.streak, "gün seri"],
  ];
  const pad = (n: number) => String(Math.min(999, n)).padStart(3, "0");
  switch (v) {
    case 2: {
      const max = Math.max(1, ...st.days.map((d) => d[1]));
      return (
        <div class="wx-band b2">
          <span class="wx-chart">
            {st.days.map(([g, m], i) => (
              <span key={i} class={`wx-col ${i === 6 ? "today" : ""}`} title={`${m} dk`}>
                <span class="wx-colbar">
                  <i style={{ height: `${m ? Math.max(8, (m / max) * 100) : 0}%` }} />
                </span>
                <em>{g}</em>
              </span>
            ))}
          </span>
          <span class="wx-b2-sum">
            <b>{fmtMin(st.weekMin)}</b>
            <small>bu hafta · {st.streak} gün seri</small>
          </span>
        </div>
      );
    }
    case 3:
      return (
        <div class="wx-band b3">
          {[
            ["BUGÜN", `${st.todayMin} DK`],
            ["HAFTA", `${st.weekMin} DK`],
            ["SERİ", `${st.streak} GÜN`],
            ["FAVORİ", st.topArtist ?? "—"],
          ].map(([k, val]) => (
            <span key={k} class="wx-b3-l">
              <i>{k}</i>
              <span>{val}</span>
            </span>
          ))}
        </div>
      );
    case 4:
      return (
        <div class="wx-band b4">
          {three.map(([n, l], i) => (
            <span key={i} class="wx-b4-c">
              <b>{n}</b>
              <small>{l}</small>
            </span>
          ))}
        </div>
      );
    case 5:
      return (
        <div class="wx-band b5">
          {three.map(([n, l], i) => (
            <span key={i} class="wx-b5-c">
              <span class="wx-b5-num">
                {pad(n)
                  .split("")
                  .map((d, k) => (
                    <i key={k}>{d}</i>
                  ))}
              </span>
              <small>{l}</small>
            </span>
          ))}
        </div>
      );
    case 6:
      return (
        <div class="wx-band b6">
          {three.map(([n, l], i) => (
            <span key={i} class="wx-b6-c">
              <span class="wx-b6-knob" style={{ "--p": `${Math.min(1, n / [120, 600, 30][i]) * 270}deg` }}>
                <b>{n}</b>
              </span>
              <small>{l}</small>
            </span>
          ))}
        </div>
      );
    case 7:
      return (
        <div class="wx-band b7">
          {three.map(([n, l], i) => {
            const goal = [60, 420, 7][i];
            const N = 16;
            const lit = Math.round(Math.min(1, n / goal) * N);
            return (
              <span key={i} class="wx-b7-r">
                <small>{l}</small>
                <span class="wx-b7-seg">
                  {Array.from({ length: N }, (_, k) => (
                    <i key={k} class={k < lit ? (k >= N - 3 ? "on hot" : "on") : ""} />
                  ))}
                </span>
                <b>{n}</b>
              </span>
            );
          })}
        </div>
      );
    case 8:
      return (
        <div class="wx-band b8">
          {three.map(([n, l], i) => (
            <span key={i} class="wx-b8-c">
              <small>{l}</small>
              <b>{n}</b>
            </span>
          ))}
          <span class="wx-b8-code" aria-hidden="true" />
        </div>
      );
    case 9:
      return (
        <div class="wx-band b9">
          {three.map(([n, l], i) => (
            <span key={i} class="wx-b9-c" style={{ "--r": `${[-2, 1.5, -1][i]}deg` }}>
              <b>{n}</b>
              <small>{l}</small>
            </span>
          ))}
        </div>
      );
    case 10:
      return (
        <div class="wx-band b10">
          {three.map(([n, l]) => `${n} ${l}`).join("  ·  ")}
        </div>
      );
    default:
      return (
        <div class="wx-band b1">
          {three.map(([n, l], i) => (
            <span key={i} class="wx-tile">
              <b>{n}</b>
              <small>{l}</small>
            </span>
          ))}
        </div>
      );
  }
}
