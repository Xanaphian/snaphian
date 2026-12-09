/**
 * Standart görünümde arayüzün üstünde gezen 3D evcil hayvanlar.
 *
 * Modeller Quaternius'un CC0 (kamu malı) düşük poligonlu hayvanları (public/pets, bkz. NOTICE).
 * three.js yalnız bu özellik açıkken yüklenir; kapalıyken uygulamaya hiçbir yük binmez.
 *
 * Dünya koordinatları ekran pikselidir (y yukarı). Hayvanlar panellerin, alt çubuğun ve
 * ilerleme çubuğunun üst kenarlarında yürür, aralarında zıplar, müzikle hoplar, müzik
 * susunca uyur. Fareyle tutulup atılabilir, tıklanınca tepki verir, imleci izler.
 */
import type * as THREE_NS from "three";
import { energy } from "../components/Visualizer";

export type PetKind = "cat" | "fox" | "shiba" | "husky";

export const PET_KINDS: { id: PetKind; label: string }[] = [
  { id: "cat", label: "Kedi" },
  { id: "shiba", label: "Shiba" },
  { id: "husky", label: "Husky" },
  { id: "fox", label: "Tilki" },
];

type Clip = "idle" | "idle2" | "eat" | "walk" | "run" | "jump" | "play" | "lie";

/** Her modelin kendi klip adları (Quaternius adlandırması, "AnimalArmature|" öneki atılmış). */
const CLIPS: Record<PetKind, Record<Clip, string>> = {
  cat: { idle: "Idle", idle2: "Idle_Eating", eat: "Idle_Eating", walk: "Walk", run: "Run", jump: "Jump_Loop", play: "Headbutt", lie: "Death" },
  fox: { idle: "Idle", idle2: "Idle_2", eat: "Eating", walk: "Walk", run: "Gallop", jump: "Gallop_Jump", play: "Idle_HitReact_Left", lie: "Death" },
  shiba: { idle: "Idle", idle2: "Idle_2", eat: "Eating", walk: "Walk", run: "Gallop", jump: "Gallop_Jump", play: "Idle_HitReact_Left", lie: "Death" },
  husky: { idle: "Idle", idle2: "Idle_2", eat: "Eating", walk: "Walk", run: "Gallop", jump: "Gallop_Jump", play: "Idle_HitReact_Left", lie: "Death" },
};

/** Boy (piksel, %100 boyutta). Kedi köpeklerden biraz küçük. */
const HEIGHT: Record<PetKind, number> = { cat: 46, fox: 52, shiba: 54, husky: 58 };

/** Üstünde yürünebilecek kenarlar: seçici ve kenarın içeriden ne kadar kısaltılacağı. */
const SURFACES: { sel: string; inset: number }[] = [
  { sel: ".app.std .deck", inset: 8 },
  { sel: ".app.std .deck .seek", inset: 0 },
  { sel: ".app.std .sidebar", inset: 10 },
  { sel: ".app.std .main", inset: 12 },
  { sel: ".app.std .right", inset: 12 },
];

const GRAVITY = 2000; // px/s²

interface Plat {
  x1: number;
  x2: number;
  y: number; // ekran y'si (aşağı doğru artar)
}

type State = "idle" | "walk" | "run" | "eat" | "sleep" | "air" | "drag" | "play" | "follow";

interface Pet {
  kind: PetKind;
  holder: THREE_NS.Group; // konum + yön
  mixer: THREE_NS.AnimationMixer;
  actions: Partial<Record<Clip, THREE_NS.AnimationAction>>;
  cur: Clip | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: 1 | -1;
  plat: number; // platform dizini, -1 = havada
  state: State;
  t: number; // durumda geçen süre
  dur: number; // durumun planlanan süresi
  targetX: number;
  w: number; // ekrandaki yarı genişlik
  h: number; // ekrandaki boy
  zzz: number;
}

export interface PetOptions {
  kinds: PetKind[];
  size: number; // 0.6..1.6
  playing: () => boolean;
  trackKey: () => string;
  eco: () => boolean;
  /** Pixel art görünüm: düşük çözünürlükte çizilir, keskin büyütülür, ton basamaklı gölge + koyu dış çizgi. */
  pixel: boolean;
}

