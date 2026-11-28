import { useEffect, useRef } from "preact/hooks";
import { Icon } from "./Icon";
import { useStore } from "../lib/store";
import { go, ui } from "../lib/ui";
import { settings, setSetting, type FxMode } from "../lib/settings";
import { RackPalettePicker } from "./RackPalette";
import { WheelSkinPicker } from "./WheelSkinPicker";
import { WHEEL_COLORS, swatchBg, type WheelFinish } from "../lib/wheelSkin";

const FIN_OPTS = [
  ["alu", "Metal"],
  ["gloss", "Cila"],
  ["mat", "Mat"],
] as const satisfies readonly (readonly [WheelFinish, string])[];
import { setFx } from "../lib/kaset";
import { isTauri } from "../lib/tauri";

const winAct = async (fn: "minimize" | "close") => {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow()[fn]();
};
import { soloist } from "../lib/soloist";
import { apo, cancelMusicOnly, installApo, musicOnlyBroken, refreshApo, reopenSelector, setApoCable, setApoEq, setupMusicOnly } from "../lib/apo";

/** Spotify şarkılarında efekt (Equalizer APO): kuruluysa aç/kapa, değilse tek tuşla kur. */
function ApoQuick({ wheel }: { wheel: boolean }) {
  const a = useStore(apo, (x) => ({ status: x.status, phase: x.phase, pct: x.pct, wizBusy: x.wizBusy, wiz: x.wiz, check: x.check, wizWaiting: x.wizWaiting }));
  const on = useStore(settings, (s) => s.apoEq);
  const cableOn = useStore(settings, (s) => s.apoCable);
  useEffect(() => {
    refreshApo();
  }, []);
  if (!a.status?.supported) return null;
  const label = <div class="qs-label">Spotify efekti</div>;
  const hint = "Ses efektleri Spotify şarkılarında da duyulsun (Equalizer APO ile, yalnız EQ)";
  const key = wheel ? "wset-key" : "btn sm";
  const musicOnly = a.wizWaiting ? (
    <>
      <button class={key} onClick={() => reopenSelector()} title={a.wiz ?? ""}>
        Listeyi aç
      </button>
      <button class={key} onClick={() => cancelMusicOnly()} title="Beklemeyi bırak">
        Vazgeç
      </button>
    </>
  ) : a.status.cable && cableOn && (a.wizBusy || musicOnlyBroken(a.check)) ? (
      <button class={wheel ? "wset-key" : "btn sm"} disabled={a.wizBusy} onClick={() => setupMusicOnly()} title={a.wiz ?? "Efekt şarkıya ulaşmıyor: bulup düzeltir"}>
        {a.wizBusy ? "Düzeltiliyor…" : "Düzelt ⚠"}
      </button>
    ) : a.status.cable && cableOn ? (
      <button class={wheel ? "wset-key on" : "btn sm"} onClick={() => setApoCable(false)} title="Efekt yalnız şarkıda; Discord, oyun ve diğer tüm sesler temiz. Kapatmak için tıkla.">
        Yalnız şarkı ✓
      </button>
    ) : (
      <button class={wheel ? "wset-key" : "btn sm"} disabled={a.wizBusy} onClick={() => (a.status?.cable ? setApoCable(true) : setupMusicOnly())} title="Efekt yalnız şarkıya gitsin, diğer tüm sesler temiz kalsın: sanal kabloyu kurar ve ayarlar">
        {a.wizBusy ? "Kuruluyor…" : "Yalnız şarkı"}
      </button>
    );
  const body = a.status.installed ? (
    <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
      <Segmented
        small={!wheel}
        value={on ? "on" : "off"}
        options={[["off", "Kapalı"], ["on", "Açık"]] as const}
        onChange={(v) => setApoEq(v === "on")}
      />
      {musicOnly}
    </div>
  ) : (
    <button class={wheel ? "wset-key" : "btn sm"} disabled={a.phase === "downloading"} onClick={() => installApo()} title="Equalizer APO indirilir, doğrulanır ve kurulumu açılır">
      {a.phase === "downloading" ? `İndiriliyor %${a.pct}` : a.phase === "waiting" ? "Kurulum açık" : a.phase === "error" ? "Tekrar dene" : "Kur"}
    </button>
  );
  return wheel ? (
    <div class="wset-sec" title={hint}>
      {label}
      {body}
    </div>
  ) : (
    <div class="qs-sec" title={hint}>
      {label}
      {body}
    </div>
  );
}
import { FX_OPTS, PERF_OPTS, SCALE_OPTS, Segmented, Switch, perfHint } from "./SettingBits";

