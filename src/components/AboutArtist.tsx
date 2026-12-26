// Sağ paneldeki "Sanatçı hakkında" kartı: çalan şarkının ilk sanatçısı, takip düğmesiyle.
import { useEffect, useState } from "preact/hooks";
import { fmtPlays, artistStats } from "../lib/stats";
import { player, refreshLiked, setLiked } from "../lib/player";
import { bestImage, idFromUri, recentRequests, sp } from "../lib/spotify";
import { useStore } from "../lib/store";
import type { Artist } from "../lib/types";
import { go } from "../lib/ui";

export function AboutArtist({ uri }: { uri?: string }) {
  const [a, setA] = useState<{ artist: Artist; listeners?: number; bio?: string } | null>(null);
  const followed = useStore(player, (s) => (uri ? !!s.liked[uri] : false));
  useEffect(() => {
    setA(null);
    if (!uri?.startsWith("spotify:artist:")) return;
    let live = true;
    // Şarkılar hızlı geçilirken her birinin sanatçısı sorulmasın
    const t = window.setTimeout(async () => {
      if (recentRequests(10 * 60_000) > 150) return;
      const id = idFromUri(uri);
      try {
        const artist = await sp.artist(id);
        if (!live) return;
        setA({ artist });
        refreshLiked([uri]);
        const st = await artistStats(id).catch(() => null);
        if (live && st) setA({ artist, listeners: st.monthlyListeners, bio: st.bio });
      } catch {} // Kart görünmez; şarkı çalmaya devam eder
    }, 1200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [uri]);
  if (!a || !uri) return null;
  const { artist } = a;
  const img = bestImage(artist.images, 300);
  const open = () => go({ page: "artist", id: artist.id });
  return (
    <section class="rp-card rp-about">
      <header class="rp-card-head">
        <span>Sanatçı hakkında</span>
      </header>
      {img ? <button class="rp-about-img" style={{ backgroundImage: `url("${img}")` }} title={artist.name} onClick={open} /> : null}
      <div class="rp-about-row">
        <div>
          <button class="rp-about-name" onClick={open}>
            {artist.name}
          </button>
          <div class="dim small">{a.listeners ? `${fmtPlays(a.listeners)} aylık dinleyici` : artist.genres?.slice(0, 2).join(", ") || "Sanatçı"}</div>
        </div>
        <button class="btn sm" aria-pressed={followed} onClick={() => setLiked([uri], !followed)}>
          {followed ? "Takiptesin" : "Takip et"}
        </button>
      </div>
      {a.bio ? (
        <button class="rp-about-bio" title="Sanatçı sayfasını aç" onClick={open}>
          {a.bio}
        </button>
      ) : null}
    </section>
  );
}
