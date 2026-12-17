// Profil araması ve profil sayfasının listeleri.
//
// Spotify Web API kullanıcı aramıyor (/search yalnız şarkı, sanatçı, albüm, liste, podcast,
// bölüm ve sesli kitap döner). Şubat 2026'dan beri kişisel katmanda /users/{id} ve
// /users/{id}/playlists uçları da kapalı. Bu yüzden profiller birkaç kaynaktan toplanır:
//   1. Yapıştırılan profil bağlantısı ya da spotify:user:… adresi (doğrudan o profil)
//   2. Sohbet'e bağlanmış Naphian kullanıcıları (Salon sunucusu, ad ya da kimlikle)
//   3. Kendi hesabın ve kitaplığındaki listelerin sahipleri
//   4. Spotify liste aramasında çıkan listelerin sahipleri
//   5. Yazılan şey bir kullanıcı kimliğine benziyorsa /users/{id} (uç açıksa)
// Hepsinde yalnız adı ya da kimliği aranan şeyi içeren profiller gösterilir.
import { sp } from "./spotify";
import { library } from "./library";
import { findNaphianUsers, naphianUser } from "./salon";
import type { Playlist } from "./types";

export interface ProfileHit {
  id: string;
  name: string;
  image?: string;
  /** Kartın alt yazısı */
  sub: string;
}

