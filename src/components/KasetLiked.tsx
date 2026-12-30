// Beğenilen Şarkılar'daki "Kasetlerden" bölümü: beğenilen yerel dosyalar. Yalnız Naphian'da görünür.
import { useMemo, useState } from "preact/hooks";
import { coverSrc, enqueueKaset, kaset, playKaset, type KasetTrack } from "../lib/kaset";
import { LIKED_TAPE, likedKasetIds } from "../lib/kasetLikes";
import { fmtTime, plural } from "../lib/format";
import { player, setLiked } from "../lib/player";
import { settings } from "../lib/settings";
import { useStore } from "../lib/store";
import { openMenu, toast } from "../lib/ui";
import { Cover } from "./common";
import { Icon } from "./Icon";

const SHORT = 5;

export function KasetLike({ id }: { id: string }) {
  const uri = `kaset:${id}`;
  const on = useStore(player, (s) => !!s.liked[uri]);
  return (
    <button
      class={`like ${on ? "on" : ""}`}
      aria-pressed={on}
      title={on ? "Beğenilenlerden çıkar" : "Beğenilenlere ekle (yalnız Naphian'da görünür)"}
      onClick={(e) => {
        e.stopPropagation();
        setLiked([uri], !on);
      }}
      onDblClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Icon name={on ? "heart" : "heartOutline"} size={14} />
    </button>
  );
}

export function KasetLiked() {
  const lib = useStore(kaset, (s) => s.library);
  const likes = useStore(settings, (s) => s.kasetLiked);
  const now = useStore(kaset, (s) => ({ id: s.current?.id, playing: s.playing }));
  const source = useStore(player, (s) => s.source);
  const [open, setOpen] = useState(false);
  const list = useMemo(() => {
    const by = new Map(lib.tracks.map((t) => [t.id, t]));
    return likedKasetIds(lib, likes).map((id) => by.get(id)!);
  }, [lib, likes]);
  if (!list.length) return null;
  const play = (t?: KasetTrack) => playKaset(list.map((x) => x.id), t?.id, LIKED_TAPE);
  const enqueue = (t: KasetTrack, next: boolean) => {
    enqueueKaset([t.id], next);
    toast("SIRAYA EKLENDİ", "ok");
  };
  return (
    <section class="kaset-liked">
      <div class="row-between">
        <h2 class="keep">Kasetlerden · {plural(list.length, "şarkı")}</h2>
        <span>
          {list.length > SHORT ? (
            <button class="btn sm" onClick={() => setOpen(!open)}>
              {open ? "Daha az göster" : "Tümünü göster"}
            </button>
          ) : null}
          <button class="btn sm" onClick={() => play()}>
            <Icon name="play" size={12} /> Çal
          </button>
        </span>
      </div>
      <div class="dim small">Bilgisayarındaki dosyalar. Yalnız Naphian'da görünür, Spotify hesabına eklenmez.</div>
      <div class="tracklist cols-num-title-album-like-dur">
        {(open ? list : list.slice(0, SHORT)).map((t, i) => {
          const isNow = source === "kaset" && now.id === t.id;
          return (
            <div
              key={t.id}
              class={`tl-row ${isNow ? "now" : ""}`}
              onDblClick={() => play(t)}
              onContextMenu={(e) =>
                openMenu(e, [
                  { label: "ÇAL", run: () => play(t) },
                  { label: "SIRADAKİ OLARAK ÇAL", run: () => enqueue(t, true) },
                  { label: "SIRAYA EKLE", run: () => enqueue(t, false) },
                  { label: "", sep: true },
                  { label: "BEĞENİLENLERDEN ÇIKAR", run: () => setLiked([`kaset:${t.id}`], false) },
                ])
              }
            >
              <span class="c-num">
                <span class="n">{isNow && now.playing ? <span class="eq-mini"><i /><i /><i /></span> : i + 1}</span>
                <button class="row-play" title="Çal" onClick={() => play(t)}>
                  <Icon name="play" size={12} />
                </button>
              </span>
              <span class="c-title">
                <Cover src={coverSrc(t)} size={36} label={t.title} />
                <span class="tt">
                  <span class="t-name">{t.title}</span>
                  <span class="t-artist">{t.artist}</span>
                </span>
              </span>
              <span class="c-album">{t.album}</span>
              <span class="c-like">
                <KasetLike id={t.id} />
              </span>
              <span class="c-dur">{fmtTime(t.duration_ms)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
