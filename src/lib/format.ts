export function fmtTime(ms: number): string {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function fmtTotal(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} dk`;
  const h = Math.floor(min / 60);
  return `${h} sa ${min % 60} dk`;
}

export function fmtDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
}

export function year(date?: string) {
  return date ? date.slice(0, 4) : "";
}

export function upper(s: string) {
  return s.toLocaleUpperCase("tr-TR");
}

export function plural(n: number, word: string) {
  return `${n.toLocaleString("tr-TR")} ${word}`;
}

/** Spotify açıklamalarındaki HTML'i düz metne çevir. */
export function stripHtml(s?: string): string {
  if (!s) return "";
  // DOMParser: metindeki resim ve betikler yüklenmez, çalışmaz
  return new DOMParser().parseFromString(s, "text/html").body.textContent ?? "";
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "İYİ GECELER";
  if (h < 12) return "GÜNAYDIN";
  if (h < 18) return "TÜNAYDIN";
  return "İYİ AKŞAMLAR";
}

/** "SON ÇALINANLAR" → "Son çalınanlar" (Türkçe kurallarıyla). */
export function sentence(s: string): string {
  const l = s.toLocaleLowerCase("tr-TR");
  const out = l.charAt(0).toLocaleUpperCase("tr-TR") + l.slice(1);
  // Yabancı özel adlar Türkçe küçültmede bozulmasın (SPOTIFY → spotıfy olmasın)
  return out.replace(/spotıfy/gi, "Spotify").replace(/dıscord/gi, "Discord").replace(/soloıst/gi, "Soloist").replace(/hı-fı/gi, "Hi-Fi").replace(/lo-fı/gi, "Lo-fi").replace(/clıent ıd/gi, "Client ID");
}