/** open.spotify.com/user/… bağlantısından ya da spotify:user:… adresinden kullanıcı kimliği. */
export function parseUserRef(q: string): string | null {
  const s = q.trim();
  const m = s.match(/^spotify:user:([^:\s]+)$/i) ?? s.match(/^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z-]+\/)?user\/([^/?#\s]+)/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
/** Ad ya da kimlik aranan şeyi içeriyor mu (büyük/küçük harf ve boşluk fark etmez). */
export function profileMatches(q: string, id: string, name?: string) {
  const n = norm(q);
  return !!n && (norm(id).includes(n) || (!!name && norm(name).includes(n)));
}
/** Sıralama: tam eşleşme önce, sonra baştan eşleşen. */
function rank(q: string, h: ProfileHit) {
  const n = norm(q);
  const a = norm(h.name);
  const b = norm(h.id);
  return a === n || b === n ? 0 : a.startsWith(n) || b.startsWith(n) ? 1 : 2;
}

/** Kullanıcı kimliğine benziyor mu (eski hesaplarda kullanıcı adı, yenilerde 25-28 karakter). */
const idLike = (q: string) => /^[a-z0-9._-]{2,64}$/i.test(q.trim());

/** Aynı aramayı tekrar tekrar /users/{id}'ye sormamak için. */
const directMemo = new Map<string, ProfileHit | null>();
async function direct(id: string): Promise<ProfileHit | null> {
  if (directMemo.has(id)) return directMemo.get(id)!;
  const u = await sp.userMaybe(id);
  const hit = u ? { id: u.id, name: u.display_name || u.id, image: u.images?.[0]?.url, sub: "Spotify profili" } : null;
  // uç kapalıyken null'ı saklama: sonradan açılırsa yine denensin (sp zaten boşuna istek atmaz)
  if (hit || !sp.usersClosed()) directMemo.set(id, hit);
  return hit;
}

/**
 * Profil araması. `playlists`: zaten yapılmış liste aramasının sonuçları (Tümü sekmesi);
 * `deep`: liste aramasını kendisi de yapar (Profiller sekmesi, daha çok sahip bulunur).
 */
export async function searchProfiles(q: string, opts: { playlists?: Playlist[]; deep?: boolean } = {}): Promise<ProfileHit[]> {
  const query = q.trim();
  const hits = new Map<string, ProfileHit>();
  const add = (h: ProfileHit, force = false) => {
    if (!h.id || (!force && !profileMatches(query, h.id, h.name))) return;
    const cur = hits.get(h.id);
    // fotoğrafı olan kaynak, fotoğrafsızın yerine geçer
    if (!cur) hits.set(h.id, h);
    else if (!cur.image && h.image) hits.set(h.id, { ...cur, image: h.image });
  };

  const ref = parseUserRef(query);
  if (ref) {
    const [sp1, nap] = await Promise.all([direct(ref), naphianUser(ref)]);
    add(sp1 ?? (nap ? { id: nap.id, name: nap.name, image: nap.avatar ?? undefined, sub: "Naphian kullanıcısı" } : { id: ref, name: ref, sub: "Profil" }), true);
    return [...hits.values()];
  }
  if (query.length < 2) return [];

  const searched = opts.deep
    ? Promise.all([0, 10, 20].map((off) => sp.search(query, ["playlist"], off, 10).then((r) => r.playlists?.items ?? []).catch(() => [] as Playlist[]))).then((x) => x.flat())
    : Promise.resolve([] as Playlist[]);
  const [nap, more, exact] = await Promise.all([
    findNaphianUsers(query).catch(() => []),
    searched,
    idLike(query) ? direct(query).catch(() => null) : Promise.resolve(null),
  ]);

  if (exact) add(exact, true);
  for (const u of nap) add({ id: u.id, name: u.name, image: u.avatar ?? undefined, sub: "Naphian kullanıcısı" });
  const { me, playlists: lib } = library.get();
  if (me) add({ id: me.id, name: me.display_name || me.id, image: me.images?.[0]?.url, sub: "Sen" });
  for (const p of [...lib, ...(opts.playlists ?? []), ...more]) if (p?.owner?.id) add({ id: p.owner.id, name: p.owner.display_name || p.owner.id, sub: "Liste sahibi" });

  return [...hits.values()].sort((a, b) => rank(query, a) - rank(query, b)).slice(0, 20);
}

/** Profil sayfasının başlığı: Spotify'dan, olmazsa Naphian Sohbet'ten, o da olmazsa eldeki addan. */
export async function profileInfo(id: string, name?: string): Promise<{ name: string; image?: string; followers?: number }> {
  const me = library.get().me;
  if (me?.id === id) return { name: me.display_name || id, image: me.images?.[0]?.url };
  const u = await sp.userMaybe(id);
  if (u) return { name: u.display_name || name || id, image: u.images?.[0]?.url, followers: u.followers?.total };
  const nap = await naphianUser(id).catch(() => null);
  return { name: nap?.name || name || id, image: nap?.avatar ?? undefined };
}

/**
 * Profilin çalma listeleri. Uç açıksa Spotify'ın verdiği herkese açık listeler (`partial: false`).
 * Kapalıysa bulunabilenler: kendi hesabınsa tüm listelerin, değilse kitaplığındaki ve
 * Spotify liste aramasında (adıyla) çıkan, bu kişinin sahibi olduğu listeler (`partial: true`).
 */
export async function profilePlaylists(id: string, name?: string, onPage?: (items: Playlist[]) => void): Promise<{ items: Playlist[]; partial: boolean }> {
  const me = library.get().me;
  if (me?.id === id) {
    const all = library.get().playlists.length ? library.get().playlists : await sp.allMyPlaylists();
    return { items: all.filter((p) => p.public !== false), partial: false };
  }
  const full = await sp.userPlaylistsMaybe(id, onPage);
  if (full) return { items: full, partial: false };

  const seen = new Set<string>();
  const out: Playlist[] = [];
  const take = (list: Playlist[]) => {
    const fresh = list.filter((p) => p?.owner?.id === id && !seen.has(p.id));
    fresh.forEach((p) => seen.add(p.id));
    out.push(...fresh);
    if (fresh.length) onPage?.(fresh);
  };
  take(library.get().playlists);
  const terms = [...new Set([name, id].filter((x): x is string => !!x && x.trim().length >= 2))];
  for (const t of terms) {
    const pages = await Promise.all([0, 10, 20].map((off) => sp.search(t, ["playlist"], off, 10).then((r) => r.playlists?.items ?? []).catch(() => [] as Playlist[])));
    take(pages.flat());
  }
  return { items: out, partial: true };
}
