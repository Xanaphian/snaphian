// Standart görünümde arayüzün üstünde gezen 3D evcil hayvanlar (bkz. lib/pets.ts).
// Seçili hayvan yoksa hiçbir şey çizilmez ve three.js hiç yüklenmez.
import { useEffect, useRef } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings } from "../lib/settings";
import { useNow } from "../lib/player";
import type { PetKind, PetStage } from "../lib/pets";

export function StdPets() {
  const kinds = useStore(settings, (s) => (s.stdPets || []).join(","));
  const size = useStore(settings, (s) => (s.stdPetSize || 100) / 100);
  const pixel = useStore(settings, (s) => (s.stdPetStyle ?? "pixel") === "pixel");
  const now = useNow();
  const live = useRef({ playing: false, track: "" });
  live.current.playing = now.playing;
  live.current.track = now.item?.uri ?? "";
  const canvas = useRef<HTMLCanvasElement>(null);
  const fx = useRef<HTMLDivElement>(null);
  const stage = useRef<PetStage | null>(null);
  const on = kinds.length > 0;

  useEffect(() => {
    if (!on || !canvas.current || !fx.current) return;
    let dead = false;
    const list = kinds.split(",") as PetKind[];
    import("../lib/pets")
      .then(({ createPetStage }) =>
        createPetStage(canvas.current!, fx.current!, {
          kinds: list,
          size,
          playing: () => live.current.playing,
          trackKey: () => live.current.track,
          eco: () => settings.get().perf === "eco",
          pixel,
        }),
      )
      .then((s) => {
        if (dead) s.destroy();
        else stage.current = s;
      })
      .catch((e) => console.warn("pets", e));
    return () => {
      dead = true;
      stage.current?.destroy();
      stage.current = null;
    };
    // Hayvan listesi ve boyut değişince sahne yerinde güncellenir (aşağıda); aç/kapa ve çizim tarzı yeniden kurar.
  }, [on, pixel]);

  useEffect(() => {
    stage.current?.update({ kinds: kinds ? (kinds.split(",") as PetKind[]) : [], size });
  }, [kinds, size]);

  if (!on) return null;
  return (
    <>
      <canvas ref={canvas} class="std-pets" aria-hidden="true" />
      <div ref={fx} class="std-pets-fx" aria-hidden="true" />
    </>
  );
}
