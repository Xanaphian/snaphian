import { useStore } from "../lib/store";
import { settings } from "../lib/settings";
import { SPEED_OPTS, isFast } from "../lib/tempo";
import { pressSlowed, setTempo } from "../lib/tempoApply";
import { Segmented } from "./SettingBits";

/** Efektlerden bağımsız iki tuş: Slowed + Reverb ve Speed Up (açılınca seçenekleri görünür). */
export function TempoKeys() {
  const tempo = useStore(settings, (s) => s.tempo);
  const fast = isFast(tempo);
  return (
    <div class="tempo-keys">
      <div class="seg tempo-main">
        <button type="button" aria-pressed={tempo === "slowrev"} class={tempo === "slowrev" ? "on" : ""} onClick={pressSlowed}>
          Slowed + Reverb
        </button>
        <button type="button" aria-pressed={fast} aria-expanded={fast} class={fast ? "on" : ""} onClick={() => setTempo(fast ? "off" : "fastrev")}>
          Speed Up
        </button>
      </div>
      {fast ? <Segmented value={tempo} options={SPEED_OPTS} onChange={setTempo} /> : null}
      <div class="qs-hint">Yalnız kasetlerde çalışır; seçtiğin sonraki kasetlerde de geçerli olur.</div>
    </div>
  );
}
