// Hi-Fi Raf renk paleti seçici + "Kendi rengin" düzenleyicisi (Ayarlar > Görünüm ve hızlı ayarlar).
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { CUSTOM_ID, DEFAULT_CUSTOM, RACK_PALETTES, paletteVars, varsStyle, type RackSeeds } from "../lib/rackPalette";

function Swatch({ vars, num, small }: { vars: Record<string, string>; num: string; small?: boolean }) {
  return (
    <span class="rpal-face" style={varsStyle(vars)}>
      <span class="rpal-screw l" />
      <span class="rpal-vfd">
        <b>{num}</b>
        {!small && (
          <span class="rpal-seg">
            {Array.from({ length: 9 }, (_, i) => (
              <i class={i < 6 ? "on" : ""} />
            ))}
          </span>
        )}
      </span>
      <span class="rpal-keys">
        {!small && <i />}
        <i />
        <i class="acc" />
      </span>
      {!small && <span class="rpal-knob" />}
      <span class="rpal-screw r" />
    </span>
  );
}

export function RackPalettePicker({ value, small }: { value: string; small?: boolean }) {
  const custom = useStore(settings, (s) => s.rackCustom);
  const pickCustom = () => {
    if (!custom) {
      // bulunduğun paletten başla
      const cur = RACK_PALETTES.find((p) => p.id === value);
      setSetting("rackCustom", { ...(cur?.seeds ?? DEFAULT_CUSTOM) });
    }
    setSetting("rackPalette", CUSTOM_ID);
  };
  return (
    <>
      <div class={`rpal-grid ${small ? "small" : ""}`}>
        {RACK_PALETTES.map((p, i) => {
          const vars = paletteVars(p.id);
          return (
            <button key={p.id} class={`rpal ${value === p.id ? "on" : ""}`} style={varsStyle(vars)} title={p.hint} onClick={() => setSetting("rackPalette", p.id)}>
              <Swatch vars={vars} num={String(i + 1).padStart(2, "0")} small={small} />
              <span class="rpal-name">{p.name}</span>
              {!small && <span class="rpal-hint">{p.hint}</span>}
            </button>
          );
        })}
        <button class={`rpal custom ${value === CUSTOM_ID ? "on" : ""}`} style={varsStyle(paletteVars(CUSTOM_ID, custom))} title="Kendi renklerini seç" onClick={pickCustom}>
          <Swatch vars={paletteVars(CUSTOM_ID, custom)} num="✎" small={small} />
          <span class="rpal-name">Kendi rengin</span>
          {!small && <span class="rpal-hint">Paneli, ekranı ve tuşları sen boya</span>}
        </button>
      </div>
      {!small && value === CUSTOM_ID && <CustomEditor seeds={{ ...DEFAULT_CUSTOM, ...(custom ?? {}) }} />}
    </>
  );
}

const FIELDS: { k: keyof RackSeeds; label: string; hint: string }[] = [
  { k: "face", label: "Panel", hint: "Ön yüzün metal rengi" },
  { k: "vfd", label: "Ekran", hint: "VFD yazıları ve göstergeler" },
  { k: "acc", label: "Vurgu", hint: "ÇAL tuşu, seçili sekme, ses halkası" },
  { k: "key", label: "Tuşlar", hint: "Diğer düğmeler" },
];

function hsl(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** uyumlu rastgele bir raf: panel koyu ya da açık, ekran ve vurgu birbirini tamamlar */
function randomSeeds(): RackSeeds {
  const h = Math.random() * 360;
  const lightFace = Math.random() < 0.3;
  const vh = (h + 150 + Math.random() * 60) % 360;
  const ah = (vh + 120 + Math.random() * 90) % 360;
  return {
    face: lightFace ? hsl(h, 12 + Math.random() * 18, 72 + Math.random() * 10) : hsl(h, 10 + Math.random() * 25, 14 + Math.random() * 12),
    vfd: hsl(vh, 85 + Math.random() * 15, 62 + Math.random() * 12),
    acc: hsl(ah, 80 + Math.random() * 20, 55 + Math.random() * 8),
    key: Math.random() < 0.5 ? hsl(h, 8, lightFace ? 22 : 80) : hsl(h, 20, 86),
  };
}

function CustomEditor({ seeds }: { seeds: RackSeeds }) {
  const set = (k: keyof RackSeeds, v: string) => setSetting("rackCustom", { ...seeds, [k]: v });
  return (
    <div class="rpal-editor">
      <div class="rpe-fields">
        {FIELDS.map((f) => (
          <label key={f.k} class="rpe-field">
            <span class="rpe-chip" style={{ background: seeds[f.k] }}>
              <input type="color" value={seeds[f.k]} onInput={(e) => set(f.k, (e.target as HTMLInputElement).value)} aria-label={f.label} />
            </span>
            <span class="rpe-tx">
              <b>{f.label}</b>
              <small>{f.hint}</small>
              <code>{seeds[f.k].toUpperCase()}</code>
            </span>
          </label>
        ))}
      </div>
      <div class="rpe-actions">
        <span class="rpe-from">Bir paletten başla:</span>
        {RACK_PALETTES.map((p) => (
          <button key={p.id} class="rpe-dot" title={p.name} style={{ background: `linear-gradient(135deg, ${p.seeds.face} 0 50%, ${p.seeds.vfd} 50% 75%, ${p.seeds.acc} 75%)` }} onClick={() => setSetting("rackCustom", { ...p.seeds })} />
        ))}
        <button class="btn" onClick={() => setSetting("rackCustom", randomSeeds())}>
          Rastgele
        </button>
      </div>
    </div>
  );
}
