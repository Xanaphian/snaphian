import type { ComponentChildren } from "preact";
import { KEYS } from "../lib/keys";

/** Spotify tarzı ayar satırı: solda başlık ve kısa açıklama, sağda denetim. */
export function SetRow({ title, hint, children, stack = false }: { title: string; hint?: ComponentChildren; children: ComponentChildren; stack?: boolean }) {
  return (
    <div class={`srow ${stack ? "stack" : ""}`}>
      <div class="srow-text">
        <div class="srow-title">{title}</div>
        {hint ? <div class="srow-hint">{hint}</div> : null}
      </div>
      <div class="srow-ctl">{children}</div>
    </div>
  );
}

/** Kart: bir ayar grubu. */
export function SetCard({ title, hint, children }: { title: string; hint?: string; children: ComponentChildren }) {
  return (
    <section class="scard">
      <header class="scard-head">
        <h2 class="keep">{title}</h2>
        {hint ? <p>{hint}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** Bölmeli seçici (radyo düğmesi gibi tek seçim). */
export function Segmented<T extends string | number>({ value, options, onChange, small = false, hint }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; small?: boolean; hint?: (v: T) => string }) {
  return (
    <div class={`seg ${small ? "sm" : ""}`} role="radiogroup">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} class={value === v ? "on" : ""} title={hint?.(v)} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Basit aç/kapa anahtarı (Spotify'daki yeşil anahtar gibi, rengi temadan). */
export function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" class={`switch ${value ? "on" : ""}`} role="switch" aria-checked={value} aria-label={label} title={value ? "Açık" : "Kapalı"} onClick={() => onChange(!value)}>
      <span class="knob" />
    </button>
  );
}

export const PERF_OPTS = [
  ["eco", "Tasarruf"],
  ["normal", "Dengeli"],
  ["full", "Akıcı"],
] as const;

export const SCALE_OPTS = [
  [0.9, "%90"],
  [1, "%100"],
  [1.1, "%110"],
  [1.2, "%120"],
] as const;

export const FX_OPTS = [
  ["off", "Kapalı"],
  ["plak", "Plak"],
  ["kaset", "Kaset"],
  ["radyo", "Radyo"],
  ["salon", "Salon"],
  ["bas", "Bas+"],
  ["lofi", "Lo-fi"],
  ["gramofon", "Gramo"],
  ["konser", "Konser"],
  ["telefon", "Telefon"],
  ["sualti", "Su altı"],
  ["oyun", "8-bit"],
  ["eko", "Eko"],
  ["uzay", "Uzay"],
  ["robot", "Robot"],
  ["megafon", "Megafon"],
  ["ruya", "Rüya"],
] as const;

export function perfHint(p: string) {
  return p === "eco"
    ? "Tasarruf: göstergeler saniyede 15 kare ve düşük çözünürlükte, dalga arka planı, kayan yazılar, geçiş animasyonları ve cam bulanıklığı kapalı, çalma çubuğu saniyede bir ilerler. Sözlerin parlaması açık kalır. En az işlemci ve pil."
    : p === "full"
      ? "Akıcı: göstergeler ekranın yenileme hızında (60 Hz ve üstü) ve tam keskinlikte, pencere arkadayken de saniyede 30 kare, çalma çubuğu saniyede 10 kez ilerler. En çok işlemci ve ekran kartı harcar."
      : "Dengeli: göstergeler saniyede 30 kare, tüm animasyonlar açık. Pencere arkadayken göstergeler yavaşlar. Çoğu bilgisayar için önerilen.";
}

/** Tema adını cümle düzenine çevirir: "GECE MAVİSİ" -> "Gece mavisi". */
export function themeLabel(name: string) {
  const plain = name.replace(/\s*\(HAREKETLİ\)/, "");
  const l = plain.toLocaleLowerCase("tr-TR").replace("hı-fı", "Hi-Fi");
  return l.charAt(0).toLocaleUpperCase("tr-TR") + l.slice(1);
}

/** Klavye kısayolları (Ayarlar > Hakkında ve Ctrl + / penceresi). */
export function KeysList() {
  return (
    <div class="keys-list">
      {KEYS.map(([k, v]) => (
        <div key={k} class="key-row">
          <span>{v}</span>
          <span class="kbd-group">
            {k.replace("+ +", "+ ＋").split(" + ").map((p, i) => (
              <>
                {i ? <span class="plus">+</span> : null}
                <kbd>{p}</kbd>
              </>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}
