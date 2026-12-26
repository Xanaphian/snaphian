// Tarayıcı önizlemesi için sahte veri. Tauri içinde hiç kullanılmaz.
// Arayüzü Spotify hesabı olmadan denemek ve ekran görüntüsü almak içindir.

const palette = [
  ["#ff8a3d", "#5a1e0e"],
  ["#3dd6ff", "#0d2a4a"],
  ["#c3ff5c", "#1f3a10"],
  ["#ff5ca8", "#3a0f2a"],
  ["#ffd65c", "#4a3208"],
  ["#9b7bff", "#1d1440"],
  ["#5cffc8", "#0b3a2e"],
  ["#ff6a5c", "#3d0d0d"],
];

export function fakeCover(seed: number, label = ""): string {
  const [a, b] = palette[seed % palette.length];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600' viewBox='0 0 200 200'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='200' height='200' fill='url(#g)'/><circle cx='${60 + (seed * 37) % 80}' cy='${70 + (seed * 53) % 60}' r='${30 + (seed * 11) % 40}' fill='rgba(255,255,255,.18)'/><text x='14' y='186' font-family='monospace' font-size='22' fill='rgba(255,255,255,.85)'>${label}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

const img = (seed: number, label = "") => [{ url: fakeCover(seed, label), width: 300, height: 300 }];

const artists = [
  "Gece Treni", "Kuzey Rüzgârı", "Mavi Kaset", "Neon Ada", "Plak Kulübü", "Yarım Ay", "Sahil Radyosu", "Eski Dostlar",
].map((name, i) => ({ id: `ar${i}`, uri: `spotify:artist:ar${i}`, name, images: img(i + 3, name.slice(0, 2).toUpperCase()), genres: [["turkish rock", "anatolian rock"], ["turkish pop"], ["synthwave", "indie"], ["turkish hip hop", "turkish trap"], ["turkish rock"], ["indie", "turkish pop"], ["turkish folk"], ["arabesk"]][i] }));

const songNames = [
  "Gece Yarısı Otobanı", "Kıyıda Bekleyen", "Kaset Sesleri", "Son Vapur", "Neon Yağmur", "Uzak Şehir", "Analog Kalp",
  "Mavi Saatler", "Radyo Dalgası", "Eski Fotoğraflar", "Işıklar Sönerken", "Ritim ve Toz", "Akşam Güneşi", "Sessiz Liman",
  "Bant Kayması", "Hi-Fi Rüya", "Sabaha Karşı", "Uzun Yol", "Yaz Gecesi", "Kayıp Frekans",
];

const albums = Array.from({ length: 8 }, (_, i) => ({
  id: `al${i}`,
  uri: `spotify:album:al${i}`,
  name: ["Gece Sürüşü", "Kaset Günleri", "Frekans", "Kıyı", "Analog", "Neon Şehir", "Uzak", "Hi-Fi"][i],
  images: img(i, ["GS", "KG", "FR", "KI", "AN", "NŞ", "UZ", "HF"][i]),
  release_date: `${2018 + i}-0${(i % 9) + 1}-12`,
  album_type: i % 3 === 0 ? "single" : "album",
  artists: [artists[i % artists.length]],
  total_tracks: 10,
}));

const tracks = songNames.map((name, i) => ({
  id: `tr${i}`,
  uri: `spotify:track:tr${i}`,
  name,
  type: "track",
  artists: [artists[i % artists.length]],
  album: albums[i % albums.length],
  duration_ms: 150000 + ((i * 37000) % 140000),
  explicit: i % 7 === 3,
}));

const me = { id: "dinleyici", display_name: "Enes", uri: "spotify:user:dinleyici", images: [] };

const playlists = [
  "Gece Sürüşü", "Kahve ve Kaset", "Odaklan", "Yol Şarkıları", "Eski Defterler", "Pazar Sabahı", "Spor", "Yağmurlu Günler",
].map((name, i) => ({
  id: `pl${i}`,
  uri: `spotify:playlist:pl${i}`,
  name,
  description: i === 0 ? "Şehir ışıkları arkada kalırken." : "",
  images: img(i + 2, name.slice(0, 2).toUpperCase()),
  owner: i < 6 ? { id: me.id, display_name: me.display_name } : { id: "spotify", display_name: "Spotify" },
  public: i % 2 === 0,
  collaborative: false,
  items: { total: 20 },
  snapshot_id: "s1",
}));

const shows = ["Gece Sohbetleri", "Kayıt Dışı", "Bilim Saati"].map((name, i) => ({
  id: `sh${i}`,
  uri: `spotify:show:sh${i}`,
  name,
  publisher: "Bağımsız",
  description: "Haftalık bölümler.",
  images: img(i + 5, name.slice(0, 2).toUpperCase()),
  total_episodes: 12,
}));

const mockEpisode = (i: number, show = "") => ({
  id: `ep${i}${show === "sh0" ? "" : show}`,
  uri: `spotify:episode:ep${i}${show === "sh0" ? "" : show}`,
  type: "episode",
  name: `Bölüm ${40 - i}: ${songNames[(i + (Number(show.replace(/\D/g, "")) || 0) * 5) % songNames.length]}`,
  duration_ms: 1800000 + i * 60000,
  release_date: new Date(Date.now() - (i * 5 + 1 + (Number(show.replace(/\D/g, "")) || 0)) * 86400_000).toISOString().slice(0, 10),
  description: "Bu bölümde eski kasetleri, gece radyolarını ve şehir seslerini konuştuk.",
  images: (shows.find((s) => s.id === show) ?? shows[0]).images,
  resume_point: { resume_position_ms: i === 1 || i === 2 ? 600000 : 0, fully_played: i > 4 },
});

const pageOf = (items: any[]) => ({ items, total: items.length, next: null, offset: 0 });

export async function mockApi(path: string, opts: any): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  const p = path.replace(/^https:\/\/api\.spotify\.com\/v1/, "");
  if (opts?.method && opts.method !== "GET") {
    (globalThis as any).__mockWrites?.push([opts.method, p, opts.body]); // deneme betikleri yazılan istekleri okur
    return null;
  }
  if (p === "/me") return me;
  if (p === "/me/playlists") return pageOf(playlists);
  if (p.startsWith("/playlists/") && p.endsWith("/items")) {
    const id = p.split("/")[2];
    const pl = playlists.find((x) => x.id === id);
    if (pl && pl.owner.id !== me.id) throw Object.assign(new Error("BU LİSTENİN ŞARKILARI GÖRÜNTÜLENEMİYOR"), { status: 403 });
    // pl2'de iki tekrar: aynı şarkı bir kez daha ve aynı kaydın başka albümdeki kopyası
    const items = id === "pl2" ? [...tracks.slice(0, 6), tracks[1], ...tracks.slice(6), { ...tracks[3], id: `${tracks[3].id}b`, uri: `${tracks[3].uri}b` }] : tracks;
    return pageOf(items.map((t, i) => ({ item: t, added_by: { id: id === "pl2" && i % 3 === 1 ? "deniz.k" : me.id }, added_at: `2026-11-${String((i % 27) + 1).padStart(2, "0")}T10:00:00Z` })));
  }
  if (p.startsWith("/playlists/")) return playlists.find((x) => x.id === p.split("/")[2]) ?? playlists[0];
  if (p.startsWith("/albums/")) {
    const a = albums.find((x) => x.id === p.split("/")[2]) ?? albums[0];
    return { ...a, label: "Bağımsız", tracks: pageOf(tracks.slice(0, 10).map((t, i) => ({ ...t, album: undefined, disc_number: a.id === "al1" && i > 5 ? 2 : 1, track_number: a.id === "al1" && i > 5 ? i - 5 : i + 1 }))) };
  }
  if (p.startsWith("/tracks/")) {
    const t = tracks.find((x) => x.id === p.split("/")[2]) ?? tracks[0];
    return { ...t, popularity: 72, track_number: 4, album: { ...(t.album ?? albums[0]), release_date: "2004-05-12", album_type: "album", total_tracks: 11 } };
  }
  if (p.match(/^\/artists\/[^/]+\/albums/)) {
    // Yeni çıkanlar önizlemesi: sanatçıya göre değişen, yakın tarihli çıkışlar
    const k = Number(p.split("/")[2].replace(/\D/g, "")) || 0;
    return pageOf(albums.map((a, i) => ({ ...a, id: `${a.id}x${k}`, uri: `${a.uri}x${k}`, release_date: new Date(Date.now() - ((i * 7 + k * 5) % 160) * 86400_000).toISOString().slice(0, 10) })));
  }
  if (p.startsWith("/artists/")) return artists.find((x) => x.id === p.split("/")[2]) ?? artists[0];
  if (p === "/search") {
    return {
      tracks: pageOf(tracks.slice(0, 10)),
      artists: pageOf(artists.slice(0, 6)),
      albums: pageOf(albums.slice(0, 6)),
      playlists: pageOf(playlists.slice(0, 6)),
      shows: pageOf(shows),
      // Spotify aramada bölümün podcastini vermez
      episodes: pageOf(Array.from({ length: 6 }, (_, i) => ({ ...mockEpisode(i), images: shows[i % 3].images }))),
    };
  }
  if (p === "/me/tracks") {
    // ?many: uzun beğenilenler listesi (sayfalı yüklemeyi denemek için)
    if (/[?&]many\b/.test(location.search)) {
      const off = Number(opts?.query?.offset ?? 0);
      const items = Array.from({ length: Math.max(0, Math.min(50, 230 - off)) }, (_, k) => ({ track: tracks[(off + k) % tracks.length], added_at: "2026-11-20T10:00:00Z" }));
      return { ...pageOf(items), total: 230, offset: off, next: off + 50 < 230 ? `https://api.spotify.com/v1/me/tracks?offset=${off + 50}&limit=50` : null };
    }
    return { ...pageOf(tracks.map((t) => ({ track: t, added_at: "2026-11-20T10:00:00Z" }))), total: 20 };
  }
  if (p === "/me/albums") return pageOf(albums.map((a) => ({ album: a })));
  if (p === "/me/following") return { artists: { items: artists, next: null, cursors: {} } };
  if (p === "/me/episodes")
    return pageOf(
      Array.from({ length: 5 }, (_, i) => ({
        added_at: "2026-12-20T10:00:00Z",
        episode: { ...mockEpisode(i * 2), show: shows[i % 3], images: shows[i % 3].images },
      })),
    );
  if (p === "/artists") return { artists: String(opts?.query?.ids ?? "").split(",").map((id) => artists.find((a) => a.id === id) ?? null) };
  if (p === "/me/shows") return pageOf(shows.map((s) => ({ show: s })));
  if (p.match(/^\/shows\/[^/]+\/episodes/) && /[?&]many\b/.test(location.search)) {
    const off = Number(opts?.query?.offset ?? 0);
    const items = Array.from({ length: Math.max(0, Math.min(opts?.query?.limit ?? 50, 130 - off)) }, (_, i) => mockEpisode(off + i, p.split("/")[2]));
    return { items, total: 130, offset: off, next: off + items.length < 130 ? "more" : null };
  }
  if (p.match(/^\/shows\/[^/]+\/episodes/))
    return pageOf(Array.from({ length: Math.min(8, opts?.query?.limit ?? 8) }, (_, i) => mockEpisode(i, p.split("/")[2])));
  if (p.startsWith("/shows/")) return shows.find((x) => x.id === p.split("/")[2]) ?? shows[0];
  if (p === "/me/player/recently-played") return { items: tracks.slice(3, 15).map((t) => ({ track: t, played_at: "2026-11-26T20:00:00Z" })) };
  if (p === "/me/top/tracks") return pageOf(tracks.slice(5, 17));
  if (p === "/me/top/artists") {
    // Dönemler biraz farklı olsun ("Zevkin nasıl değişti")
    const r = opts?.query?.time_range;
    return pageOf(r === "short_term" ? artists.slice(0, -2) : r === "long_term" ? artists.slice(2) : artists);
  }
  if (p === "/me/library/contains") return (opts?.query?.uris ?? "").split(",").map((_: string, i: number) => i % 3 === 0);
  if (p === "/me/player/devices")
    return {
      devices: [
        { id: "d1", name: "Naphian", type: "Computer", is_active: true, is_restricted: false, volume_percent: 70 },
        { id: "d2", name: "Telefonum", type: "Smartphone", is_active: false, is_restricted: false, volume_percent: 50 },
        { id: "d3", name: "Salon Hoparlörü", type: "Speaker", is_active: false, is_restricted: false, volume_percent: 40 },
      ],
    };
  if (p === "/me/player/queue") return { currently_playing: tracks[2], queue: tracks.slice(3, 9) };
  return null;
}

export const mockTracks = tracks;

export const mockKaset = {
  tracks: [
    ["Bant 1 - Yaz", "Ev Kaydı", "Demo"],
    ["Akustik Prova", "Ev Kaydı", "Demo"],
    ["Gitar Solo", "Arkadaşlar", ""],
    ["Gece Radyosu Kaydı", "Bilinmeyen sanatçı", ""],
  ].map(([title, artist, album], i) => ({
    id: `k${i}`,
    path: `/muzik/${title}.mp3`,
    title,
    artist,
    album,
    duration_ms: 180000 + i * 23000,
    cover: null,
    added_at: 1764200000 + i,
  })),
  tapes: [{ id: "t1", name: "Ev Kayıtları", track_ids: ["k0", "k1"], color: "#ff8a3d" }],
};

/** Dinlenme sayıları (spotify_stats komutu): Spotify'ın GraphQL yanıtının ilgili kısmı. */
export function mockStats(op: string, variables: any): unknown {
  const plays = (i: number) => String(Math.round(48_000_000 / (i + 1) ** 1.3 + i * 13_771));
  const node = (t: (typeof tracks)[number], i: number) => ({
    track: {
      id: t.id,
      uri: t.uri,
      name: t.name,
      playcount: plays(i),
      duration: { totalMilliseconds: t.duration_ms },
      contentRating: { label: t.explicit ? "EXPLICIT" : "NONE" },
      playability: { playable: true },
      artists: { items: t.artists.map((a) => ({ uri: a.uri, profile: { name: a.name } })) },
      albumOfTrack: { uri: t.album.uri, coverArt: { sources: t.album.images } },
    },
  });
  if (op === "queryArtistOverview") {
    const id = String(variables?.uri ?? "").split(":")[2] ?? "";
    const own = tracks.filter((t) => t.artists[0].id === id);
    return { artistUnion: { __typename: "Artist", stats: { monthlyListeners: 827_517, followers: 412_300 }, profile: { biography: { text: "İstanbul&#39;da bir bodrum katında kurulan grup, ilk kasetini 1998&#39;de kendi imkânlarıyla kaydetti. <a href=\"spotify:artist:ar1\">Kuzey Rüzgârı</a> ile çıktıkları turneden sonra gece radyolarının vazgeçilmezi oldu. Şarkılarında uzun yollar, sessiz limanlar ve eski fotoğraflar var." } }, relatedContent: { relatedArtists: { items: artists.filter((x) => x.id !== id).map((x) => ({ id: x.id, uri: x.uri, profile: { name: x.name }, visuals: { avatarImage: { sources: x.images } } })) } }, discography: { topTracks: { items: (own.length ? own : tracks).slice(0, 10).map(node) } } } };
  }
  if (op === "getAlbum") return { albumUnion: { tracksV2: { totalCount: 10, items: tracks.slice(0, 10).map(node) } } };
  throw new Error("stats_unknown_query");
}
