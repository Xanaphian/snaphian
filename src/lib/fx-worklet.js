// Dalga ses efektleri (yalnız kasetler, yani bilgisayardaki dosyalar için).
// Her efekt otomatik ses düzeyi eşitlemeyle çalışır: efekt açılınca ses
// birden yükselmez ya da kısılmaz, yalnız rengi değişir.
// AudioWorklet içinde çalışır. Mesaj: { mode, amount } — amount 0..1.
// Modlar: off, plak, kaset, radyo, salon, bas, lofi

const TAU = Math.PI * 2;

class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0;
    this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0;
  }
  // RBJ Audio EQ Cookbook
  set(type, freq, q, gainDb, sr) {
    const w = TAU * Math.min(freq, sr * 0.45) / sr;
    const cs = Math.cos(w), sn = Math.sin(w);
    const alpha = sn / (2 * q);
    const A = Math.pow(10, (gainDb || 0) / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case "lowpass":
        b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
      case "highpass":
        b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
      case "peaking":
        b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A; break;
      case "lowshelf": {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cs + s); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s);
        a0 = (A + 1) + (A - 1) * cs + s; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s; break;
      }
      default:
        b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1;
    // Denormal ve patlamaya karşı koruma
    this.y1 = Math.abs(y) < 1e-20 ? 0 : (y > 8 ? 8 : y < -8 ? -8 : y);
    return this.y1;
  }
}

class ModDelay {
  constructor(size) { this.buf = new Float32Array(size); this.w = 0; }
  run(x, delaySamples) {
    const n = this.buf.length;
    this.buf[this.w] = x;
    let r = this.w - delaySamples;
    while (r < 0) r += n;
    const i = Math.floor(r), f = r - i;
    const a = this.buf[i % n], b = this.buf[(i + 1) % n];
    this.w = (this.w + 1) % n;
    return a + (b - a) * f;
  }
}

class Comb {
  constructor(len, fb, damp) { this.buf = new Float32Array(len); this.i = 0; this.fb = fb; this.damp = damp; this.lp = 0; }
  run(x) {
    const y = this.buf[this.i];
    this.lp = y * (1 - this.damp) + this.lp * this.damp;
    this.buf[this.i] = x + this.lp * this.fb;
    this.i = (this.i + 1) % this.buf.length;
    return y;
  }
}

class Allpass {
  constructor(len) { this.buf = new Float32Array(len); this.i = 0; }
  run(x) {
    const b = this.buf[this.i];
    const y = -x + b;
    this.buf[this.i] = x + b * 0.5;
    this.i = (this.i + 1) % this.buf.length;
    return y;
  }
}

const softClip = (x) => (x > 1.5 ? 1 : x < -1.5 ? -1 : x - (x * x * x) / 6.75);
const limit = (x) => (Math.abs(x) <= 0.95 ? x : Math.sign(x) * (0.95 + 0.05 * Math.tanh((Math.abs(x) - 0.95) / 0.05)));

class Channel {
  constructor(sr, seed) {
    this.sr = sr;
    this.f = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
    this.delay = new ModDelay(Math.ceil(sr * 0.05));
    const s = sr / 44100;
    const spread = seed * 23;
    this.combs = [1116, 1188, 1277, 1356].map((l) => new Comb(Math.floor((l + spread) * s), 0.8, 0.25));
    this.aps = [556, 441].map((l) => new Allpass(Math.floor((l + spread) * s)));
    this.crackle = 0;
    this.hold = 0;
    this.held = 0;
  }
}

