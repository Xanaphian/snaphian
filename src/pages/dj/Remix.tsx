// DJ ekranının REMİKS sekmesi: B deck'e ikinci şarkıyı yükle, A ile üst üste çal.
// Üstte B'nin denetimleri: çalma (çal, birlikte başlat, tempo eşle, ton koru, fren), döngü ve anlık
// işaretler, B'nin sesi (vokalsiz / vokal öne, EQ, filtre, yankı, hol), geçiş biçimleri ve efekt
// sesleri; altta B'ye yüklenecek kasetler ve Spotify/YouTube'dan şarkı getirme.
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../../lib/store";
import { seek } from "../../lib/player";
import { coverSrc, importSearch, kaset } from "../../lib/kaset";
import { FADE_STYLES, autoFade, brakeB, deckB, hitCue, loadB, nudgeB, playPad, resetFxB, restartBoth, seekB, setBaseVol, setBassCut, setFade, setFxB, setKeyLock, setLoop, setMix, setRateB, setRemix, syncTempo, toggleB, type Pad } from "../../lib/deckB";
import { fmtTime } from "../../lib/format";
import { smart, smartRemix } from "../../lib/smartRemix";
import { Icon } from "../../components/Icon";
import { osd } from "./parts";
import type { Row } from "./Screen";

