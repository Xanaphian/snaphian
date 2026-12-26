// Bağlantıdan MP3 ekleme: YouTube / SoundCloud ya da doğrudan ses dosyası adresi.
// Hem Kasetçalar sayfası hem de çark (MP3) görünümü aynı işi ve ilerlemeyi kullanır.
import { createStore } from "./store";
import { cancelPlaylist, importPlaylist, importUrl, kaset, loadKaset, saveTapes } from "./kaset";
import { isTauri, listen } from "./tauri";
import { toast } from "./ui";
import { ytReady } from "./youtube";

const URL_ERRORS: Record<string, string> = {
  bad_url: "Bu bir bağlantı değil. https:// ile başlayan bir adres yapıştır.",
  not_audio_page: "Bu bağlantı bir web sayfası, ses dosyası değil. Dosyanın kendisine giden bağlantıyı (…mp3, …flac) yapıştır.",
  not_audio: "Bu bağlantıda bir ses dosyası bulunamadı.",
  too_big: "Dosya çok büyük (en çok 600 MB).",
  http_status: "Sunucu dosyayı vermedi",
  media_private: "Bu şarkı özel ya da giriş istiyor, indirilemedi.",
  media_unavailable: "Bu şarkı artık yok ya da kaldırılmış.",
  media_geo: "Bu şarkı bulunduğun ülkede indirilemiyor.",
  windows_only: "Bağlantıdan MP3 indirme şimdilik sadece Windows'ta çalışır.",
  network: "Bağlantı kurulamadı. İnternetini kontrol et.",
  not_playlist: "Bu bir YouTube oynatma listesi bağlantısı değil (içinde list= olmalı).",
  playlist_empty: "Listede indirilebilecek şarkı yok (boş, özel ya da silinmiş videolar).",
  playlist_busy: "Şu an başka bir liste iniyor. Bitmesini bekle ya da iptal et.",
  yt_session_expired: "YouTube oturumunun süresi dolmuş. Ayarlar > Bağlantılar'dan yeniden bağlan.",
  yt_quota: "YouTube bugünlük istek sınırına ulaşıldı. Yarın yeniden dene.",
};

export function urlErrorText(e: unknown) {
  const s = String(e);
  if (s.startsWith("streaming_site:")) {
    const name = s.split(":")[1];
    return `${name} bağlantıları desteklenmiyor: bu servis şarkıları kopya korumalı yayınlıyor ya da indirmeye izin vermiyor. YouTube, SoundCloud ya da doğrudan bir ses dosyası bağlantısı yapıştır.`;
  }
  if (s.startsWith("media_failed:")) return `İndirilemedi: ${s.slice(13)}`;
  for (const [k, v] of Object.entries(URL_ERRORS)) if (s.startsWith(k)) return k === "http_status" ? `${v} (${s.split(":")[1]}).` : v;
  return s.slice(0, 200);
}

const STAGE_TEXT: Record<string, string> = {
  tools: "İlk kullanım: araçlar kuruluyor",
  download: "İndiriliyor",
  convert: "MP3'e çevriliyor…",
  list: "Liste okunuyor…",
};

const TAPE_COLORS = ["#ff8a3d", "#3dd6ff", "#c3ff5c", "#ff5ca8", "#ffd65c", "#9b7bff"];

/** YouTube oynatma listesi bağlantısı mı? (list= parametresi olan youtube.com / youtu.be adresi) */
export function isPlaylistUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    const h = u.hostname.toLowerCase();
    const yt = ["youtube.com", "youtu.be", "music.youtube.com"].some((x) => h === x || h.endsWith(`.${x}`));
    return yt && !!u.searchParams.get("list")?.trim();
  } catch {
    return false;
  }
}

/** Listeli bağlantıda tek bir video da var mı (watch?v=…&list=… ya da youtu.be/…?list=…)? */
export function hasSingleVideo(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return !!u.searchParams.get("v") || (u.hostname.toLowerCase().endsWith("youtu.be") && u.pathname.length > 1);
  } catch {
    return false;
  }
}

export interface PlaylistJob {
  busy: boolean;
  /** İnen listenin kaseti (ilk ilerleme olayıyla gelir) */
  tapeId: string | null;
  name: string;
  done: number;
  total: number;
  failed: number;
  current: string;
  /** Şu anki şarkının aşaması: "İndiriliyor %40" gibi */
  stage: string;
  err: string | null;
  cancelling: boolean;
}

export const playlistJob = createStore<PlaylistJob>({
  busy: false,
  tapeId: null,
  name: "",
  done: 0,
  total: 0,
  failed: 0,
  current: "",
  stage: "",
  err: null,
  cancelling: false,
});

/**
 * YouTube oynatma listesindeki bütün şarkıları indirip liste sırasıyla bir kasete koyar.
 * `tapeId` verilirse o kaset güncellenir (yalnız yeni şarkılar iner). Kasetin kimliğini döndürür.
 */
