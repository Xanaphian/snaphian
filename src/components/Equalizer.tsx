// Ekolayzer paneli: 6 bant, hazır ayarlar ve eğri. Ayarlar > Ses'te ve efekt menüsünden açılan
// pencerede aynı panel kullanılır.
import { EQ_BANDS, EQ_LABELS, EQ_MAX, EQ_PRESETS, clampBands, eqCurve, presetOf, setEqBands } from "../lib/eq";
import { setSetting, settings } from "../lib/settings";
import { useStore } from "../lib/store";
import { Switch } from "./SettingBits";

const W = 600;
const H = 120;
const FREQS = Array.from({ length: 121 }, (_, i) => 30 * (18000 / 30) ** (i / 120));
const db = (v: number) => `${v > 0 ? "+" : ""}${v}`;

export function Equalizer() {
  const on = useStore(settings, (s) => s.eqOn);
  const bands = clampBands(useStore(settings, (s) => s.eqBands));
  const cur = presetOf(bands);
  const pts = eqCurve(bands, FREQS).map((v, i) => `${((i / 120) * W).toFixed(1)},${(H / 2 - (Math.max(-15, Math.min(15, v)) / 15) * (H / 2 - 4)).toFixed(1)}`);
  return (
    <div class={`eqz ${on ? "" : "off"}`}>
      <div class="eqz-top">
        <select class="input sm" value={cur} aria-label="Hazır ayar" onChange={(e) => setEqBands(EQ_PRESETS.find((p) => p[0] === (e.target as HTMLSelectElement).value)?.[2] ?? bands)}>
          {cur ? null : <option value="">Kendi ayarın</option>}
          {EQ_PRESETS.map(([id, l]) => (
            <option key={id} value={id}>
              {l}
            </option>
          ))}
        </select>
        <button class="btn sm" disabled={cur === "duz"} onClick={() => setSetting("eqBands", EQ_BANDS.map(() => 0))}>
          Sıfırla
        </button>
        <span class="grow" />
        <Switch label="Ekolayzer" value={on} onChange={(v) => setSetting("eqOn", v)} />
      </div>
      <svg class="eqz-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} />
        <polygon points={`0,${H / 2} ${pts.join(" ")} ${W},${H / 2}`} />
        <polyline points={pts.join(" ")} />
      </svg>
      <div class="eqz-bands">
        {bands.map((v, i) => (
          <label key={i} class="eqz-band" title="Çift tıkla: sıfırla">
            <output>{db(v)}</output>
            <input
              type="range"
              min={-EQ_MAX}
              max={EQ_MAX}
              step={1}
              value={v}
              aria-label={`${EQ_LABELS[i]} (dB)`}
              onInput={(e) => setEqBands(bands.map((x, k) => (k === i ? Number((e.target as HTMLInputElement).value) : x)))}
              onDblClick={() => setEqBands(bands.map((x, k) => (k === i ? 0 : x)))}
            />
            <span>{EQ_LABELS[i]}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