export function RemixScreen({ sel, setSel, rowsOut }: { sel: number; setSel: (n: number) => void; rowsOut: (r: Row[]) => void }) {
  const b = useStore(deckB, (s) => s);
  const sm = useStore(smart, (s) => s);
  const vol = (d: number) => {
    const v = Math.max(0, Math.min(100, deckB.get().baseVol + d));
    setBaseVol(v);
    osd(`REMİKS SESİ %${v}`);
  };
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
        <button
          class="dj-chip go dj-smart"
          disabled={sm.busy}
          onClick={() => void smartRemix().then(osd)}
          title="Tek tuşla remiks: çalan şarkıyı ölçer, kasetlerden tempo ve tonu en uyan şarkıyı B'ye yükler; hızı eşitler, tonu korur, B'nin basını keser, vuruşları hizalar ve karışımı ortaya getirir. Yine basınca başka bir şarkı dener."
        >
          <Icon name="spark" size={9} /> AKILLI REMİKS
        </button>
      </div>
      {sm.last && b.track && sm.last.b.startsWith(b.track.title) ? (
        <div class="dj-smart-sum">
          <span>
            <b>A</b> {sm.last.a}
          </span>
          <span>
            <b>B</b> {sm.last.b}
          </span>
          <i>uyum %{sm.last.score}</i>
        </div>
      ) : null}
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
            <button class={`dj-chip ${b.keyLock ? "on" : ""}`} onClick={() => (setKeyLock(!b.keyLock), osd(b.keyLock ? "TON SERBEST" : "TON KORUNUYOR"))} title="Ton koru: hızı değiştirince şarkının perdesi değişmesin">
              TON KORU
            </button>
            <button class="dj-chip" onClick={() => (brakeB(), osd("FREN"))} title="Plak freni: B yavaşlayarak durur">
              FREN
            </button>
            <button class="dj-chip" disabled={b.baseVol <= 0} onClick={() => vol(-10)} title="Remiksin sesini kıs">
              SES −
            </button>
            <span class="dj-rmx-vol">%{b.baseVol}</span>
            <button class="dj-chip" disabled={b.baseVol >= 100} onClick={() => vol(10)} title="Remiksin sesini aç">
              SES +
            </button>
          </div>
          <div class="dj-sec">DÖNGÜ · {b.bpmB ? `${Math.round(b.bpmB * b.rate)} BPM` : "tempo ölçülüyor"} · ANLIK İŞARETLER</div>
          <div class="dj-chips">
            {[1, 2, 4, 8, 16].map((n) => (
              <button key={n} class={`dj-chip ${b.loop?.beats === n ? "on" : ""}`} onClick={() => osd(setLoop(n) ? `DÖNGÜ ${n} VURUŞ` : "DÖNGÜ KAPALI")} title={`Şu andan başlayarak ${n} vuruşu tekrar et (yine basınca çık)`}>
                {n === 1 ? "1 VURUŞ" : n}
              </button>
            ))}
            <span class="dj-rmx-gap" />
            {b.cues.map((c, i) => (
              <button
                key={`c${i}`}
                class={`dj-chip ${c != null ? "on" : ""}`}
                onClick={() => {
                  const was = c;
                  const v = hitCue(i);
                  osd(was == null ? `İŞARET ${i + 1} KONDU · ${fmtTime(v ?? 0)}` : `İŞARET ${i + 1}`);
                }}
                onContextMenu={(e) => (e.preventDefault(), hitCue(i, true), osd(`İŞARET ${i + 1} SİLİNDİ`))}
                title={c == null ? "Boş işaret: basınca şimdiki yer kaydedilir" : `${fmtTime(c)} · basınca oraya atla · sağ tık: sil`}
              >
                {c == null ? `+${i + 1}` : `▶${i + 1}`}
              </button>
            ))}
          </div>
          <div class="dj-sec">B'NİN SESİ</div>
          <div class="dj-chips">
            {(
              [
                [0, "NORMAL", "B olduğu gibi"],
                [1, "VOKALSİZ", "Ortadaki vokal silinir (karaoke); bas ve davul kalır"],
                [2, "VOKAL ÖNE", "Ortadaki ses (vokal) öne çıkar, yanlardaki çalgılar azalır"],
              ] as const
            ).map(([v, l, tip]) => (
              <button key={l} class={`dj-chip ${b.voice === v ? "on" : ""}`} onClick={() => (setFxB({ voice: v }), osd(`B: ${l}`))} title={tip}>
                {l}
              </button>
            ))}
            <button class="dj-chip" onClick={() => (resetFxB(), osd("B SESİ SIFIRLANDI"))} title="EQ, filtre, yankı ve holü sıfırla">
              SIFIRLA
            </button>
          </div>
          {(
            [
              ["eqLow", "Bas", -24, 6],
              ["eqMid", "Orta", -24, 6],
              ["eqHigh", "Tiz", -24, 6],
            ] as const
          ).map(([k, l, lo, hi]) => (
            <div key={k} class={`dj-mx ${b[k] !== 0 ? "on" : ""}`}>
              <span class="dj-mx-l">B {l}</span>
              <input type="range" min={lo} max={hi} step={0.5} value={b[k]} onInput={(e) => setFxB({ [k]: Number((e.target as HTMLInputElement).value) })} onDblClick={() => setFxB({ [k]: 0 })} title="Çift tık: sıfır · en solda kesik" />
              <span class="dj-mx-v">{b[k] <= -23.5 ? "KESİK" : `${b[k] > 0 ? "+" : ""}${b[k]} dB`}</span>
            </div>
          ))}
          <div class={`dj-mx ${Math.abs(b.filter) > 0.02 ? "on" : ""}`}>
            <span class="dj-mx-l">B filtre</span>
            <input type="range" min={-1} max={1} step={0.01} value={b.filter} onInput={(e) => setFxB({ filter: Number((e.target as HTMLInputElement).value) })} onDblClick={() => setFxB({ filter: 0 })} title="Sola: boğuk · sağa: ince · çift tık: kapalı" />
            <span class="dj-mx-v">{Math.abs(b.filter) < 0.02 ? "kapalı" : b.filter < 0 ? `boğuk %${Math.round(-b.filter * 100)}` : `ince %${Math.round(b.filter * 100)}`}</span>
          </div>
          <div class={`dj-mx ${b.echo > 0 ? "on" : ""}`}>
            <span class="dj-mx-l">B yankı</span>
            <input type="range" min={0} max={1} step={0.01} value={b.echo} onInput={(e) => setFxB({ echo: Number((e.target as HTMLInputElement).value) })} onDblClick={() => setFxB({ echo: 0 })} />
            <span class="dj-mx-v">
              {[0.25, 0.5, 0.75, 1].map((v) => (
                <button key={v} class={`dj-mini ${b.echoBeat === v ? "on" : ""}`} onClick={() => setFxB({ echoBeat: v })} title="Yankı aralığı (vuruş)">
                  {v === 0.25 ? "¼" : v === 0.5 ? "½" : v === 0.75 ? "¾" : "1"}
                </button>
              ))}
            </span>
          </div>
          <div class={`dj-mx ${b.reverb > 0 ? "on" : ""}`}>
            <span class="dj-mx-l">B hol</span>
            <input type="range" min={0} max={1} step={0.01} value={b.reverb} onInput={(e) => setFxB({ reverb: Number((e.target as HTMLInputElement).value) })} onDblClick={() => setFxB({ reverb: 0 })} />
            <span class="dj-mx-v">%{Math.round(b.reverb * 100)}</span>
          </div>
          <div class="dj-sec">GEÇİŞ · {FADE_STYLES.find((f) => f.id === b.fadeStyle)?.tip}</div>
          <div class="dj-chips">
            {FADE_STYLES.map((f) => (
              <button key={f.id} class={`dj-chip ${b.fadeStyle === f.id ? "on" : ""}`} onClick={() => setFade({ fadeStyle: f.id })} title={f.tip}>
                {f.label}
              </button>
            ))}
            {[4, 8, 16].map((n) => (
              <button key={n} class={`dj-chip ${b.fadeSec === n ? "on" : ""}`} onClick={() => setFade({ fadeSec: n })} title={`${n} saniyede geç`} disabled={b.fadeStyle === "kes"}>
                {n} SN
              </button>
            ))}
            <button class="dj-chip go" onClick={() => osd(autoFade() ? "GEÇİŞ → B" : "GEÇİŞ → A")} title="Seçili biçimde öbür şarkıya geç">
              GEÇ {b.mix < 0.5 ? "→ B" : "→ A"}
            </button>
          </div>
          <div class="dj-sec">EFEKT SESLERİ</div>
          <div class="dj-chips">
            {(
              [
                ["korna", "KORNA"],
                ["siren", "SİREN"],
                ["lazer", "LAZER"],
                ["alkis", "ALKIŞ"],
                ["bom", "BOM"],
                ["rewind", "GERİ SAR"],
              ] as [Pad, string][]
            ).map(([p, l]) => (
              <button key={p} class="dj-chip pad" onClick={() => void playPad(p)} title="Mikserin üstüne kısa efekt sesi">
                {l}
              </button>
            ))}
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
        <input class="dj-q" placeholder="Kasetlerde ara ya da şarkı adı yaz…" value={q} onInput={(e) => (setQ((e.target as HTMLInputElement).value), setSel(0))} onKeyDown={(e) => e.key === "Enter" && !rows.length && (e.preventDefault(), void fetchSong())} />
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
