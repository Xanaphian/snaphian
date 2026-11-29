// Dalga ses efektleri (kasetler için arayüzde; Soloist sesi için aynı efektlerin
// Rust karşılığı src-tauri/src/fxdsp.rs'tedir, ikisi birlikte değiştirilmeli).
// Efektler gerçek cihazların ses zincirini taklit eder; karakter ton
// şekillendirmeden gelir, gürültü ve çıtırtı yalnız arkada, gerçekçi düzeydedir.
// Her efekt otomatik ses düzeyi eşitlemeyle çalışır: yükseklik değişmez.
// AudioWorklet içinde çalışır. Mesaj: { mode, amount } — amount 0..1.
// Modlar: off, plak, kaset, radyo, salon, bas, lofi

const TAU = Math.PI * 2;

class Biquad {
  constructor(type, freq, q, gainDb, sr) {
    this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0;
    this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0;
    if (type) this.set(type, freq, q, gainDb, sr);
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
      case "bandpass":
        b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
      case "peaking":
        b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A; break;
      case "lowshelf": {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cs + s); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s);
        a0 = (A + 1) + (A - 1) * cs + s; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s; break;
      }
      case "highshelf": {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cs + s); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - s);
        a0 = (A + 1) - (A - 1) * cs + s; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - s; break;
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

// Pembe gürültü (Paul Kellet): beyaz gürültüden daha doğal.
class Pink {
  constructor() { this.b = new Float32Array(7); }
  run(white) {
    const b = this.b;
    b[0] = 0.99886 * b[0] + white * 0.0555179;
    b[1] = 0.99332 * b[1] + white * 0.0750759;
    b[2] = 0.969 * b[2] + white * 0.153852;
    b[3] = 0.8665 * b[3] + white * 0.3104856;
    b[4] = 0.55 * b[4] + white * 0.5329522;
    b[5] = -0.7616 * b[5] - white * 0.016898;
    const y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362;
    b[6] = white * 0.115926;
    return y * 0.11;
  }
}

// Basit sıkıştırıcı (tepe izleyen)
class Comp {
  constructor(sr, attackMs, releaseMs, threshDb, ratio) {
    this.env = 0;
    this.att = Math.exp(-1 / (sr * attackMs / 1000));
    this.rel = Math.exp(-1 / (sr * releaseMs / 1000));
    this.thresh = Math.pow(10, threshDb / 20);
    this.ratio = ratio;
  }
  gain(level) {
    const k = level > this.env ? this.att : this.rel;
    this.env = level + (this.env - level) * k;
    return this.env <= this.thresh ? 1 : Math.pow(this.env / this.thresh, 1 / this.ratio - 1);
  }
}

const limit = (x) => (Math.abs(x) <= 0.95 ? x : Math.sign(x) * (0.95 + 0.05 * Math.tanh((Math.abs(x) - 0.95) / 0.05)));

