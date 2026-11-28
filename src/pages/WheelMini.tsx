// Çark: yan pencerelerin kapalı (küçük) hali için tasarımlar (?mini=1..10 önizleme).
import type { ComponentChildren } from "preact";
import { Cover } from "../components/common";
import { Icon } from "../components/Icon";
import { Spectrum } from "../components/Visualizer";
import { useTicker } from "../components/Hifi";
import { positionNow, useNow } from "../lib/player";
import { fmtTime } from "../lib/format";

export interface PlMini {
  covers: (string | undefined)[];
  names: string[];
  count: number;
  tapes: number;
}
export interface JamMini {
  next: string[];
}

const Tag = ({ t, vs }: { t: string; vs?: boolean }) => (
  <span class="wm-tags">
    <span class="wh-tag">{t}</span>
    {vs ? <span class="wh-tag vs">VS</span> : null}
  </span>
);

function Shell({ v, side, title, onOpen, children }: { v: number; side: "l" | "r"; title: string; onOpen: () => void; children: ComponentChildren }) {
  return (
    <button class={`wh-mini wm wm${v} wm-${side}`} onClick={onOpen} title={title}>
      {children}
    </button>
  );
}

export function PlMiniView({ v, d, onOpen }: { v: number; d: PlMini; onOpen: () => void }) {
  const c = d.covers;
  const arrow = <Icon name="back" size={12} />;
  const sub = `${d.count} liste${d.tapes ? ` · ${d.tapes} kaset` : ""}`;
  let body: ComponentChildren;
  switch (v) {
    case 1: // Sekme + kart
      body = (
        <>
          <span class="wm-tab">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-card">
            <span class="wh-mini-grid">
              {c.slice(0, 4).map((s, i) => (
                <Cover key={i} src={s} size={36} label={d.names[i] ?? ""} />
              ))}
            </span>
            <span class="wh-mini-sub">{sub}</span>
          </span>
        </>
      );
      break;
    case 2: // Yelpaze yığın
      body = (
        <>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-fan">
            {c.slice(0, 3).map((s, i) => (
              <span key={i} class={`wm-fan-i f${i}`}>
                <Cover src={s} size={62} label={d.names[i] ?? ""} />
              </span>
            ))}
          </span>
          <span class="wh-mini-sub">{sub}</span>
        </>
      );
      break;
    case 3: // Dikey etiket
      body = (
        <>
          <span class="wm-vert">ÇALMA LİSTELERİ</span>
          <span class="wm-vcol">
            <Tag t="PL" />
            {c.slice(0, 3).map((s, i) => (
              <Cover key={i} src={s} size={34} label={d.names[i] ?? ""} />
            ))}
            <span class="wm-num">{d.count}</span>
          </span>
        </>
      );
      break;
    case 4: // Mini VFD ekran
      body = (
        <>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-vfd">
            <b>{String(d.count).padStart(2, "0")}</b>
            <span>LİSTE</span>
            <i />
            <b class="s">{String(d.tapes).padStart(2, "0")}</b>
            <span>KASET</span>
          </span>
          <span class="wh-mini-sub">aç ›</span>
        </>
      );
      break;
    case 5: // Kaset
      body = (
        <>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-tape">
            <span class="wm-tape-label">
              <b>PL</b> {d.count} LİSTE
            </span>
            <span class="wm-reel" />
            <span class="wm-reel r" />
            <span class="wm-tape-win" />
          </span>
          <span class="wh-mini-sub">{d.names[0] ?? ""}</span>
        </>
      );
      break;
    case 6: // Plak sandığı
      body = (
        <>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-crate">
            {c.slice(0, 4).map((s, i) => (
              <span key={i} class={`wm-sleeve s${i}`}>
                <Cover src={s} size={70} label={d.names[i] ?? ""} />
              </span>
            ))}
            <span class="wm-crate-box" />
          </span>
          <span class="wh-mini-sub">{sub}</span>
        </>
      );
      break;
    case 7: // Liste önizleme
      body = (
        <>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-rows">
            {d.names.slice(0, 4).map((n, i) => (
              <span key={i} class="wm-row">
                <Cover src={c[i]} size={22} label={n} />
                <span>{n}</span>
              </span>
            ))}
          </span>
          <span class="wh-mini-sub">+{Math.max(0, d.count - 4)} daha</span>
        </>
      );
      break;
    case 8: // Büyük kapak
      body = (
        <>
          <span class="wm-big">
            <Cover src={c[0]} size={100} label={d.names[0] ?? ""} />
            <span class="wm-badge">{d.count}</span>
          </span>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wh-mini-sub">{d.names[0] ?? ""}</span>
        </>
      );
      break;
    case 9: // Yuvarlak kolaj
      body = (
        <>
          <span class="wm-head">
            {arrow}
            <Tag t="PL" />
          </span>
          <span class="wm-round">
            {c.slice(0, 4).map((s, i) => (
              <Cover key={i} src={s} size={44} label={d.names[i] ?? ""} />
            ))}
            <span class="wm-hole" />
          </span>
          <span class="wh-mini-sub">{sub}</span>
        </>
      );
      break;
    default: // 10 · Sade, kazınmış
      body = (
        <>
          <span class="wm-engr">PL</span>
          <span class="wm-ln" />
          <span class="wm-engr-s">ÇALMA</span>
          <span class="wm-engr-s">LİSTELERİ</span>
          <span class="wm-led-row">
            <span class="wm-led on" />
            <span class="wm-num">{d.count}</span>
          </span>
          {arrow}
        </>
      );
  }
  return (
    <Shell v={v} side="l" title="Çalma listelerini aç" onOpen={onOpen}>
      {body}
    </Shell>
  );
}

