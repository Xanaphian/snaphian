// Çark: "Şimdi çalıyor" ekranının büyük kapaklı düzen seçenekleri (1-10).
import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Icon } from "../components/Icon";
import { Marquee } from "../components/common";
import { Spectrum } from "../components/Visualizer";
import { useTicker } from "../components/Hifi";
import { useStore } from "../lib/store";
import { cycleRepeat, player, positionNow, seek, setLiked, toggleShuffle, useNow } from "../lib/player";
import { soloist } from "../lib/soloist";
import { settings } from "../lib/settings";
import { fmtTime } from "../lib/format";
import { getLyrics, lineIndex, type Lyrics } from "../lib/lyrics";
import { ui } from "../lib/ui";
import { sp } from "../lib/spotify";

/** Bazen çalan şarkı bilgisi sanatçısız gelir: şarkının kendisinden tamamla (şarkı başına bir kez). */
const artistCache = new Map<string, { name: string; uri?: string }[]>();
function useArtists(uri: string, given: { name: string; uri?: string }[]) {
  const [got, setGot] = useState(() => artistCache.get(uri));
  useEffect(() => {
    setGot(artistCache.get(uri));
    if (given.length || !uri.startsWith("spotify:track:") || artistCache.has(uri)) return;
    let dead = false;
    sp.track(uri.split(":")[2])
      .then((t) => {
        const a = (t?.artists ?? []).map((x) => ({ name: x.name, uri: x.uri }));
        artistCache.set(uri, a);
        if (!dead) setGot(a);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [uri, given.length]);
  return given.length ? given : got ?? [];
}

type Nav = { onArtist: (uri: string, name: string) => void; onAlbum: (uri: string, name: string) => void; onLyrics: () => void };

/** Bu düzenler ekranın başlık şeridini de kullanır (kapak tam boy). */
export const NOW_FULL = new Set([1, 4, 7]);

function Img({ src, class: cls = "" }: { src?: string; class?: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return <div class={`wv-img ${cls}`}>{src && !bad ? <img src={src} alt="" draggable={false} onError={() => setBad(true)} /> : <Icon name="disc" size={28} />}</div>;
}

function useLyricLine(on: boolean): string {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null>(null);
  const [line, setLine] = useState("");
  useEffect(() => {
    setLyr(null);
    setLine("");
    // yalnız söz satırı gösteren düzende ara: diğerlerinde her şarkı için boşuna istek atılmasın
    if (!now.item || !on) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, on]);
  useEffect(() => {
    const lines = lyr?.synced;
    if (!lines?.length) return;
    const t = setInterval(() => {
      const i = lineIndex(lines, positionNow());
      setLine(i >= 0 ? lines[i].text || "♪" : "♪");
    }, 250);
    return () => clearInterval(t);
  }, [lyr]);
  return line;
}

export function NowVariant({ v, onArtist, onAlbum, onLyrics }: { v: number } & Nav) {
  const now = useNow();
  const live = useTicker(positionNow, 250);
  // basılı tutup sürüklerken gösterilen konum (bırakınca oraya sarılır)
  const [scrub, setScrub] = useState<number | null>(null);
  const pos = scrub ?? live;
  const liked = useStore(player, (s) => (now.item ? !!s.liked[now.item.uri] : false));
  const src = useStore(player, (s) => s.source);
  const so = useStore(soloist, (s) => ({ shuffle: s.shuffle, repeat: s.repeat }));
  const ks = useStore(settings, (s) => ({ shuffle: s.kasetShuffle, repeat: s.kasetRepeat }));
  const shuf = src === "kaset" ? !!ks.shuffle : !!so.shuffle;
  const rep: "off" | "context" | "track" = src === "kaset" ? (ks.repeat === "all" ? "context" : ks.repeat === "one" ? "track" : "off") : so.repeat;
  const lyric = useLyricLine(v < 1 || v >= 10);
  const artists = useArtists(now.item?.uri ?? "", now.item?.artists ?? []);
  if (!now.item) return <div class="wl-note">Bir şey çalmıyor. MENÜ ile listelere dön.</div>;
  const it = now.item;
  const dur = now.durationMs || 0;
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  const isSp = it.uri.startsWith("spotify:");

  const name = <Marquee text={it.name} class="wv-name" />;
  const artist = (
    <div class="wv-artist">
      {artists.map((a, k) => (
        <>
          {k ? ", " : ""}
          {a.uri?.startsWith("spotify:artist:") ? (
            <button class="q-link" onClick={() => onArtist(a.uri!, a.name)}>
              {a.name}
            </button>
          ) : (
            a.name
          )}
        </>
      ))}
    </div>
  );
  const album = it.album?.name ? (
    <div class="wv-album">
      {it.album.uri && /^spotify:(album|show):/.test(it.album.uri) ? (
        <button class="q-link" onClick={() => onAlbum(it.album!.uri!, it.album!.name)}>
          {it.album.name}
        </button>
      ) : (
        it.album.name
      )}
    </div>
  ) : null;
  const goAlbum = () => it.album?.uri && onAlbum(it.album.uri, it.album.name);
  const acts = (
    <div class="wv-acts">
      {isSp ? (
        <button class={`wn-act ${liked ? "on" : ""}`} onClick={() => setLiked([it.uri], !liked)} title="Beğen">
          <Icon name={liked ? "heart" : "heartOutline"} size={12} />
        </button>
      ) : null}
      <button class="wn-act" onClick={onLyrics} title="Sözler">
        <Icon name="lyrics" size={12} />
      </button>
      {isSp ? (
        <button class="wn-act" onClick={() => ui.set({ dialog: { kind: "addToPlaylist", uris: [it.uri] } })} title="Listeye ekle">
          <Icon name="plus" size={12} />
        </button>
      ) : null}
    </div>
  );
  // karışık ve tekrar: ekranın dilinde iki geniş anahtar
  const modes = (
    <div class="wv-modes">
      <button class={`wv-mode ${shuf ? "on" : ""}`} onClick={toggleShuffle} title={`Karışık çal: ${shuf ? "açık" : "kapalı"}`}>
        <Icon name="shuffle" size={12} />
        <span class="wv-mode-t">
          <b>Karışık</b>
          <small>{shuf ? "Açık" : "Kapalı"}</small>
        </span>
      </button>
      <button class={`wv-mode ${rep !== "off" ? "on" : ""}`} onClick={cycleRepeat} title={`Tekrar: ${rep === "off" ? "kapalı" : rep === "context" ? "liste" : "şarkı"} (kapalı → liste → şarkı)`}>
        <Icon name={rep === "track" ? "repeatOne" : "repeat"} size={12} />
        <span class="wv-mode-t">
          <b>Tekrar</b>
          <small>{rep === "off" ? "Kapalı" : rep === "context" ? "Liste" : "Şarkı"}</small>
        </span>
      </button>
      <button class="wv-mode" onClick={onLyrics} title="Şarkı sözlerini aç">
        <Icon name="lyrics" size={12} />
        <span class="wv-mode-t">
          <b>Sözler</b>
          <small>Aç</small>
        </span>
      </button>
    </div>
  );
  const at = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  const bar = (
    <div
      class={`wn-seek ${scrub !== null ? "on" : ""}`}
      title="Basılı tut ve sürükle: şarkıda istediğin yere git"
      onPointerDown={(e) => {
        if (!dur) return;
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setScrub(at(e));
      }}
      onPointerMove={(e) => scrub !== null && setScrub(at(e))}
      onPointerUp={(e) => {
        if (scrub === null) return;
        seek(at(e));
        setScrub(null);
      }}
      onPointerCancel={() => setScrub(null)}
      onLostPointerCapture={() => setScrub(null)}
    >
      <div class="wn-bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <i class="wn-thumb" style={{ left: `${pct}%` }} />
    </div>
  );
  const times = (
    <div class="wn-times">
      <span>{fmtTime(pos)}</span>
      <span>-{fmtTime(Math.max(0, dur - pos))}</span>
    </div>
  );
  const wrap = (children: ComponentChildren) => <div class={`wv wv-${v} ${now.playing ? "playing" : ""}`}>{children}</div>;
  const cover = (cls = "") => (
    <button class={`wv-cover ${cls}`} onClick={goAlbum} title="Albüme git">
      <Img src={it.cover} />
    </button>
  );

  switch (v) {
    case 1: // Tam kapak
      return (
        wrap(<>
          <Img src={it.cover} class="wv-bg" />
          <div class="wv-shade">
            {name}
            {artist}
            {bar}
            {times}
          </div>
          <div class="wv-topacts">{acts}</div>
        </>)
      );
    case 2: // Ortalı büyük kapak
      return (
        wrap(<>
          {cover()}
          <div class="wv-c">
            {name}
            {artist}
          </div>
          {bar}
          {times}
        </>)
      );
    case 3: // Solda tam boy kapak
      return (
        wrap(<>
          {cover()}
          <div class="wv-col">
            <div class="wv-name2">{it.name}</div>
            {artist}
            {album}
            {acts}
            <div class="wv-grow" />
            {modes}
            <div class="wv-grow" />
            {bar}
            {times}
          </div>
        </>)
      );
    case 4: // Bulanık zemin
      return (
        wrap(<>
          <Img src={it.cover} class="wv-blur" />
          {cover()}
          <div class="wv-c">
            {name}
            {artist}
          </div>
          {bar}
          {times}
        </>)
      );
    case 5: // Plak kılıfı
      return (
        wrap(<>
          <div class="wv-sleeve">
            <div class="wv-disc">
              <Img src={it.cover} class="wv-label" />
            </div>
            {cover()}
          </div>
          <div class="wv-c">
            {name}
            {artist}
          </div>
          {bar}
          {times}
        </>)
      );
    case 6: // Dönen plak
      return (
        wrap(<>
          <div class="wv-vinyl">
            <Img src={it.cover} class="wv-vlabel" />
            <span class="wv-hole" />
          </div>
          <div class="wv-col">
            <div class="wv-name2">{it.name}</div>
            {artist}
            {album}
            <div class="wv-grow" />
            {bar}
            {times}
          </div>
        </>)
      );
    case 7: // Afiş
      return (
        wrap(<>
          <Img src={it.cover} class="wv-banner" />
          <div class="wv-poster">
            <div class="wv-name3">{it.name}</div>
            {artist}
          </div>
          <div class="wv-foot">
            {bar}
            {times}
          </div>
        </>)
      );
    case 8: // Polaroid
      return (
        wrap(<>
          <div class="wv-pola">
            <Img src={it.cover} />
            <span class="wv-pola-cap">{it.name}</span>
          </div>
          <div class="wv-col">
            {artist}
            {album}
            {acts}
            <div class="wv-grow" />
            {bar}
            {times}
          </div>
        </>)
      );
    case 9: { // Halka
      const R = 76;
      const C = 2 * Math.PI * R;
      return (
        wrap(<>
          <div class="wv-ring">
            <svg viewBox="0 0 164 164" aria-hidden="true">
              <circle cx="82" cy="82" r={R} class="wv-ring-bg" />
              <circle cx="82" cy="82" r={R} class="wv-ring-fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - pct / 100) }} />
            </svg>
            <Img src={it.cover} class="wv-round" />
          </div>
          <div class="wv-c">
            {name}
            {artist}
            <div class="wv-t">
              {fmtTime(pos)} / {fmtTime(dur)}
            </div>
          </div>
        </>)
      );
    }
    case 10: // Kapak + söz + spektrum
    default:
      return (
        wrap(<>
          <div class="wv-row">
            {cover()}
            <div class="wv-col">
              <div class="wv-name2">{it.name}</div>
              {artist}
              {album}
              <Spectrum bars={14} height={22} segs={6} />
            </div>
          </div>
          <div class="wv-lyric">{lyric || "♪"}</div>
          {bar}
          {times}
        </>)
      );
  }
}