class DalgaFx extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mode = "off";
    this.next = "off";
    this.amount = 0.5;
    this.gain = 1;       // efektler arası geçiş için çıkış kazancı
    this.target = 1;
    this.t = 0;
    // Ses düzeyi eşitleme: efektli ses, efektsiz sesle aynı yükseklikte duyulsun.
    this.eIn = 0;
    this.eOut = 0;
    this.makeup = 1;
    this.kEnv = 1 / (sampleRate * 0.35);
    this.kGain = 1 / (sampleRate * 0.12);
    this.ch = [new Channel(sampleRate, 0), new Channel(sampleRate, 1)];
    this.port.onmessage = (e) => {
      const { mode, amount } = e.data || {};
      if (typeof amount === "number") this.amount = Math.max(0, Math.min(1, amount));
      if (typeof mode === "string" && mode !== this.mode) {
        this.next = mode;
        this.target = 0; // önce sesi kıs, sonra modu değiştir (pat sesi olmasın)
      } else {
        this.configure();
      }
    };
    this.configure();
  }

  // Etki: AZ bile duyulsun diye 0..1 miktar 0,35..1 aralığına çekilir.
  strength() {
    return 0.35 + 0.65 * this.amount;
  }

  configure() {
    const a = this.strength(), sr = sampleRate;
    for (const c of this.ch) {
      const [f0, f1, f2, f3] = c.f;
      switch (this.mode) {
        case "plak":
          f0.set("highpass", 35, 0.7, 0, sr);
          f1.set("lowpass", 9500 - 5500 * a, 0.7, 0, sr);
          f2.set("peaking", 180, 0.9, 3 + 3 * a, sr);
          f3.set("none", 0, 1, 0, sr);
          break;
        case "kaset":
          f0.set("highpass", 45, 0.7, 0, sr);
          f1.set("lowpass", 8500 - 4500 * a, 0.6, 0, sr);
          f2.set("peaking", 120, 0.8, 3 + 3 * a, sr);
          f3.set("highpass", 5000, 0.7, 0, sr); // hışırtı süzgeci
          break;
        case "radyo":
          f0.set("highpass", 400 + 300 * a, 0.8, 0, sr);
          f1.set("lowpass", 3400 - 1000 * a, 0.9, 0, sr);
          f2.set("peaking", 1600, 1.2, 4 + 3 * a, sr);
          f3.set("highpass", 2000, 0.7, 0, sr);
          break;
        case "salon":
          f0.set("highpass", 120, 0.7, 0, sr);
          f1.set("lowpass", 7000, 0.7, 0, sr);
          f2.set("none", 0, 1, 0, sr);
          f3.set("none", 0, 1, 0, sr);
          for (const cb of c.combs) { cb.fb = 0.76 + 0.14 * a; cb.damp = 0.3; }
          break;
        case "bas":
          f0.set("lowshelf", 100, 0.8, 6 + 9 * a, sr);
          f1.set("peaking", 55, 1.0, 3 + 5 * a, sr);
          f2.set("peaking", 350, 1.0, -1 - 2 * a, sr);
          f3.set("none", 0, 1, 0, sr);
          break;
        case "lofi":
          f0.set("highpass", 90, 0.7, 0, sr);
          f1.set("lowpass", 4400 - 2000 * a, 0.7, 0, sr);
          f2.set("peaking", 900, 0.8, 2, sr);
          f3.set("highpass", 4000, 0.7, 0, sr);
          break;
        default:
          for (const f of c.f) f.set("none", 0, 1, 0, sr);
      }
    }
  }

  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!output || output.length === 0) return true;
    const n = output[0].length;
    if (!input || input.length === 0) {
      for (const o of output) o.fill(0);
      return true;
    }
    const a = this.strength(), sr = sampleRate;
    const nc = output.length;
    for (let i = 0; i < n; i++) {
      // Geçiş kazancı (~20 ms)
      this.gain += (this.target - this.gain) * 0.0025;
      if (this.target === 0 && this.gain < 0.002) {
        this.mode = this.next;
        this.configure();
        this.target = 1;
      }
      this.t += 1 / sr;
      const t = this.t;
      let pin = 0, pout = 0;
      for (let c = 0; c < nc; c++) {
        const x = (input[c] || input[0])[i];
        pin += x * x;
        const ch = this.ch[c] || this.ch[0];
        let y = x;
        switch (this.mode) {
          case "plak": {
            const wow = (0.8 + 0.9 * a) * 0.001 * sr * (0.5 + 0.5 * Math.sin(TAU * 0.55 * t));
            y = ch.delay.run(y, 0.004 * sr + wow);
            y = ch.f[2].run(ch.f[1].run(ch.f[0].run(y)));
            // Çıtırtı: seyrek, hızla sönen tıkırtılar
            if (Math.random() < 0.00012 + 0.0005 * a) ch.crackle = (Math.random() - 0.5) * (0.2 + 0.4 * a);
            ch.crackle *= 0.86;
            y += ch.crackle + (Math.random() - 0.5) * 0.006 * a;
            break;
          }
          case "kaset": {
            const wow = 0.0018 * sr * (0.6 + a) * (0.5 + 0.5 * Math.sin(TAU * 0.7 * t)) + 0.00012 * sr * a * Math.sin(TAU * 7.3 * t);
            y = ch.delay.run(y, 0.005 * sr + wow);
            const drive = 1.2 + 2.0 * a;
            y = Math.tanh(y * drive) / Math.tanh(drive);
            y = ch.f[2].run(ch.f[1].run(ch.f[0].run(y)));
            y += ch.f[3].run((Math.random() - 0.5) * 0.04 * a);
            break;
          }
          case "radyo": {
            y = ch.f[2].run(ch.f[1].run(ch.f[0].run(y)));
            const drive = 1.5 + 2.5 * a;
            y = Math.tanh(y * drive) / Math.tanh(drive);
            y *= 1 - 0.08 * a * (0.5 + 0.5 * Math.sin(TAU * 0.3 * t));
            y += ch.f[3].run((Math.random() - 0.5) * 0.03 * a);
            break;
          }
          case "salon": {
            const pre = ch.f[1].run(ch.f[0].run(y)) * 0.2;
            let wet = 0;
            for (const cb of ch.combs) wet += cb.run(pre);
            for (const ap of ch.aps) wet = ap.run(wet);
            const mix = 0.25 + 0.4 * a;
            y = y * (1 - mix * 0.5) + wet * mix;
            break;
          }
          case "bas": {
            // Yükseltmeden önce pay bırak, yoksa güçlü baslarda ses bozulur.
            y = ch.f[2].run(ch.f[1].run(ch.f[0].run(y * (0.55 - 0.2 * a))));
            y = softClip(y);
            break;
          }
          case "lofi": {
            const wow = 0.0018 * sr * (0.5 + 0.5 * Math.sin(TAU * 0.45 * t));
            y = ch.delay.run(y, 0.006 * sr + wow);
            // Örnekleme hızını düşür (sample & hold)
            const hold = Math.max(1, Math.round(1 + 3 * a));
            if (ch.hold++ % hold === 0) ch.held = y;
            y = ch.held;
            const steps = 2 ** (12 - Math.round(4 * a));
            y = Math.round(y * steps) / steps;
            y = ch.f[2].run(ch.f[1].run(ch.f[0].run(y)));
            y += ch.f[3].run((Math.random() - 0.5) * 0.02 * a);
            break;
          }
          default:
            break;
        }
        pout += y * y;
        output[c][i] = y;
      }
      // Giriş ve çıkışın ortalama gücünü izle, aradaki farkı yavaşça kapat.
      this.eIn += (pin - this.eIn) * this.kEnv;
      this.eOut += (pout - this.eOut) * this.kEnv;
      if (this.mode !== "off" && this.eIn > 1e-7 && this.eOut > 1e-9) {
        const want = Math.min(3, Math.max(0.3, Math.sqrt(this.eIn / this.eOut)));
        this.makeup += (want - this.makeup) * this.kGain;
      } else if (this.mode === "off") this.makeup += (1 - this.makeup) * this.kGain;
      const g = this.gain * this.makeup;
      for (let c = 0; c < nc; c++) output[c][i] = this.mode === "off" ? output[c][i] * g : limit(output[c][i] * g);
    }
    return true;
  }
}

registerProcessor("dalga-fx", DalgaFx);