class Channel {
  constructor(sr, seed) {
    this.f = Array.from({ length: 8 }, () => new Biquad());
    this.nf = [new Biquad(), new Biquad()];
    this.delay = new ModDelay(Math.ceil(sr * 0.05));
    const s = sr / 44100;
    const spread = seed * 23;
    this.combs = [1116, 1188, 1277, 1356].map((l) => new Comb(Math.floor((l + spread) * s), 0.8, 0.25));
    this.aps = [556, 441].map((l) => new Allpass(Math.floor((l + spread) * s)));
    this.pink = new Pink();
    // Çıtırtı: kısa tiz tık ve nadiren boğuk "pat"
    this.cEnv = 0; this.cSign = 1; this.pop = 0; this.popSign = 1;
    this.tick = new Biquad("bandpass", 3200, 0.9, 0, sr);
    this.thump = new Biquad("lowpass", 900, 0.7, 0, sr);
  }
  hiss(white) {
    return this.nf[1].run(this.nf[0].run(this.pink.run(white)));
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
    this.bassLp = [new Biquad(), new Biquad()];
    this.comp = new Comp(sampleRate, 5, 150, -24, 1);
    this.fade = 1;
    this.fadeTo = 1;
    // Gürültü kapısı: şarkı duraklayınca (giriş sessizken) hışırtı, çıtırtı ve parazit de susar.
    this.sigEnv = 0;
    this.sigRel = Math.exp(-1 / (sampleRate * 0.04));
    this.ngate = 0;
    this.kGate = 1 / (sampleRate * 0.08);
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
    const s = this.strength(), sr = sampleRate, mode = this.mode;
    for (const c of this.ch) {
      const f = c.f;
      for (const b of f) b.set("none", 0, 1, 0, sr);
      for (const b of c.nf) b.set("none", 0, 1, 0, sr);
      switch (mode) {
        case "plak":
          f[0].set("highpass", 22, 0.7, 0, sr);
          f[1].set("lowshelf", 140, 0.7, 1.5 + 2.5 * s, sr); // sıcak alt
          f[2].set("peaking", 2800, 0.8, -1 - 1.5 * s, sr); // yumuşak orta-tiz
          f[3].set("lowpass", 15500 - 5000 * s, 0.6, 0, sr);
          f[4].set("highshelf", 9000, 0.7, -1 - 2 * s, sr);
          c.nf[0].set("highpass", 700, 0.7, 0, sr);
          c.nf[1].set("lowpass", 7000, 0.7, 0, sr);
          break;
        case "kaset":
          f[0].set("highpass", 32, 0.7, 0, sr);
          f[1].set("peaking", 75, 1.1, 1.5 + 2 * s, sr); // kafa tümseği
          f[2].set("lowpass", 14000 - 5500 * s, 0.7, 0, sr);
          f[3].set("lowpass", 14000 - 5500 * s, 0.55, 0, sr); // dik tiz düşüşü
          f[4].set("peaking", 3500, 0.9, -1 * s, sr);
          c.nf[0].set("highpass", 2500, 0.7, 0, sr);
          c.nf[1].set("lowpass", 11000 - 3000 * s, 0.7, 0, sr);
          break;
        case "radyo":
          f[0].set("highpass", 170 + 130 * s, 0.75, 0, sr);
          f[1].set("highpass", 170 + 130 * s, 0.75, 0, sr);
          f[2].set("lowpass", 4800 - 1600 * s, 0.75, 0, sr);
          f[3].set("lowpass", 4800 - 1600 * s, 0.75, 0, sr);
          f[4].set("peaking", 1700, 1.0, 2 + 2.5 * s, sr); // küçük hoparlör
          f[5].set("peaking", 450, 1.2, 1.5, sr);
          c.nf[0].set("highpass", 300, 0.7, 0, sr);
          c.nf[1].set("lowpass", 4000, 0.7, 0, sr);
          break;
        case "salon":
          f[0].set("highpass", 120, 0.7, 0, sr);
          f[1].set("lowpass", 7000, 0.7, 0, sr);
          for (const cb of c.combs) { cb.fb = 0.76 + 0.14 * s; cb.damp = 0.3; }
          break;
        case "bas":
          f[0].set("lowshelf", 105, 0.7, 3 + 6 * s, sr);
          f[1].set("peaking", 260, 1.0, -1 - 2 * s, sr); // çamuru kes
          f[2].set("highpass", 24, 0.7, 0, sr);
          f[3].set("highshelf", 7000, 0.7, 1, sr); // netlik
          f[4].set("lowpass", 120, 0.7, 0, sr); // harmonikler için alt bant
          f[5].set("highpass", 90, 0.7, 0, sr);
          f[6].set("lowpass", 450, 0.7, 0, sr);
          break;
        case "lofi":
          f[0].set("highpass", 110, 0.7, 0, sr);
          f[1].set("lowpass", 5600 - 2400 * s, 0.7, 0, sr);
          f[2].set("lowpass", 5600 - 2400 * s, 0.6, 0, sr);
          f[3].set("peaking", 900, 0.8, 1.5 + 1 * s, sr);
          f[4].set("lowshelf", 180, 0.7, 1.5, sr);
          c.nf[0].set("highpass", 900, 0.7, 0, sr);
          c.nf[1].set("lowpass", 5000, 0.7, 0, sr);
          break;
        default:
          break;
      }
      c.tick.set("bandpass", mode === "lofi" ? 2200 : 3200, 0.9, 0, sr);
    }
    for (const b of this.bassLp) b.set("lowpass", 160, 0.7, 0, sr);
    this.comp = mode === "radyo" ? new Comp(sr, 3, 180, -26, 5) : mode === "lofi" ? new Comp(sr, 10, 220, -22, 2.5) : new Comp(sr, 5, 150, -24, 1);
  }

