import { useStore } from "../lib/store";
import { settings } from "../lib/settings";
import { SPEED_OPTS, isFast } from "../lib/tempo";
import { pressSlowed, setTempo, tempoHint } from "../lib/tempoApply";
import { soloist } from "../lib/soloist";
import { deckB } from "../lib/deckB";
import { esle } from "../lib/esle";
import { Segmented } from "./SettingBits";

/** Efektlerden bağımsız iki tuş: Slowed + Reverb ve Speed Up (açılınca seçenekleri görünür). */
export function TempoKeys({ hint = true }: { hint?: boolean }) {
  const tempo = useStore(settings, (s) => s.tempo);
  // Açıklama motora, remikse ve eşliğe göre değişir
  useStore(settings, (s) => s.engine);
  useStore(soloist, (s) => s.connected);
  useStore(deckB, (s) => s.on);
  useStore(esle, (s) => ({ f: !!s.following, n: s.followers > 0 }));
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
      {hint ? <div class="qs-hint">{tempoHint()}</div> : null}
    </div>
  );
}
