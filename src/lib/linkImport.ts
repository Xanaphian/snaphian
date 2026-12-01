// Bağlantıdan MP3 ekleme: YouTube / SoundCloud ya da doğrudan ses dosyası adresi.
// Hem Kasetçalar sayfası hem de çark (MP3) görünümü aynı işi ve ilerlemeyi kullanır.
import { createStore } from "./store";
import { importUrl, kaset, saveTapes } from "./kaset";
import { isTauri, listen } from "./tauri";
import { toast } from "./ui";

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
};

export const linkJob = createStore<{ busy: boolean; label: string; err: string | null }>({ busy: false, label: "", err: null });

/** Bağlantıyı indirir, kitaplığa (ve verilmişse kasete) ekler. Başarıyla eklendiyse true döner. */
export async function runLinkImport(raw: string, tapeId: string | null = null): Promise<boolean> {
  const url = raw.trim();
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
    if (!r.added.length) {
      linkJob.set({ busy: false, err: "Dosya indi ama okunamadı ya da zaten ekli." });
      return false;
    }
    if (tapeId) await saveTapes(kaset.get().library.tapes.map((t) => (t.id === tapeId ? { ...t, track_ids: [...t.track_ids, ...r.added.map((a) => a.id)] } : t)));
    toast(`"${r.added[0].title}" KASETLERE EKLENDİ`.toLocaleUpperCase("tr-TR"), "ok");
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