export async function runPlaylistImport(raw: string, tapeId: string | null = null): Promise<string | null> {
  const url = raw.trim();
  if (!url || playlistJob.get().busy) return null;
  if (!isTauri) {
    toast("TARAYICI ÖNİZLEMESİNDE İNDİRME YOK", "info");
    return null;
  }
  playlistJob.set({ busy: true, tapeId, name: "", done: 0, total: 0, failed: 0, current: "", stage: STAGE_TEXT.list, err: null, cancelling: false });
  const uns: (() => void)[] = [];
  let refresh: number | undefined;
  try {
    uns.push(
      await listen<{ tape_id: string; name: string; done: number; total: number; failed: number; current: string }>("kaset-playlist", (p) => {
        playlistJob.set({ tapeId: p.tape_id, name: p.name, done: p.done, total: p.total, failed: p.failed, current: p.current, stage: "" });
        // Kaset her şarkıdan sonra kaydedilir: liste ekranda canlı dolsun.
        clearTimeout(refresh);
        refresh = window.setTimeout(() => loadKaset(), 150);
      }),
    );
    uns.push(
      await listen<{ stage: string; pct: number | null }>("kaset-stage", (p) => {
        const base = STAGE_TEXT[p.stage] ?? "İndiriliyor";
        playlistJob.set({ stage: p.stage === "convert" || p.stage === "list" || p.pct == null ? base : `${base} %${Math.round(p.pct)}` });
      }),
    );
    const color = tapeId ? null : TAPE_COLORS[kaset.get().library.tapes.length % TAPE_COLORS.length];
    // YouTube hesabı bağlıysa (Ayarlar'dan açılmışsa) liste hesabın izniyle okunur: özel listeler de iner.
    const r = await importPlaylist(url, tapeId, color, ytReady());
    const ok = r.total - r.failed.length;
    const msg = r.cancelled
      ? `"${r.name}" İPTAL EDİLDİ · ${r.added} ŞARKI İNDİ`
      : `"${r.name}" HAZIR · ${ok}/${r.total} ŞARKI${r.failed.length ? ` · ${r.failed.length} İNEMEDİ` : ""}`;
    toast(msg.toLocaleUpperCase("tr-TR"), r.failed.length && !ok ? "info" : "ok");
    playlistJob.set({
      busy: false,
      tapeId: r.tape_id,
      err: r.failed.length ? `İnemeyen ${r.failed.length} şarkı: ${r.failed.slice(0, 5).join(", ")}${r.failed.length > 5 ? "…" : ""}` : null,
    });
    return r.tape_id;
  } catch (e) {
    playlistJob.set({ busy: false, err: urlErrorText(e) });
    return null;
  } finally {
    clearTimeout(refresh);
    uns.forEach((u) => u());
    if (playlistJob.get().busy) playlistJob.set({ busy: false });
  }
}

export async function stopPlaylistImport() {
  if (!playlistJob.get().busy) return;
  playlistJob.set({ cancelling: true, stage: "İptal ediliyor, bu şarkı bitince duracak…" });
  await cancelPlaylist().catch(() => {});
}

export const linkJob = createStore<{ busy: boolean; label: string; err: string | null }>({ busy: false, label: "", err: null });

/**
 * Bağlantıyı indirir, kitaplığa (ve verilmişse kasete) ekler. Başarıyla eklendiyse true döner.
 * YouTube oynatma listesi bağlantısıysa (`single` değilse) bütün liste kendi kasetine iner.
 */
export async function runLinkImport(raw: string, tapeId: string | null = null, single = false): Promise<boolean> {
  const url = raw.trim();
  if (!single && isPlaylistUrl(url)) return (await runPlaylistImport(url)) !== null;
  if (!url || linkJob.get().busy) return false;
  if (!isTauri) {
    toast("TARAYICI ÖNİZLEMESİNDE İNDİRME YOK", "info");
    return false;
  }
  linkJob.set({ busy: true, label: "İndiriliyor…", err: null });
  let stage: string | null = null;
  const show = (pct: number | null) => {
    const base = stage && STAGE_TEXT[stage] ? STAGE_TEXT[stage] : "İndiriliyor";
    linkJob.set({ label: stage === "convert" ? base : pct !== null ? `${base} %${pct}` : `${base}…` });
  };
  const uns: (() => void)[] = [];
  try {
    uns.push(await listen<{ received: number; total: number | null }>("kaset-download", (p) => show(p.total ? Math.round((p.received / p.total) * 100) : null)));
    uns.push(
      await listen<{ stage: string; pct: number | null }>("kaset-stage", (p) => {
        stage = p.stage;
        show(p.pct == null ? null : Math.round(p.pct));
      }),
    );
    const r = await importUrl(url);
    // Şarkı kitaplıkta zaten varsa da istenen kasete girsin
    const got = r.added.length ? r.added : r.library.tracks.filter((t) => r.skipped.includes(t.path));
    if (!got.length) {
      linkJob.set({ busy: false, err: "Dosya indi ama okunamadı." });
      return false;
    }
    const tape = tapeId ? kaset.get().library.tapes.find((t) => t.id === tapeId) : undefined;
    const ids = got.map((a) => a.id).filter((id) => !tape?.track_ids.includes(id));
    if (!r.added.length && (!tape || !ids.length)) {
      linkJob.set({ busy: false, err: tape ? "Bu şarkı zaten bu kasette." : "Bu şarkı zaten kitaplığında." });
      return false;
    }
    if (tape && ids.length) await saveTapes(kaset.get().library.tapes.map((t) => (t.id === tape.id ? { ...t, track_ids: [...t.track_ids, ...ids] } : t)));
    toast(`"${got[0].title}" ${r.added.length ? "KASETLERE" : "KASETE"} EKLENDİ`.toLocaleUpperCase("tr-TR"), "ok");
    linkJob.set({ busy: false, label: "", err: null });
    return true;
  } catch (e) {
    linkJob.set({ busy: false, label: "", err: urlErrorText(e) });
    return false;
  } finally {
    uns.forEach((u) => u());
    if (linkJob.get().busy) linkJob.set({ busy: false });
  }
}
