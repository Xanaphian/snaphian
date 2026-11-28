// Çark cihaz kaplaması seçici: kaplama türü + renk (hızlı ayarlar ve Ayarlar > Görünüm).
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { WHEEL_COLORS, WHEEL_FINISHES, swatchBg } from "../lib/wheelSkin";

export function WheelSkinPicker() {
  const st = useStore(settings, (s) => ({ finish: s.wheelFinish ?? "alu", color: s.wheelColor ?? "gumus" }));
  return (
    <div class="wsk">
      <div class="wsk-fin">
        {WHEEL_FINISHES.map((f) => (
          <button key={f.id} class={`wsk-f ${st.finish === f.id ? "on" : ""}`} onClick={() => setSetting("wheelFinish", f.id)}>
            {f.name}
          </button>
        ))}
      </div>
      {st.finish !== "plain" && (
        <div class="wsk-cols">
          {WHEEL_COLORS.map((c) => (
            <button
              key={c.id}
              class={`wsk-c ${st.color === c.id ? "on" : ""}`}
              style={{ background: swatchBg(st.finish, c.hex) }}
              title={c.name}
              aria-label={c.name}
              onClick={() => setSetting("wheelColor", c.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