  // Çıtırtı: saniyede `rate` olay, en çok `level` yükseklikte; `pops` boğuk patlar.
  crackle(c, rate, level, pops) {
    const sr = sampleRate;
    const ch = this.ch[c];
    if (Math.random() < rate / sr) {
      const r = Math.random();
      ch.cEnv = level * (0.15 + 0.85 * r * r * r); // çoğu küçük, arada bir belirgin
      ch.cSign = Math.random() < 0.5 ? -1 : 1;
    }
    if (pops > 0 && Math.random() < pops / sr) {
      ch.pop = level * (0.6 + 0.6 * Math.random());
      ch.popSign = Math.random() < 0.5 ? -1 : 1;
    }
    const tick = ch.tick.run(ch.cEnv * ch.cSign);
    ch.cEnv *= 0.55;
    ch.cSign = -ch.cSign;
    const thump = ch.thump.run(ch.pop * ch.popSign);
    ch.pop *= 0.93;
    return tick * 3 + thump;
  }

  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!output || output.length === 0) return true;
    const n = output[0].length;
    if (!input || input.length === 0) {
      for (const o of output) o.fill(0);
      return true;
    }
    const sr = sampleRate;
    const inL = input[0], inR = input[1] || input[0];
    const outL = output[0], outR = output[1] || null;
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
      const s = this.strength();
      const l = inL[i], r = inR[i];
      const pin = l * l + r * r;
      let yl = l, yr = r;
      const lvl = Math.max(Math.abs(l), Math.abs(r));
      this.sigEnv = lvl > this.sigEnv ? lvl : this.sigEnv * this.sigRel;
      const gateTo = Math.min(1, Math.max(0, (this.sigEnv - 2e-4) / 8e-4));
      this.ngate += (gateTo - this.ngate) * this.kGate;
      const ng = this.ngate;
      switch (this.mode) {
        case "plak": {
          // Alt frekanslar mono (plak kesiminde böyledir).
          const bl = this.bassLp[0].run(l), br = this.bassLp[1].run(r);
          const bm = (bl + br) * 0.5;
          const ins = [l - bl + bm, r - br + bm];
          // Dönüş salınımı: ~%0,05–0,1 perde, fark edilmeyecek kadar ince.
          const wow = (0.00015 + 0.0002 * s) * sr * Math.sin(TAU * 0.55 * t);
          const out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const crack = this.crackle(c, 1.5 + 7 * s, 0.05 + 0.1 * s, 0.08 + 0.25 * s);
            const ch = this.ch[c];
            let y = ch.delay.run(ins[c], 0.003 * sr + wow);
            for (let k = 0; k < 5; k++) y = ch.f[k].run(y);
            out[c] = y + (ch.hiss(Math.random() * 2 - 1) * (0.004 + 0.006 * s) + crack) * ng;
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "kaset": {
          // Wow (0,5 Hz) + flutter (6,5 Hz), gerçek bir kasetçalar ölçüsünde.
          const wow = (0.00012 + 0.00022 * s) * sr * Math.sin(TAU * 0.5 * t) + (0.00002 + 0.00003 * s) * sr * Math.sin(TAU * 6.5 * t);
          const drive = 1.1 + 1.6 * s, bias = 0.12;
          const norm = 1 / (Math.tanh(drive + bias) - Math.tanh(bias));
          const ins = [l, r], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            let y = ch.delay.run(ins[c], 0.004 * sr + wow);
            y = ch.f[0].run(y);
            y = ch.f[1].run(y);
            // Bant doygunluğu: asimetrik, yumuşak (2. harmonik sıcaklık).
            y = (Math.tanh(y * drive + bias) - Math.tanh(bias)) * norm;
            y = ch.f[2].run(y);
            y = ch.f[3].run(y);
            y = ch.f[4].run(y);
            out[c] = y + ch.hiss(Math.random() * 2 - 1) * (0.006 + 0.01 * s) * ng;
          }
          const x = 0.04 * s; // hafif kanal geçişi
          yl = out[0] * (1 - x) + out[1] * x;
          yr = out[1] * (1 - x) + out[0] * x;
          break;
        }
        case "radyo": {
          const m = (l + r) * 0.5;
          // Parazit yavaşça dalgalanır (sinyal gücü değişir gibi).
          if (Math.random() < 2 / sr) this.fadeTo = 0.4 + 0.6 * Math.random();
          this.fade += (this.fadeTo - this.fade) * (1 / (sr * 0.4));
          const ch = this.ch[0];
          let y = m;
          for (let k = 0; k < 6; k++) y = ch.f[k].run(y);
          y *= this.comp.gain(Math.abs(y));
          const drive = 1.3 + 1.4 * s;
          y = Math.tanh(y * drive) / Math.tanh(drive);
          y += ch.hiss(Math.random() * 2 - 1) * (0.006 + 0.012 * s) * this.fade * ng;
          yl = y; yr = y;
          break;
        }
        case "salon": {
          const ins = [l, r], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const pre = ch.f[1].run(ch.f[0].run(ins[c])) * 0.2;
            let wet = 0;
            for (const cb of ch.combs) wet += cb.run(pre);
            for (const ap of ch.aps) wet = ap.run(wet);
            const mix = 0.25 + 0.4 * s;
            out[c] = ins[c] * (1 - mix * 0.5) + wet * mix;
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "bas": {
          const ins = [l, r], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const x = ins[c] * 0.7; // yükseltmeden önce pay bırak
            // Alt banttan hafif harmonikler: küçük hoparlörde de bas "duyulur".
            const sub = ch.f[4].run(x);
            const harm = ch.f[6].run(ch.f[5].run(Math.tanh(sub * 4) * 0.25 - sub + 0.5 * Math.abs(sub)));
            let y = ch.f[0].run(x);
            y = ch.f[1].run(y);
            y = ch.f[2].run(y);
            y = ch.f[3].run(y);
            out[c] = y + harm * (0.4 + 0.6 * s);
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "lofi": {
          // Daraltılmış stereo
          const mid = (l + r) * 0.5, side = (l - r) * 0.5 * (0.75 - 0.35 * s);
          const ins = [mid + side, mid - side];
          const wow = (0.0003 + 0.0004 * s) * sr * Math.sin(TAU * 0.4 * t);
          const drive = 1.3 + 1.2 * s;
          const out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const crack = this.crackle(c, 1 + 3 * s, 0.03 + 0.05 * s, 0);
            const ch = this.ch[c];
            let y = ch.delay.run(ins[c], 0.004 * sr + wow);
            y = ch.f[0].run(y);
            y = Math.tanh(y * drive) / Math.tanh(drive);
            for (let k = 1; k < 5; k++) y = ch.f[k].run(y);
            out[c] = y + (ch.hiss(Math.random() * 2 - 1) * (0.004 + 0.005 * s) + crack) * ng;
          }
          const g = this.comp.gain(Math.max(Math.abs(out[0]), Math.abs(out[1])));
          yl = out[0] * g; yr = out[1] * g;
          break;
        }
        default:
          break;
      }
      const pout = yl * yl + yr * yr;
      // Giriş ve çıkışın ortalama gücünü izle, aradaki farkı yavaşça kapat.
      this.eIn += (pin - this.eIn) * this.kEnv;
      this.eOut += (pout - this.eOut) * this.kEnv;
      if (this.mode !== "off" && this.eIn > 1e-7 && this.eOut > 1e-9) {
        const want = Math.min(4, Math.max(0.3, Math.sqrt(this.eIn / this.eOut)));
        this.makeup += (want - this.makeup) * this.kGain;
      } else if (this.mode === "off") this.makeup += (1 - this.makeup) * this.kGain;
      const g = this.gain * this.makeup;
      if (this.mode === "off") {
        outL[i] = yl * g;
        if (outR) outR[i] = yr * g;
      } else {
        outL[i] = limit(yl * g);
        if (outR) outR[i] = limit(yr * g);
      }
    }
    return true;
  }
}

registerProcessor("dalga-fx", DalgaFx);
