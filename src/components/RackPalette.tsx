// Hi-Fi Raf renk paleti seçici (Ayarlar > Görünüm ve hızlı ayarlar).
import { RACK_PALETTES } from "../lib/themes";
import { setSetting } from "../lib/settings";

export function RackPalettePicker({ value, small }: { value: string; small?: boolean }) {
  return (
    <div class={`rpal-grid ${small ? "small" : ""}`}>
      {RACK_PALETTES.map((p, i) => (
        <button key={p.id} class={`rpal ${value === p.id ? "on" : ""}`} data-rack-pal={p.id} title={p.hint} onClick={() => setSetting("rackPalette", p.id)}>
          <span class="rpal-face">
            <span class="rpal-vfd">{String(i + 1).padStart(2, "0")}</span>
            <span class="rpal-keys">
              <i />
              <i />
              <i class="acc" />
            </span>
          </span>
          <span class="rpal-name">{p.name}</span>
          {!small && <span class="rpal-hint">{p.hint}</span>}
        </button>
      ))}
    </div>
  );
}
