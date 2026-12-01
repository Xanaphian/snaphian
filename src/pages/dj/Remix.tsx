// DJ ekranının REMİKS sekmesi: B deck'e ikinci şarkıyı yükle, A ile üst üste çal.
// Üstte B'nin denetimleri (çal, baştan birlikte, tempo eşle, hız, karışım, bas kes, otomatik geçiş),
// altta B'ye yüklenecek kasetler ve Spotify/YouTube'dan şarkı getirme.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../../lib/store";
import { seek } from "../../lib/player";
import { coverSrc, importSearch, kaset } from "../../lib/kaset";
import { autoFade, deckB, loadB, nudgeB, restartBoth, seekB, setBassCut, setMix, setRateB, setRemix, syncTempo, toggleB } from "../../lib/deckB";
import { fmtTime } from "../../lib/format";
import { Icon } from "../../components/Icon";
import { osd } from "./parts";
import type { Row } from "./Screen";

export function RemixScreen({ sel, setSel, rowsOut }: { sel: number; setSel: (n: number) => void; rowsOut: (r: Row[]) => void }) {
  const b = useStore(deckB, (s) => s);
  const tracks = useStore(kaset, (s) => s.library.tracks);
  const [q, setQ] = useState("");
  const [fetching, setFetching] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const rows: Row[] = tracks
    .filter((t) => !q.trim() || `${t.title} ${t.artist}`.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR")))
    .slice(0, 200)
    .map((t) => ({ key: t.id, label: t.title, sub: t.artist, img: coverSrc(t) ?? "", on: b.track?.id === t.id, run: () => void loadB(t).then(() => osd(`B DECK: ${t.title.toLocaleUpperCase("tr-TR")}`)) }));
  useEffect(() => rowsOut(rows), [tracks, q, b.track?.id]);
  useEffect(() => {
    listRef.current?.querySelector(".dj-row.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const fetchSong = async () => {
    const qq = q.trim();
    if (!qq || fetching) return;
    setFetching(true);
    osd("YOUTUBE'DAN KASETE İNDİRİLİYOR");
    try {
      const t = await importSearch(qq);
      if (!t) return osd("BULUNAMADI");
      setQ("");
      await loadB(t);
      osd(`B DECK: ${t.title.toLocaleUpperCase("tr-TR")}`);
    } catch (e) {
      osd(`İNDİRİLEMEDİ: ${String(e).slice(0, 40)}`);
    } finally {
      setFetching(false);
    }
  };
  const pct = b.durMs ? b.posMs / b.durMs : 0;

  return (
    <div class="dj-list dj-pad-s dj-rmx" ref={listRef}>
      <div class="dj-rmx-head">
        <button class={`dj-chip ${b.on ? "on" : ""}`} onClick={() => (setRemix(!b.on), osd(b.on ? "REMİKS KAPALI" : "REMİKS AÇIK · CROSSFADER A ↔ B"))} title="Açıkken crossfader iki şarkı arasında geçiş yapar">
          REMİKS {b.on ? "AÇIK" : "KAPALI"}
        </button>
        <span class="dj-rmx-b">
          <b>B:</b> {b.track ? `${b.track.title} · ${b.track.artist}` : "aşağıdan bir şarkı seç"}
        </span>
        {b.busy ? <em>{b.busy}</em> : null}
      </div>
      {b.track ? (
        <>
          <div class="dj-chips">
            <button class={`dj-chip ${b.playing ? "on" : ""}`} onClick={toggleB} title="B'yi çal / duraklat">
              <Icon name={b.playing ? "pause" : "play"} size={9} /> B
            </button>
            <button class="dj-chip" onClick={() => void restartBoth(seek).then(() => osd("İKİSİ BAŞTAN"))} title="A ve B'yi aynı anda baştan başlat">
              BİRLİKTE BAŞLAT
            </button>
            <button class="dj-chip" onClick={() => void syncTempo().then(osd)} title="İki şarkının temposunu ölç, B'nin hızını A'ya eşitle (A kaset şarkısıysa)">
              TEMPO EŞLE
            </button>
            <button class="dj-chip" onClick={() => nudgeB(-100)} title="B'yi biraz geri al (vuruşları hizala)">
              ◀ 0.1
            </button>
            <button class="dj-chip" onClick={() => nudgeB(100)} title="B'yi biraz ileri al (vuruşları hizala)">
              0.1 ▶
            </button>
            <button class={`dj-chip ${b.bassCut ? "on" : ""}`} onClick={() => (setBassCut(!b.bassCut), osd(b.bassCut ? "B BAS AÇIK" : "B BAS KESİK"))} title="B'nin basını kes: iki bas üst üste binip çamurlaşmasın">
              B BAS KES
            </button>
            <button class="dj-chip" onClick={() => osd(autoFade() ? "OTOMATİK GEÇİŞ → B" : "OTOMATİK GEÇİŞ → A")} title="8 saniyede öbür şarkıya yumuşak geçiş">
              OTOMATİK GEÇİŞ
            </button>
          </div>
          <div class="dj-mx on">
            <span class="dj-mx-l">B konumu</span>
            <input type="range" min={0} max={1} step={0.001} value={pct} onInput={(e) => seekB(Number((e.target as HTMLInputElement).value) * b.durMs)} />
            <span class="dj-mx-v">
              {fmtTime(b.posMs)} / {fmtTime(b.durMs)}
            </span>
          </div>
          <div class={`dj-mx ${b.rate !== 1 ? "on" : ""}`}>
            <span class="dj-mx-l">B hızı</span>
            <input type="range" min={0.85} max={1.15} step={0.005} value={b.rate} onInput={(e) => setRateB(Number((e.target as HTMLInputElement).value))} onDblClick={() => setRateB(1)} title="Çift tık: normal hız" />
            <span class="dj-mx-v">
              %{(b.rate * 100).toFixed(1)}
              {b.bpmB ? ` · ${Math.round(b.bpmB * b.rate)} BPM` : ""}
            </span>
          </div>
          <div class={`dj-mx ${b.on ? "on" : ""}`}>
            <span class="dj-mx-l">Karışım A ↔ B</span>
            <input type="range" min={0} max={1} step={0.01} value={b.mix} onInput={(e) => setMix(Number((e.target as HTMLInputElement).value))} onDblClick={() => setMix(0.5)} disabled={!b.on} title="Crossfader ile aynı · çift tık: ortala" />
            <span class="dj-mx-v">{b.mix < 0.03 ? "yalnız A" : b.mix > 0.97 ? "yalnız B" : Math.abs(b.mix - 0.5) < 0.03 ? "ikisi eşit" : b.mix < 0.5 ? "A ağır" : "B ağır"}</span>
          </div>
        </>
      ) : null}
      <div class="dj-sec">B DECK'E ŞARKI · kasetlerden seç ya da adını yazıp YouTube'dan getir</div>
      <div class="dj-rmx-q">
        <input class="dj-q" placeholder="Kasetlerde ara ya da şarkı adı yaz…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === "Enter" && !rows.length && (e.preventDefault(), void fetchSong())} />
        <button class="dj-chip" disabled={!q.trim() || fetching} onClick={() => void fetchSong()} title="Bu adla YouTube'da ara, Kasetler'e indir ve B'ye yükle">
          {fetching ? "İNİYOR…" : "GETİR"}
        </button>
      </div>
      {rows.length === 0 ? <div class="dj-empty">{tracks.length ? "Eşleşen kaset yok · GETİR ile YouTube'dan indir" : "Kasetlerin boş · GETİR ile YouTube'dan şarkı indir"}</div> : null}
      {rows.map((r, i) => (
        <button key={r.key} class={`dj-row ${i === sel ? "sel" : ""} ${r.on ? "on" : ""}`} onClick={() => (setSel(i), r.run())} onMouseEnter={() => setSel(i)} tabIndex={-1}>
          <span class="dj-ri">{r.img ? <img src={r.img} alt="" /> : <Icon name="tape" size={12} />}</span>
          <span class="dj-rt">
            <b>{r.label}</b>
            {r.sub ? <small>{r.sub}</small> : null}
          </span>
          {r.on ? <span class="dj-dot" /> : null}
        </button>
      ))}
    </div>
  );
}