export function JamMiniView({ v, d, onOpen }: { v: number; d: JamMini; onOpen: () => void }) {
  const now = useNow();
  const pos = useTicker(positionNow, 1000);
  const it = now.item;
  const dur = now.durationMs || 0;
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  const name = it?.name ?? "Bir şey çalmıyor";
  const artist = it?.artists.map((a) => a.name).join(", ") ?? "";
  const arrow = <Icon name="forward" size={12} />;
  const bar = (
    <span class="wm-bar">
      <i style={{ width: `${pct}%` }} />
    </span>
  );
  const play = now.playing ? "playing" : "";
  let body: ComponentChildren;
  switch (v) {
    case 1:
      body = (
        <>
          <span class="wm-tab">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class="wm-card">
            <Cover src={it?.cover} size={64} label={name} />
            <span class="wm-name">{name}</span>
            {bar}
          </span>
        </>
      );
      break;
    case 2: // Kılıftan çıkan plak
      body = (
        <>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class={`wm-slv ${play}`}>
            <span class="wm-disc" />
            <Cover src={it?.cover} size={66} label={name} />
          </span>
          <span class="wm-name">{name}</span>
          <span class="wh-mini-sub">{artist}</span>
        </>
      );
      break;
    case 3: // Dikey etiket
      body = (
        <>
          <span class="wm-vcol">
            <Tag t="JAM" />
            <Cover src={it?.cover} size={44} label={name} />
            <span class="wm-vbar">
              <i style={{ height: `${pct}%` }} />
            </span>
          </span>
          <span class="wm-vert">{name}</span>
        </>
      );
      break;
    case 4: // Mini VFD
      body = (
        <>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class="wm-vfd">
            <span class="wm-vfd-name">{name}</span>
            <b>{fmtTime(pos)}</b>
            <Spectrum bars={10} height={20} segs={6} />
          </span>
          <span class="wh-mini-sub">{artist}</span>
        </>
      );
      break;
    case 5: // Kaset, makaralar döner
      body = (
        <>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class={`wm-tape ${play}`}>
            <span class="wm-tape-label">{name}</span>
            <span class="wm-reel" />
            <span class="wm-reel r" />
            <span class="wm-tape-win" />
          </span>
          <span class="wh-mini-sub">{artist}</span>
          {bar}
        </>
      );
      break;
    case 6: // Dönen plak
      body = (
        <>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class={`wm-vinyl ${play}`}>
            <Cover src={it?.cover} size={40} label={name} round />
          </span>
          <span class="wm-name">{name}</span>
          <span class="wh-mini-sub">{artist}</span>
        </>
      );
      break;
    case 7: // Şimdi + sıradakiler
      body = (
        <>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class="wm-now">
            <Cover src={it?.cover} size={30} label={name} />
            <span>{name}</span>
          </span>
          {bar}
          <span class="wm-rows q">
            {d.next.slice(0, 3).map((n, i) => (
              <span key={i} class="wm-row">
                <em>{i + 1}</em>
                <span>{n}</span>
              </span>
            ))}
          </span>
        </>
      );
      break;
    case 8: // Büyük kapak, alttan gölge
      body = (
        <>
          <span class="wm-big">
            <Cover src={it?.cover} size={110} label={name} />
          </span>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class="wm-name">{name}</span>
          {bar}
        </>
      );
      break;
    case 9: {
      // Halka ilerleme
      const R = 40;
      const C = 2 * Math.PI * R;
      body = (
        <>
          <span class="wm-head">
            <Tag t="JAM" vs />
            {arrow}
          </span>
          <span class="wm-ring">
            <svg viewBox="0 0 90 90">
              <circle cx="45" cy="45" r={R} class="bg" />
              <circle cx="45" cy="45" r={R} class="fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - pct / 100) }} />
            </svg>
            <Cover src={it?.cover} size={66} label={name} round />
          </span>
          <span class="wm-name">{name}</span>
          <span class="wh-mini-sub">
            {fmtTime(pos)} / {fmtTime(dur)}
          </span>
        </>
      );
      break;
    }
    default:
      body = (
        <>
          <span class="wm-engr">JAM</span>
          <span class="wm-ln" />
          <span class="wm-engr-s">ŞİMDİ</span>
          <span class="wm-engr-s">ÇALIYOR</span>
          <span class="wm-led-row">
            <span class={`wm-led ${now.playing ? "on blink" : ""}`} />
            <span class="wm-num">{now.playing ? "ÇALIYOR" : "DURDU"}</span>
          </span>
          {arrow}
        </>
      );
  }
  return (
    <Shell v={v} side="r" title="Çalan şarkı ve sırayı aç" onOpen={onOpen}>
      {body}
    </Shell>
  );
}