export interface PetStage {
  update(opts: Partial<PetOptions>): void;
  destroy(): void;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

export async function createPetStage(canvas: HTMLCanvasElement, fx: HTMLElement, initial: PetOptions): Promise<PetStage> {
  const THREE = await import("three");
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const { MeshoptDecoder } = await import("three/examples/jsm/libs/meshopt_decoder.module.js");
  const SkeletonUtils = await import("three/examples/jsm/utils/SkeletonUtils.js");

  let opts = { ...initial };
  let destroyed = false;

  const PX = 2; // pixel art'ta bir sanat pikseli kaç ekran pikseli
  const pixel = opts.pixel;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !pixel, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  canvas.classList.toggle("pixel", pixel);

  // Pixel art: sahne küçük bir hedefe çizilir, sonra tek geçişte dış çizgi ve renk basamaklama
  // uygulanıp tuvale (yine küçük) aktarılır; CSS "image-rendering: pixelated" keskin büyütür.
  const rt = pixel ? new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) : null;
  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMat = new THREE.ShaderMaterial({
    uniforms: { tex: { value: rt?.texture ?? null }, texel: { value: new THREE.Vector2(1, 1) } },
    transparent: true,
    depthTest: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
      uniform sampler2D tex; uniform vec2 texel; varying vec2 vUv;
      void main(){
        vec4 c = texture2D(tex, vUv);
        if (c.a < 0.5) {
          float n = texture2D(tex, vUv + vec2(texel.x, 0.0)).a + texture2D(tex, vUv - vec2(texel.x, 0.0)).a
                  + texture2D(tex, vUv + vec2(0.0, texel.y)).a + texture2D(tex, vUv - vec2(0.0, texel.y)).a;
          if (n < 0.5) discard;
          gl_FragColor = vec4(0.08, 0.06, 0.1, 1.0);
          return;
        }
        vec4 o = linearToOutputTexel(vec4(c.rgb, 1.0));
        float L = 12.0;
        gl_FragColor = vec4(floor(o.rgb * L + 0.5) / L, 1.0);
      }`,
  });
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
  const steps = new Uint8Array([70, 150, 255]);
  const gradient = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(0, 1, 1, 0, -2000, 2000);
  cam.position.z = 1000;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4250, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-0.4, 1, 0.9);
  scene.add(sun);

  let W = 0;
  let H = 0;
  const resize = () => {
    W = window.innerWidth;
    H = window.innerHeight;
    if (rt) {
      const lw = Math.ceil(W / PX);
      const lh = Math.ceil(H / PX);
      renderer.setPixelRatio(1);
      renderer.setSize(lw, lh, false);
      rt.setSize(lw, lh);
      postMat.uniforms.texel.value.set(1 / lw, 1 / lh);
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(W, H, false);
    }
    cam.left = 0;
    cam.right = W;
    cam.top = H;
    cam.bottom = 0;
    cam.updateProjectionMatrix();
    plats = collectPlats();
  };

  // ---- platformlar ----
  let plats: Plat[] = [];
  function collectPlats(): Plat[] {
    const out: Plat[] = [];
    for (const s of SURFACES) {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(s.sel))) {
        const r = el.getBoundingClientRect();
        if (r.width < 80 || r.height <= 0 || r.top < 30) continue;
        out.push({ x1: r.left + s.inset, x2: r.right - s.inset, y: Math.round(r.top) });
      }
    }
    // En altta pencerenin tabanı: her şey kapalı olsa da düşecek bir yer olsun.
    out.push({ x1: 0, x2: W, y: H });
    return out;
  }

  // ---- modeller ----
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const base = (import.meta as any).env?.BASE_URL ?? "/";
  const cache = new Map<PetKind, Promise<{ scene: THREE_NS.Object3D; clips: THREE_NS.AnimationClip[] }>>();
  const load = (k: PetKind) => {
    let p = cache.get(k);
    if (!p) {
      p = loader.loadAsync(`${base}pets/${k}.glb`).then((g) => {
        // "AnimalArmature|AnimalArmature|Walk" → "Walk"; aynı ad iki kez varsa ilki kalır.
        const seen = new Set<string>();
        const clips: THREE_NS.AnimationClip[] = [];
        for (const c of g.animations) {
          const n = c.name.split("|").pop()!;
          if (seen.has(n)) continue;
          seen.add(n);
          c.name = n;
          clips.push(c);
        }
        return { scene: g.scene, clips };
      });
      cache.set(k, p);
    }
    return p;
  };

  const pets: Pet[] = [];
  if ((import.meta as any).env?.DEV) (window as any).__pets = { pets, get plats() { return plats; } };

  const pending = new Set<PetKind>();
  let gen = 0; // boyut değişince eski yüklemeler sahneye eklenmesin
  async function addPet(kind: PetKind) {
    if (pending.has(kind)) return;
    pending.add(kind);
    const g = gen;
    const src = await load(kind).finally(() => pending.delete(kind));
    if (destroyed || g !== gen || !opts.kinds.includes(kind) || pets.some((p) => p.kind === kind)) return;
    const model = SkeletonUtils.clone(src.scene) as THREE_NS.Object3D;
    model.traverse((o: any) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        if (pixel && o.material) {
          const m = o.material;
          o.material = new THREE.MeshToonMaterial({ color: m.color, map: m.map ?? null, gradientMap: gradient });
        } else if (o.material) o.material.side = THREE.FrontSide;
      }
    });
    // Ölçek: bağ pozunda boyu hedef piksele getir, ayakları y=0'a, gövdeyi ortaya al.
    // Kemik ölçeği (Quaternius'ta armatür 100x) ancak kaplanmış köşelerden doğru ölçülür: "precise".
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const hpx = HEIGHT[kind] * opts.size * (pixel ? 1.25 : 1);
    const s = hpx / Math.max(size.y, 1e-6);
    const center = box.getCenter(new THREE.Vector3());
    const inner = new THREE.Group();
    model.position.set(-center.x, -box.min.y, -center.z);
    inner.add(model);
    inner.scale.setScalar(s);
    const tilt = new THREE.Group(); // hafif yukarıdan bakış
    tilt.rotation.x = 0.28;
    tilt.add(inner);
    const holder = new THREE.Group();
    holder.add(tilt);
    scene.add(holder);

    const mixer = new THREE.AnimationMixer(model);
    const actions: Pet["actions"] = {};
    const names = CLIPS[kind];
    for (const key of Object.keys(names) as Clip[]) {
      const clip = src.clips.find((c) => c.name === names[key]);
      if (clip) actions[key] = mixer.clipAction(clip);
    }
    for (const k of ["play", "lie"] as Clip[]) {
      const a = actions[k];
      if (a) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }

    // Yatay boyut: modelin uzun ekseni (yan profilden bakınca görünen boy).
    const len = Math.max(size.x, size.z) * s;
    const ups = plats.filter((p) => p.y < H);
    const start = pick(ups.length ? ups : plats.length ? plats : [{ x1: 0, x2: W, y: H }]);
    const pet: Pet = {
      kind,
      holder,
      mixer,
      actions,
      cur: null,
      x: rnd(start.x1 + 30, Math.max(start.x1 + 31, start.x2 - 30)),
      y: start.y - 260,
      vx: 0,
      vy: 0,
      dir: Math.random() < 0.5 ? 1 : -1,
      plat: -1,
      state: "air",
      t: 0,
      dur: 0,
      targetX: 0,
      w: len / 2,
      h: hpx,
      zzz: 0,
    };
    play(pet, "jump");
    pets.push(pet);
  }

  function removePet(p: Pet) {
    scene.remove(p.holder);
    p.mixer.stopAllAction();
    pets.splice(pets.indexOf(p), 1);
  }

  function play(p: Pet, c: Clip, speed = 1) {
    const a = p.actions[c] ?? p.actions.idle;
    if (!a) return;
    a.timeScale = speed;
    if (p.cur === c) return;
    const prev = p.cur ? p.actions[p.cur] : null;
    a.reset().setEffectiveWeight(1).fadeIn(0.18).play();
    if (prev && prev !== a) prev.fadeOut(0.18);
    p.cur = c;
  }

  function setState(p: Pet, s: State, dur = 0) {
    p.state = s;
    p.t = 0;
    p.dur = dur;
  }

  // ---- efektler (kalp, zzz, nota) ----
  function puff(p: Pet, text: string, cls: string) {
    const el = document.createElement("span");
    el.className = `pet-puff ${cls}`;
    el.textContent = text;
    el.style.left = `${p.x + p.dir * p.w * 0.4}px`;
    el.style.top = `${p.y - p.h - 4}px`;
    fx.appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }

  // ---- davranış ----
  function chooseNext(p: Pet) {
    const plat = plats[p.plat];
    const playing = opts.playing();
    const r = Math.random();
    if (!plat) return setState(p, "idle", 1);
    if (r < 0.38) {
      p.targetX = rnd(plat.x1 + p.w, plat.x2 - p.w);
      setState(p, playing && Math.random() < 0.35 ? "run" : "walk");
    } else if (r < 0.55) {
      jumpToOther(p) || setState(p, "idle", rnd(1.5, 3));
    } else if (r < 0.7) {
      setState(p, "eat", rnd(2.5, 4.5));
    } else {
      setState(p, "idle", rnd(2, 5));
    }
  }

  /** Erişilebilir başka bir kenara zıpla. */
  function jumpToOther(p: Pet): boolean {
    const here = plats[p.plat];
    if (!here) return false;
    const cands = plats
      .map((q, i) => ({ q, i }))
      .filter(({ q, i }) => i !== p.plat && q.y < H && q.x2 - q.x1 > p.w * 3)
      .map(({ q, i }) => {
        const tx = Math.min(Math.max(p.x, q.x1 + p.w), q.x2 - p.w);
        return { q, i, tx, d: Math.hypot(tx - p.x, q.y - here.y) };
      })
      .filter((c) => c.d < 520 && c.d > 20);
    if (!cands.length) return false;
    const c = pick(cands);
    const tx = c.tx + rnd(-40, 40) * (c.q.x2 - c.q.x1 > 200 ? 1 : 0);
    launch(p, Math.min(Math.max(tx, c.q.x1 + p.w), c.q.x2 - p.w), c.q.y);
    return true;
  }

  /** (tx, ty) noktasına balistik zıplama. */
  function launch(p: Pet, tx: number, ty: number) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const T = Math.min(1.1, Math.max(0.45, Math.hypot(dx, dy) / 520 + (dy < 0 ? 0.15 : 0)));
    p.vx = dx / T;
    p.vy = (dy - 0.5 * GRAVITY * T * T) / T;
    if (dx) p.dir = dx > 0 ? 1 : -1;
    p.plat = -1;
    setState(p, "air");
    play(p, "jump");
  }

  function hop(p: Pet, power = 380) {
    if (p.plat < 0 || p.state === "sleep" || p.state === "drag") return;
    p.vx = 0;
    p.vy = -power;
    p.plat = -1;
    setState(p, "air");
    play(p, "jump", 1.3);
  }

  function land(p: Pet, i: number) {
    p.plat = i;
    p.y = plats[i].y;
    p.vx = 0;
    p.vy = 0;
    setState(p, "idle", rnd(0.6, 1.6));
  }

  // ---- fare ----
  const mouse = { x: -1e4, y: -1e4, at: 0 };
  let drag: { p: Pet; ox: number; oy: number; sx: number; sy: number; moved: boolean; hist: { x: number; y: number; t: number }[] } | null = null;

  const hit = (x: number, y: number) => {
    for (let i = pets.length - 1; i >= 0; i--) {
      const p = pets[i];
      if (Math.abs(x - p.x) <= p.w + 4 && y <= p.y + 4 && y >= p.y - p.h - 4) return p;
    }
    return null;
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = hit(e.clientX, e.clientY);
    if (!p) return;
    e.preventDefault();
    e.stopPropagation();
    drag = { p, ox: e.clientX - p.x, oy: e.clientY - p.y, sx: e.clientX, sy: e.clientY, moved: false, hist: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
    document.documentElement.classList.add("pet-grab");
  };
  const onMove = (e: PointerEvent) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.at = performance.now();
    if (drag) {
      const d = drag;
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) {
        d.moved = true;
        d.p.plat = -1;
        setState(d.p, "drag");
        play(d.p, "jump", 0.7);
      }
      if (d.moved) {
        const nx = e.clientX - d.ox;
        if (Math.abs(nx - d.p.x) > 0.5) d.p.dir = nx > d.p.x ? 1 : -1;
        d.p.x = nx;
        d.p.y = e.clientY - d.oy;
        d.hist.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (d.hist.length > 6) d.hist.shift();
      }
      e.preventDefault();
      return;
    }
    document.documentElement.classList.toggle("pet-hover", !!hit(e.clientX, e.clientY));
  };
  const onUp = (e: PointerEvent) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    document.documentElement.classList.remove("pet-grab");
    e.preventDefault();
    e.stopPropagation();
    const p = d.p;
    if (!d.moved) {
      // tıklandı
      if (p.state === "sleep") {
        puff(p, "!", "wake");
        setState(p, "idle", 1.2);
        play(p, "idle");
      } else {
        puff(p, "♥", "heart");
        setState(p, "play", 1.1);
        play(p, "play", 1.2);
      }
      return;
    }
    // fırlat: son hareketlerden hız
    const a = d.hist[0];
    const b = d.hist[d.hist.length - 1];
    const dt = Math.max((b.t - a.t) / 1000, 0.016);
    p.vx = Math.max(-900, Math.min(900, (b.x - a.x) / dt));
    p.vy = Math.max(-900, Math.min(900, (b.y - a.y) / dt));
    setState(p, "air");
  };
  // Tıklama, tutma bıraktığında alttaki düğmeye geçmesin
  const onClick = (e: MouseEvent) => {
    if (swallowClick) {
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };
  let swallowClick = false;
  const onDownCapture = (e: PointerEvent) => {
    onDown(e);
    if (drag) swallowClick = true;
  };
  window.addEventListener("pointerdown", onDownCapture, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("resize", resize);

  // ---- müzik ----
  let lastTrack = opts.trackKey();
  let silentFor = 0;
  let bassPrev = 0;
  let beatCool = 0;

  // ---- döngü ----
  let raf = 0;
  let last = performance.now();
  let platTimer = 0;
  let acc = 0;
  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    if (document.hidden) {
      last = now;
      return;
    }
    let dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (opts.eco()) {
      acc += dt;
      if (acc < 1 / 30) return;
      dt = acc;
      acc = 0;
    }

    platTimer -= dt;
    if (platTimer <= 0) {
      platTimer = 0.5;
      const old = plats;
      plats = collectPlats();
      // Kenar kaydıysa (panel açıldı, pencere büyüdü) üstündekileri yeni yerine taşı ya da düşür
      for (const p of pets) {
        if (p.plat < 0) continue;
        const was = old[p.plat];
        const i = plats.findIndex((q) => was && Math.abs(q.y - was.y) < 3 && q.x1 <= p.x && q.x2 >= p.x);
        if (i >= 0) {
          p.plat = i;
          p.y = plats[i].y;
        } else {
          p.plat = -1;
          setState(p, "air");
          play(p, "jump");
        }
      }
    }

    const playing = opts.playing();
    silentFor = playing ? 0 : silentFor + dt;
    const tk = opts.trackKey();
    if (tk !== lastTrack) {
      lastTrack = tk;
      if (tk) for (const p of pets) if (p.state !== "sleep") hop(p, rnd(320, 460));
    }
    beatCool -= dt;
    const beat = playing && energy.bass > 0.55 && energy.bass - bassPrev > 0.12 && beatCool <= 0;
    bassPrev = energy.bass;
    if (beat) beatCool = 1.2;

    for (const p of pets) {
      p.t += dt;
      const plat = plats[p.plat];
      const music = playing ? 1 + Math.min(energy.level, 1) * 0.6 : 1;
      switch (p.state) {
        case "air": {
          const py = p.y;
          p.vy += GRAVITY * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < p.w) {
            p.x = p.w;
            p.vx = Math.abs(p.vx) * 0.5;
          } else if (p.x > W - p.w) {
            p.x = W - p.w;
            p.vx = -Math.abs(p.vx) * 0.5;
          }
          if (p.vy > 0) {
            const i = plats.findIndex((q) => py <= q.y + 1 && p.y >= q.y && p.x >= q.x1 && p.x <= q.x2);
            if (i >= 0) land(p, i);
            else if (p.y > H) land(p, plats.length - 1);
          }
          break;
        }
        case "drag":
          break;
        case "sleep": {
          play(p, "lie", 0.55);
          p.zzz -= dt;
          if (p.zzz <= 0) {
            p.zzz = 1.4;
            puff(p, "z", "zzz");
          }
          if (playing) {
            setState(p, "idle", 1);
            play(p, "idle");
          }
          break;
        }
        case "play":
          if (p.t > p.dur) setState(p, "idle", rnd(0.8, 2));
          break;
        case "walk":
        case "run":
        case "follow": {
          if (!plat) {
            setState(p, "air");
            break;
          }
          const fast = p.state === "run" || (p.state === "follow" && Math.abs(p.targetX - p.x) > 160);
          const speed = (fast ? 150 : 46) * opts.size * music;
          play(p, fast ? "run" : "walk", fast ? 1 : 0.9 * music);
          if (p.state === "follow") p.targetX = Math.min(Math.max(mouse.x, plat.x1 + p.w), plat.x2 - p.w);
          const dx = p.targetX - p.x;
          if (Math.abs(dx) < (p.state === "follow" ? 18 : 4)) {
            setState(p, "idle", rnd(1.2, 3));
            break;
          }
          p.dir = dx > 0 ? 1 : -1;
          p.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
          if (p.state === "follow" && p.t > 6) setState(p, "idle", 2);
          break;
        }
        case "eat":
          play(p, "eat");
          if (p.t > p.dur) setState(p, "idle", rnd(1, 2.5));
          break;
        case "idle":
        default: {
          play(p, p.t > 2.5 && p.kind !== "cat" ? "idle2" : "idle");
          if (!plat) {
            setState(p, "air");
            break;
          }
          if (beat && Math.random() < 0.5) {
            hop(p, rnd(260, 380));
            break;
          }
          if (silentFor > 30 && Math.random() < dt * 0.25) {
            setState(p, "sleep");
            p.zzz = 1.2;
            break;
          }
          // imleç aynı kenarın hemen üstünde bir süredir duruyorsa ona doğru git
          if (now - mouse.at < 1500 && mouse.y < plat.y && mouse.y > plat.y - 140 && mouse.x > plat.x1 && mouse.x < plat.x2 && Math.abs(mouse.x - p.x) > 60 && Math.random() < dt * 1.5) {
            setState(p, "follow");
            break;
          }
          if (p.t > p.dur) chooseNext(p);
        }
      }
      // kenardan taşmasın
      if (p.plat >= 0 && plat) p.x = Math.min(Math.max(p.x, plat.x1 + p.w * 0.3), plat.x2 - p.w * 0.3);

      p.holder.position.set(p.x, H - p.y, 0);
      // Yana bakarken hafifçe izleyiciye dönük (üç boyut hissi)
      const yaw = p.dir > 0 ? Math.PI / 2 - 0.5 : -Math.PI / 2 + 0.5;
      const cur = p.holder.rotation.y;
      p.holder.rotation.y = cur + (yaw - cur) * Math.min(1, dt * 10);
      p.mixer.update(dt);
    }
    if (rt) {
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(postScene, postCam);
    } else renderer.render(scene, cam);
  };

  resize();
  for (const k of opts.kinds) await addPet(k);
  if (!destroyed) raf = requestAnimationFrame(step);

  return {
    update(o) {
      const sizeChanged = o.size !== undefined && o.size !== opts.size;
      opts = { ...opts, ...o };
      if (sizeChanged) {
        gen++;
        pending.clear();
        for (const p of [...pets]) removePet(p);
        opts.kinds.forEach((k) => addPet(k));
        return;
      }
      if (o.kinds) {
        for (const p of [...pets]) if (!o.kinds.includes(p.kind)) removePet(p);
        for (const k of o.kinds) if (!pets.some((p) => p.kind === k)) addPet(k);
      }
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointerdown", onDownCapture, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("resize", resize);
      document.documentElement.classList.remove("pet-hover", "pet-grab");
      for (const p of [...pets]) removePet(p);
      rt?.dispose();
      gradient.dispose();
      renderer.dispose();
      fx.replaceChildren();
    },
  };
}