/** Sağ üstteki dişliden açılan hızlı ayarlar paneli. */
export function QuickSettings() {
  const open = useStore(ui, (s) => s.quick);
  const st = useStore(settings, (s) => ({ theme: s.theme, motion: s.motion, crt: s.crtLines, scale: s.uiScale, fx: s.fxMode, perf: s.perf, discord: s.discordEnabled, notify: s.notifySong, wheel: s.wheelMode, rackPal: s.rackPalette }));
  const sk = useStore(settings, (s) => ({ finish: s.wheelFinish ?? "alu", color: s.wheelColor ?? "gumus" }));
  const phase = useStore(soloist, (s) => s.phase);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t) || t.closest(".tb-gear, .wh-gear")) return;
      ui.set({ quick: false });
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && ui.set({ quick: false });
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    ref.current?.querySelector<HTMLElement>(".qs-theme.on")?.focus();
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (!open) return null;
  const all = (tab?: string) => {
    ui.set({ quick: false });
    go({ page: "settings", tab });
  };
  if (st.wheel) {
    // Çark: cihazın üstünde ince, yatay şerit; yalnızca çarka dair ayarlar
    return (
      <div class="qset wset" ref={ref} role="dialog" aria-label="Çark ayarları">
        <div class="wset-sec">
          <div class="qs-label">Kaplama</div>
          <div class="wset-row">
            <Segmented value={sk.finish} options={FIN_OPTS} onChange={(v) => setSetting("wheelFinish", v)} />
            {sk.finish !== "plain" && (
              <div class="wset-cols">
                {WHEEL_COLORS.map((c) => (
                  <button key={c.id} class={`wsk-c ${sk.color === c.id ? "on" : ""}`} style={{ background: swatchBg(sk.finish, c.hex) }} title={c.name} aria-label={c.name} onClick={() => setSetting("wheelColor", c.id)} />
                ))}
                {/* özel renk: istediğin tonu seç (seçim kaydedilir) */}
                <label
                  class={`wsk-c wsk-custom ${sk.color.startsWith("#") ? "on" : ""}`}
                  style={sk.color.startsWith("#") ? { background: swatchBg(sk.finish, sk.color) } : undefined}
                  title="Özel renk: istediğin tonu seç"
                >
                  <input
                    type="color"
                    value={sk.color.startsWith("#") ? sk.color : "#5a8dee"}
                    onInput={(e) => setSetting("wheelColor", (e.target as HTMLInputElement).value)}
                    aria-label="Özel renk"
                  />
                  {sk.color.startsWith("#") ? null : <span>+</span>}
                </label>
              </div>
            )}
          </div>
        </div>
        <div class="wset-sec" title={perfHint(st.perf)}>
          <div class="qs-label">Performans</div>
          <Segmented value={st.perf} options={PERF_OPTS} onChange={(v) => setSetting("perf", v)} />
        </div>
        <div class="wset-sec">
          <div class="qs-label">Arayüz boyutu</div>
          <Segmented value={st.scale} options={SCALE_OPTS} onChange={(v) => setSetting("uiScale", v)} />
        </div>
        <ApoQuick wheel />
        <div class="wset-sec wset-end">
          <button
            class="wset-key"
            onClick={() => {
              ui.set({ quick: false });
              setSetting("wheelMode", false);
            }}
            title="Normal görünüme dön (Ctrl+J)"
          >
            <Icon name="panel" size={13} /> Normal
          </button>
          {/* pencere tuşları çarkta yok; küçültme ve kapatma buradan */}
          <button class="wset-key wset-ic" onClick={() => winAct("minimize")} title="Pencereyi küçült">
            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" stroke-width="1.4" /></svg>
          </button>
          <button class="wset-key wset-ic" onClick={() => winAct("close")} title="Uygulamayı kapat">
            <Icon name="power" size={12} />
          </button>
          <button class="icon-btn wset-x" title="Ayarları kapat (Esc)" onClick={() => ui.set({ quick: false })}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    );
  }
  const engine = { off: "Kapalı", starting: "Başlıyor", waiting_pair: "Eşleşme bekliyor", ready: "Hazır", error: "Hata" }[phase];
  return (
    <div class="qset" ref={ref} role="dialog" aria-label="Hızlı ayarlar">
      <div class="qs-head">
        <span class="qs-title">Hızlı ayarlar</span>
        <button class="icon-btn" title="Kapat (Esc)" onClick={() => ui.set({ quick: false })}>
          <Icon name="close" size={14} />
        </button>
      </div>

      <div class="qs-sec">
        <div class="qs-label">Raf rengi</div>
        <RackPalettePicker small value={st.rackPal} />
      </div>

      {st.wheel && (
        <div class="qs-sec">
          <div class="qs-label">Çark kaplaması</div>
          <WheelSkinPicker />
        </div>
      )}

      <div class="qs-sec">
        <div class="qs-label">Performans</div>
        <Segmented value={st.perf} options={PERF_OPTS} onChange={(v) => setSetting("perf", v)} />
        <div class="qs-hint">{perfHint(st.perf)}</div>
      </div>

      <div class="qs-sec">
        <div class="qs-label">Kaset ses efekti</div>
        <Segmented small value={st.fx} options={FX_OPTS} onChange={(v) => setFx(v as FxMode)} />
      </div>
      <ApoQuick wheel={false} />

      <div class="qs-sec">
        <div class="qs-label">Arayüz boyutu</div>
        <Segmented value={st.scale} options={SCALE_OPTS} onChange={(v) => setSetting("uiScale", v)} />
      </div>

      <div class="qs-sec qs-switches">
        <label class="qs-sw">
          <span>Çark görünümü (deneysel)</span>
          <Switch label="Çark görünümü" value={st.wheel} onChange={(v) => setSetting("wheelMode", v)} />
        </label>
        <label class="qs-sw">
          <span>Hareketli süslemeler</span>
          <Switch label="Hareketli süslemeler" value={st.motion} onChange={(v) => setSetting("motion", v)} />
        </label>
        <label class="qs-sw">
          <span>Tarama çizgileri</span>
          <Switch label="Tarama çizgileri" value={st.crt} onChange={(v) => setSetting("crtLines", v)} />
        </label>
        <label class="qs-sw">
          <span>Discord'da göster</span>
          <Switch label="Discord'da göster" value={st.discord} onChange={(v) => setSetting("discordEnabled", v)} />
        </label>
        <label class="qs-sw">
          <span>Şarkı bildirimi</span>
          <Switch label="Şarkı bildirimi" value={st.notify} onChange={(v) => setSetting("notifySong", v)} />
        </label>
      </div>

      <div class="qs-foot">
        <button class="qs-link" onClick={() => all("motor")}>
          <span class={`led ${phase}`} />
          Ses motoru: {engine}
        </button>
        <button class="btn primary sm" onClick={() => all()}>
          Tüm ayarlar
        </button>
      </div>
    </div>
  );
}
