// Dalga ses efektleri (kasetler için arayüzde; Soloist sesi için aynı efektlerin
// Rust karşılığı src-tauri/src/fxdsp.rs'tedir, ikisi birlikte değiştirilmeli).
// Efektler gerçek cihazların ses zincirini taklit eder; karakter ton
// şekillendirmeden gelir, gürültü ve çıtırtı yalnız arkada, gerçekçi düzeydedir.
// Her efekt otomatik ses düzeyi eşitlemeyle çalışır; eşitleme orta-tize bakar
// (kulak gibi), böylece BAS+'ın eklediği bas geri alınmaz.
// PLAK: eski pikap (lamba sıcaklığı, öne çıkan orta, daralan stereo, 33⅓ devir
// salınımı, her turda tekrar eden iğne tıkı). KASET: eski walkman (kafa tümseği,
// boğuk tiz, bant sıkışması, duyulur wow/flutter, ara sıra bant düşmesi).
// AudioWorklet içinde çalışır. Mesaj: { mode, amount } — amount 0..1.
// 16D (açık/kapalı, seçili efektin üstüne): sesi kafanın etrafında döndüren uzamsal
// aşama (orta kanal bir yörüngede döner: kulaklar arası gecikme, düzey farkı, uzak
// kulakta tiz kısılması, arkada donuklaşma, dönen sesin odası; yan bilgi geniş kalır;
// hafif parlaklık ve alt dolgusu). Mesaj: { mode, amount, d16 }.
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
    // Eko / Uzay: uzun yankı hattı ve geri besleme
    this.echo = new ModDelay(Math.ceil(sr * 1.2));
    this.efb = 0;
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

// Parçalar (vokal / davul / bas / diğer müzik): gerçek zamanlı spektral ayırma.
// Her 512 örnekte 2048'lik pencerenin tayfı çıkarılır; her frekans için dört maske
// (toplamı 1) hesaplanır: bas = alt frekanslar, davul = ani ve geniş bantlı sesler
// (dikey/yatay medyan, HPSS), vokal = ortada duran, kalıcı ve ses bandındaki kısım,
// diğer = kalan. Kapatılan parçaların maskesi çıkarılır. Gecikme 2048 örnek (~46 ms).
// fxdsp.rs içindeki stems.rs ile aynı; birini değiştirirken ötekini de değiştir.
const ST_N = 2048, ST_H = 512, ST_B = ST_N / 2 + 1, ST_HIST = 7, ST_V = 8;
class Stems {
  constructor(sr) {
    this.off = 0; this.w = 0; this.live = false; this.prime = 0;
    this.kW = 1 / (sr * 0.03);
    this.win = new Float32Array(ST_N);
    for (let i = 0; i < ST_N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((TAU * i) / ST_N);
    this.inL = new Float32Array(ST_N); this.inR = new Float32Array(ST_N);
    this.oL = new Float32Array(ST_N); this.oR = new Float32Array(ST_N);
    this.pos = 0; this.cnt = 0;
    this.re = new Float32Array(ST_N); this.im = new Float32Array(ST_N);
    this.br = new Uint16Array(ST_N);
    const bits = Math.log2(ST_N);
    for (let i = 0; i < ST_N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.br[i] = r; }
    this.cs = new Float32Array(ST_N / 2); this.sn = new Float32Array(ST_N / 2);
    for (let k = 0; k < ST_N / 2; k++) { this.cs[k] = Math.cos((TAU * k) / ST_N); this.sn[k] = Math.sin((TAU * k) / ST_N); }
    this.mag = new Float32Array(ST_B); this.cen = new Float32Array(ST_B); this.gain = new Float32Array(ST_B);
    this.gPrev = new Float32Array(ST_B).fill(1);
    this.hist = Array.from({ length: ST_HIST }, () => new Float32Array(ST_B)); this.hi = 0;
    this.tv = new Float32Array(2 * ST_V + 1); this.th = new Float32Array(ST_HIST);
    // Frekans bantları: bas 100 Hz altı tam, 180 Hz üstü yok; vokal 200..6000 Hz (kenarlar yumuşak)
    this.bassM = new Float32Array(ST_B); this.vocB = new Float32Array(ST_B);
    for (let k = 0; k < ST_B; k++) {
      const f = (k * sr) / ST_N;
      this.bassM[k] = f <= 100 ? 1 : f >= 180 ? 0 : (180 - f) / 80;
      this.vocB[k] = f < 150 ? 0 : f < 200 ? (f - 150) / 50 : f <= 6000 ? 1 : f < 9000 ? (9000 - f) / 3000 : 0;
    }
  }
  reset() {
    this.inL.fill(0); this.inR.fill(0); this.oL.fill(0); this.oR.fill(0);
    for (const h of this.hist) h.fill(0);
    this.gPrev.fill(1); this.cnt = 0; this.prime = ST_N;
  }
  fft(re, im, inv) {
    const n = ST_N, br = this.br;
    for (let i = 0; i < n; i++) {
      const j = br[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0; j < half; j++) {
          const k = j * step, wr = this.cs[k], wi = inv ? this.sn[k] : -this.sn[k];
          const a = i + j, b = a + half;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
  }
  static median(a, n) {
    for (let i = 1; i < n; i++) { const v = a[i]; let j = i - 1; while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; } a[j + 1] = v; }
    return a[n >> 1];
  }
  frame() {
    const N = ST_N, re = this.re, im = this.im, win = this.win, off = this.off;
    for (let j = 0; j < N; j++) { const i = (this.pos + j) % N; re[j] = this.inL[i] * win[j]; im[j] = this.inR[i] * win[j]; }
    this.fft(re, im, false);
    const h = this.hist[this.hi];
    this.hi = (this.hi + 1) % ST_HIST;
    for (let k = 0; k < ST_B; k++) {
      // L ve R aynı FFT'den: Z = L + iR
      const m = (N - k) % N;
      const zr = re[k], zi = im[k], cr = re[m], ci = -im[m];
      const lr = (zr + cr) * 0.5, li = (zi + ci) * 0.5, rr = (zi - ci) * 0.5, ri = -(zr - cr) * 0.5;
      const P = lr * lr + li * li + rr * rr + ri * ri;
      const mg = Math.sqrt(P);
      this.mag[k] = mg; h[k] = mg;
      const cross = (2 * (lr * rr + li * ri)) / (P + 1e-12);
      this.cen[k] = Math.min(1, Math.max(0, (cross - 0.6) / 0.35));
    }
    for (let k = 0; k < ST_B; k++) {
      let n = 0;
      for (let q = Math.max(0, k - ST_V); q <= Math.min(ST_B - 1, k + ST_V); q++) this.tv[n++] = this.mag[q];
      const V = Stems.median(this.tv, n);
      for (let q = 0; q < ST_HIST; q++) this.th[q] = this.hist[q][k];
      const H = Stems.median(this.th, ST_HIST);
      const p = (V * V) / (V * V + H * H + 1e-12);
      const mb = this.bassM[k];
      const pd = p * (1 - 0.4 * mb);
      const mBass = mb * (1 - pd), mDrum = pd;
      const rest = 1 - mBass - mDrum;
      const mVoc = rest * this.cen[k] * this.vocB[k], mOth = rest - mVoc;
      const g = (off & 1 ? 0 : mVoc) + (off & 2 ? 0 : mDrum) + (off & 4 ? 0 : mBass) + (off & 8 ? 0 : mOth);
      this.gain[k] = 0.7 * g + 0.3 * this.gPrev[k];
      this.gPrev[k] = g;
    }
    for (let k = 0; k < N; k++) { const g = this.gain[k <= N / 2 ? k : N - k]; re[k] *= g; im[k] *= g; }
    this.fft(re, im, true);
    const sc = 1 / (N * 1.5);
    for (let j = 0; j < N; j++) { const i = (this.pos + j) % N; this.oL[i] += re[j] * win[j] * sc; this.oR[i] += im[j] * win[j] * sc; }
  }
  /** Bir örnek çifti işler; sonuç this.l / this.r. */
  run(l, r) {
    const on = this.off !== 0;
    if (!this.live) {
      if (!on) { this.l = l; this.r = r; return; }
      this.live = true; this.reset();
    }
    const p = this.pos;
    const wl = this.oL[p], wr = this.oR[p];
    this.oL[p] = 0; this.oR[p] = 0;
    this.inL[p] = l; this.inR[p] = r;
    this.pos = (p + 1) % ST_N;
    if (++this.cnt === ST_H) { this.cnt = 0; this.frame(); }
    if (this.prime > 0) this.prime--;
    else this.w += ((on ? 1 : 0) - this.w) * this.kW * 3;
    if (!on && this.w < 1e-3) { this.w = 0; this.live = false; }
    this.l = l + (wl - l) * this.w;
    this.r = r + (wr - r) * this.w;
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
    // Düzey eşitleme için kulak ağırlığı (giriş L/R, çıkış L/R) ve sınırlayıcı
    this.wt = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
    this.limEnv = 0;
    this.limRel = Math.exp(-1 / (sampleRate * 0.12));
    // Plak dönüş tıkı; kaset perde kayması ve bant düşmesi
    this.revNext = 1.8;
    this.d16 = false; this.d16w = 0;
    this.sp = [new Channel(sampleRate, 2), new Channel(sampleRate, 3)];
    this.orbit = 0; this.earY = [0, 0]; this.earA = [0, 0]; this.earN = 0;
    this.drift = 0; this.driftTo = 0;
    this.drop = 1; this.dropTo = 1; this.dropLeft = 0;
    // 8-bit: örnek tutma (örnekleme hızını düşürür)
    this.holdN = 0; this.holdV = [0, 0];
    this.rph = 0; // robot taşıyıcı evresi
    this.stems = new Stems(sampleRate);
    this.port.onmessage = (e) => {
      const { mode, amount, d16, stems } = e.data || {};
      if (typeof stems === "number") this.stems.off = stems & 15;
      if (typeof d16 === "boolean") this.d16 = d16;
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

  // Etki gücü 0..1. PLAK, KASET ve BAS+ miktarı doğrudan kullanır (AZ/ORTA/ÇOK açıkça
  // farklı duyulsun); RADYO ve LO-FI'de tabana biraz pay, SALON eski aralığında.
  strength() {
    const m = this.mode, a = this.amount;
    if (m === "plak" || m === "kaset" || m === "bas") return a;
    if (m === "salon") return 0.35 + 0.65 * a;
    return 0.1 + 0.9 * a;
  }

  // 16D aşamasının süzgeçleri (etki miktarına göre).
  configureSpatial() {
    const a = this.amount, sr = sampleRate;
    for (const c of this.sp) {
      c.f[0].set("highpass", 120, 0.7, 0, sr); // oda yankısı girişi
      c.f[1].set("lowpass", 7000, 0.7, 0, sr);
      c.f[2].set("highshelf", 7000, 0.7, 1.5 + 2 * a, sr); // parlaklık
      c.f[3].set("lowshelf", 110, 0.7, 1 + 1.5 * a, sr); // alt dolgu
      for (const cb of c.combs) { cb.fb = 0.70 + 0.10 * a; cb.damp = 0.35; }
    }
  }

  // 16D aşaması: [l, r] → uzamsal [l, r].
  spatial(l, r) {
    const sr = sampleRate, a = this.amount;
    const mid = (l + r) * 0.5, side = (l - r) * 0.5;
    const m = this.sp[0].f[2].run(this.sp[0].f[3].run(mid));
    // Yörünge: ÇOK'ta daha hızlı (≈ 11 sn → 6 sn) ve daha derin.
    const depth = 0.55 + 0.45 * a;
    this.orbit += TAU * (0.09 + 0.07 * a) / sr;
    if (this.orbit > TAU) this.orbit -= TAU;
    const sin = Math.sin(this.orbit), cos = Math.cos(this.orbit);
    const back = Math.max(-cos, 0);
    const itd = 0.00066 * sr, base = itd * 0.5 + 1;
    const d = [base + itd * 0.5 * sin * depth, base - itd * 0.5 * sin * depth];
    const ge = [Math.exp(-0.45 * depth * sin), Math.exp(0.45 * depth * sin)];
    // Kafa gölgesi ve arka: uzak kulakta tiz kısılır (16 örnekte bir güncellenir).
    if ((this.earN++ & 15) === 0) {
      const far = [Math.max(sin, 0), Math.max(-sin, 0)];
      for (let e = 0; e < 2; e++) {
        const fc = 16000 * (1 - 0.75 * depth * far[e]) * (1 - 0.45 * depth * back);
        this.earA[e] = Math.exp(-TAU * Math.min(fc, sr * 0.45) / sr);
      }
    }
    const out = [0, 0];
    for (let c = 0; c < 2; c++) {
      const ch = this.sp[c];
      const e = ch.delay.run(m, d[c]);
      const k = this.earA[c];
      this.earY[c] = k * this.earY[c] + (1 - k) * e;
      const ear = this.earY[c] * ge[c] * (1 - 0.15 * back * depth);
      // Dönen sesin odası: mesafe ve genişlik hissi.
      const pre = ch.f[1].run(ch.f[0].run(ear)) * 0.2;
      let wet = 0;
      for (const cb of ch.combs) wet += cb.run(pre);
      for (const ap of ch.aps) wet = ap.run(wet);
      out[c] = ear + (c === 0 ? side : -side) * 1.15 + wet * (0.10 + 0.14 * a);
    }
    return out;
  }

  configure() {
    this.configureSpatial();
    const s = this.strength(), sr = sampleRate, mode = this.mode;
    for (const c of this.ch) {
      const f = c.f;
      for (const b of f) b.set("none", 0, 1, 0, sr);
      for (const b of c.nf) b.set("none", 0, 1, 0, sr);
      switch (mode) {
        case "plak":
          f[0].set("highpass", 30 + 15 * s, 0.7, 0, sr);
          f[1].set("lowshelf", 160, 0.7, 2 + 3 * s, sr); // sıcak alt
          f[2].set("peaking", 1200, 0.7, 1 + 3 * s, sr); // öne çıkan, "eski" orta
          f[3].set("highshelf", 6000, 0.7, -2 - 5 * s, sr); // yuvarlak tiz
          f[4].set("lowpass", 15000 - 8000 * s, 0.65, 0, sr);
          c.nf[0].set("highpass", 700, 0.7, 0, sr);
          c.nf[1].set("lowpass", 7000, 0.7, 0, sr);
          break;
        case "kaset":
          f[0].set("highpass", 35 + 25 * s, 0.7, 0, sr);
          f[1].set("peaking", 85, 1.0, 2 + 4 * s, sr); // kafa tümseği
          f[2].set("peaking", 1000, 0.7, 0.5 + 1.5 * s, sr); // dolgun orta
          f[3].set("lowpass", 13000 - 6500 * s, 0.7, 0, sr);
          f[4].set("lowpass", 13000 - 6500 * s, 0.55, 0, sr); // dik tiz düşüşü
          f[5].set("highshelf", 4000, 0.7, -0.5 - 3 * s, sr); // boğukluk
          c.nf[0].set("highpass", 2000, 0.7, 0, sr);
          c.nf[1].set("lowpass", 12000 - 4000 * s, 0.7, 0, sr);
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
          f[0].set("lowshelf", 100, 0.7, 5 + 7 * s, sr); // AZ ~+7, ÇOK +12 dB
          f[1].set("peaking", 55, 0.9, 2 + 3 * s, sr); // vuruş (kick)
          f[2].set("peaking", 300, 1.0, -1.5 - 2.5 * s, sr); // çamuru kes
          f[3].set("highpass", 25, 0.7, 0, sr);
          f[4].set("highshelf", 8000, 0.7, 1 + 1.5 * s, sr); // netlik
          f[5].set("lowpass", 120, 0.7, 0, sr); // harmonikler için alt bant
          f[6].set("highpass", 90, 0.7, 0, sr);
          f[7].set("lowpass", 450, 0.7, 0, sr);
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
        case "gramofon":
          f[0].set("highpass", 280 + 100 * s, 0.75, 0, sr);
          f[1].set("highpass", 280 + 100 * s, 0.75, 0, sr);
          f[2].set("lowpass", 4200 - 1200 * s, 0.75, 0, sr);
          f[3].set("lowpass", 4200 - 1200 * s, 0.75, 0, sr);
          f[4].set("peaking", 900, 1.4, 4 + 3 * s, sr); // boru (horn) tınısı
          f[5].set("peaking", 2400, 2, 3, sr);
          c.nf[0].set("highpass", 1000, 0.7, 0, sr);
          c.nf[1].set("lowpass", 5000, 0.7, 0, sr);
          break;
        case "konser":
          f[0].set("lowshelf", 90, 0.7, 2 + 3 * s, sr); // salonu dolduran bas
          f[1].set("highshelf", 9000, 0.7, 1.5 + 2 * s, sr); // canlı parlaklık
          f[2].set("highpass", 150, 0.7, 0, sr); // yankı girişi
          f[3].set("lowpass", 9000, 0.7, 0, sr);
          for (const cb of c.combs) { cb.fb = 0.86 + 0.08 * s; cb.damp = 0.2; }
          break;
        case "telefon":
          f[0].set("highpass", 400, 0.75, 0, sr);
          f[1].set("highpass", 400, 0.75, 0, sr);
          f[2].set("lowpass", 3200 - 500 * s, 0.75, 0, sr);
          f[3].set("lowpass", 3200 - 500 * s, 0.75, 0, sr);
          f[4].set("peaking", 1500, 1.2, 6, sr); // kulaklık hoparlörü
          c.nf[0].set("highpass", 500, 0.7, 0, sr);
          c.nf[1].set("lowpass", 3000, 0.7, 0, sr);
          break;
        case "sualti":
          f[0].set("lowpass", 700 - 350 * s, 0.9, 0, sr);
          f[1].set("lowpass", 700 - 350 * s, 0.9, 0, sr);
          f[2].set("lowshelf", 120, 0.7, 4, sr);
          for (const cb of c.combs) { cb.fb = 0.8; cb.damp = 0.6; }
          break;
        case "oyun":
          f[0].set("highpass", 60, 0.7, 0, sr);
          f[1].set("highshelf", 5000, 0.7, 2, sr); // cızırtılı parlaklık
          break;
        case "eko":
          f[5].set("highpass", 250, 0.7, 0, sr); // tekrarlar incelir
          f[6].set("lowpass", 3200 - 800 * s, 0.7, 0, sr); // bant gibi koyulaşır
          break;
        case "uzay":
          f[5].set("highpass", 300, 0.7, 0, sr);
          f[6].set("lowpass", 5000, 0.7, 0, sr);
          for (const cb of c.combs) { cb.fb = 0.9 + 0.06 * s; cb.damp = 0.15; }
          break;
        case "robot":
          f[0].set("highpass", 120, 0.7, 0, sr);
          f[1].set("peaking", 2000, 1, 3, sr);
          break;
        case "megafon":
          f[0].set("highpass", 700, 0.75, 0, sr);
          f[1].set("highpass", 700, 0.75, 0, sr);
          f[2].set("lowpass", 2600, 0.75, 0, sr);
          f[3].set("lowpass", 2600, 0.75, 0, sr);
          f[4].set("peaking", 1800, 1, 6, sr); // boru tınısı
          break;
        case "ruya":
          f[0].set("lowpass", 7000 - 2000 * s, 0.7, 0, sr);
          f[1].set("lowshelf", 200, 0.7, 2, sr);
          for (const cb of c.combs) { cb.fb = 0.88; cb.damp = 0.45; }
          break;
        default:
          break;
      }
      c.efb = 0;
      c.tick.set("bandpass", mode === "lofi" ? 2200 : 3200, 0.9, 0, sr);
    }
    for (const b of this.bassLp) b.set("lowpass", 160, 0.7, 0, sr);
    for (const b of this.wt) b.set("highpass", 250, 0.5, 0, sr);
    this.comp =
      mode === "radyo" ? new Comp(sr, 3, 180, -26, 5)
      : mode === "lofi" ? new Comp(sr, 10, 220, -22, 2.5)
      : mode === "kaset" ? new Comp(sr, 15, 250, -20, 1 + 1.5 * s) // bant sıkışması
      : mode === "telefon" ? new Comp(sr, 3, 150, -28, 6)
      : new Comp(sr, 5, 150, -24, 1);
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

  // Plak: iğne her turda aynı çizikten geçer; iki kanala birden boğuk bir "tık".
  revPop(level) {
    if (this.t < this.revNext) return;
    this.revNext += 1.8; // 33⅓ devir/dk
    const amp = level * (0.8 + 0.4 * Math.random());
    const sign = Math.random() < 0.5 ? -1 : 1;
    for (const c of this.ch) { c.pop = amp; c.popSign = sign; }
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
      this.stems.run(inL[i], inR[i]);
      const l = this.stems.l, r = this.stems.r;
      let yl = l, yr = r;
      const lvl = Math.max(Math.abs(l), Math.abs(r));
      this.sigEnv = lvl > this.sigEnv ? lvl : this.sigEnv * this.sigRel;
      const gateTo = Math.min(1, Math.max(0, (this.sigEnv - 2e-4) / 8e-4));
      this.ngate += (gateTo - this.ngate) * this.kGate;
      const ng = this.ngate;
      switch (this.mode) {
        case "plak": {
          // Alt frekanslar mono (plak kesiminde böyledir), stereo daralır.
          const bl = this.bassLp[0].run(l), br = this.bassLp[1].run(r);
          const bm = (bl + br) * 0.5;
          const a = l - bl + bm, b = r - br + bm;
          const mid = (a + b) * 0.5, side = (a - b) * 0.5 * (1 - 0.6 * s);
          const ins = [mid + side, mid - side];
          // 33⅓ devirde (0,555 Hz) dönüş salınımı: AZ %0,08, ÇOK %0,2 perde.
          const depth = 0.0004 + 0.0016 * s;
          const wow = depth / (TAU * 0.555) * sr * Math.sin(TAU * 0.555 * t);
          // Lamba ön yükselteci: asimetrik yumuşak doygunluk.
          const drive = 1 + 1.5 * s, bias = 0.1;
          const norm = 1 / (Math.tanh(drive + bias) - Math.tanh(bias));
          this.revPop(0.01 + 0.08 * s);
          const out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const crack = this.crackle(c, 2 + 14 * s, 0.03 + 0.12 * s, 0.05 + 0.3 * s);
            const ch = this.ch[c];
            let y = ch.delay.run(ins[c], 0.006 * sr + wow);
            y = ch.f[0].run(y);
            y = ch.f[1].run(y);
            y = (Math.tanh(y * drive + bias) - Math.tanh(bias)) * norm;
            for (let k = 2; k < 5; k++) y = ch.f[k].run(y);
            out[c] = y + (ch.hiss(Math.random() * 2 - 1) * (0.003 + 0.009 * s) + crack) * ng;
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "kaset": {
          // Wow (0,45 Hz) + flutter (7 Hz) + rastgele kayma: AZ %0,1, ÇOK %0,5 perde.
          if (Math.random() < 1.5 / sr) this.driftTo = Math.random() * 2 - 1;
          this.drift += (this.driftTo - this.drift) * (1 / (sr * 0.7));
          const wd = 0.0008 + 0.0042 * s, fd = 0.0002 + 0.0006 * s;
          const wow = (wd / (TAU * 0.45) * Math.sin(TAU * 0.45 * t) + fd / (TAU * 7) * Math.sin(TAU * 7 * t) + (0.0002 + 0.0008 * s) * this.drift) * sr;
          // Bant düşmesi: ORTA'dan itibaren ara sıra ses bir an çekilir.
          if (this.dropLeft > 0) {
            this.dropLeft--;
            if (this.dropLeft === 0) this.dropTo = 1;
          } else if (s > 0.35 && Math.random() < (s - 0.35) * 0.25 / sr) {
            this.dropLeft = Math.floor((0.05 + 0.15 * Math.random()) * sr);
            this.dropTo = 1 - (0.25 + 0.35 * Math.random()) * s;
          }
          this.drop += (this.dropTo - this.drop) * (1 / (sr * 0.012));
          const drive = 1.2 + 2.3 * s, bias = 0.15;
          const norm = 1 / (Math.tanh(drive + bias) - Math.tanh(bias));
          const ins = [l, r], sat = [0, 0], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            let y = ch.delay.run(ins[c], 0.006 * sr + wow);
            y = ch.f[0].run(y);
            y = ch.f[1].run(y);
            // Bant doygunluğu: asimetrik, yumuşak (2. harmonik sıcaklık).
            sat[c] = (Math.tanh(y * drive + bias) - Math.tanh(bias)) * norm;
          }
          // Bant sıkışması: yüksek yerler bastırılır, ses "dolu" duyulur.
          const g = this.comp.gain(Math.max(Math.abs(sat[0]), Math.abs(sat[1]))) * this.drop;
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            let y = sat[c] * g;
            for (let k = 2; k < 6; k++) y = ch.f[k].run(y);
            out[c] = y + ch.hiss(Math.random() * 2 - 1) * (0.004 + 0.014 * s) * ng;
          }
          const x = 0.03 + 0.1 * s; // kanal geçişi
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
            const x = ins[c] * 0.6; // yükseltmeden önce pay bırak
            // Alt banttan harmonikler: küçük hoparlörde de bas "duyulur".
            const sub = ch.f[5].run(x);
            const harm = ch.f[7].run(ch.f[6].run(Math.tanh(sub * 4) * 0.25 - sub + 0.5 * Math.abs(sub)));
            let y = x;
            for (let k = 0; k < 5; k++) y = ch.f[k].run(y);
            out[c] = y + harm * (0.5 + 1 * s);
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
        case "gramofon": {
          // 78 devirlik taş plak: mono, dar bant, borulu ses, bol çıtırtı.
          const m = (l + r) * 0.5;
          const wow = (0.0003 + 0.0007 * s) / (TAU * 1.3) * sr * Math.sin(TAU * 1.3 * t);
          const drive = 1.5 + 2 * s;
          const crack = this.crackle(0, 6 + 20 * s, 0.05 + 0.12 * s, 0.2 + 0.5 * s);
          const ch = this.ch[0];
          let y = ch.delay.run(m, 0.006 * sr + wow);
          y = ch.f[0].run(y);
          y = ch.f[1].run(y);
          y = Math.tanh(y * drive) / Math.tanh(drive);
          for (let k = 2; k < 6; k++) y = ch.f[k].run(y);
          y += (ch.hiss(Math.random() * 2 - 1) * (0.006 + 0.012 * s) + crack) * ng;
          yl = y; yr = y;
          break;
        }
        case "konser": {
          // Büyük konser salonu: geniş, uzun yankı, parlak ve dolu.
          const mid = (l + r) * 0.5, side = (l - r) * 0.5 * (1 + 0.5 * s);
          const ins = [mid + side, mid - side], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const x = ch.f[1].run(ch.f[0].run(ins[c]));
            const pre = ch.f[3].run(ch.f[2].run(ins[c])) * 0.2;
            let wet = 0;
            for (const cb of ch.combs) wet += cb.run(pre);
            for (const ap of ch.aps) wet = ap.run(wet);
            const mix = 0.3 + 0.35 * s;
            out[c] = x * (1 - mix * 0.4) + wet * mix;
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "telefon": {
          const ch = this.ch[0];
          let y = (l + r) * 0.5;
          for (let k = 0; k < 5; k++) y = ch.f[k].run(y);
          y *= this.comp.gain(Math.abs(y));
          const drive = 2 + 3 * s;
          y = Math.tanh(y * drive) / Math.tanh(drive);
          y += ch.hiss(Math.random() * 2 - 1) * (0.003 + 0.006 * s) * ng;
          yl = y; yr = y;
          break;
        }
        case "sualti": {
          // Su altı: boğuk, dalgalanan perde, koyu yankı.
          const ins = [l, r], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const wob = (0.002 + (0.002 + 0.004 * s) * (0.5 + 0.5 * Math.sin(TAU * (0.27 + 0.05 * c) * t))) * sr;
            let y = ch.delay.run(ins[c], wob);
            for (let k = 0; k < 3; k++) y = ch.f[k].run(y);
            let wet = 0;
            for (const cb of ch.combs) wet += cb.run(y * 0.2);
            for (const ap of ch.aps) wet = ap.run(wet);
            out[c] = y + wet * (0.25 + 0.25 * s);
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "oyun": {
          // 8-bit oyun konsolu: bit derinliği ve örnekleme hızı düşer.
          const q = Math.pow(2, 7 - 4 * s);
          const hold = 2 + Math.round(6 * s);
          if (this.holdN-- <= 0) {
            this.holdN = hold - 1;
            this.holdV[0] = Math.round(l * q) / q;
            this.holdV[1] = Math.round(r * q) / q;
          }
          const out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            out[c] = ch.f[1].run(ch.f[0].run(this.holdV[c]));
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "eko": {
          // Bant yankısı: tekrarlar her seferinde koyulaşır ve hafifçe sallanır.
          const ins = [l, r], out = [0, 0];
          const d = ((0.3 + 0.1 * s) + 0.0015 * Math.sin(TAU * 0.7 * t)) * sr;
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const tap = ch.echo.run(ins[c] + ch.efb, d);
            const e = Math.tanh(ch.f[6].run(ch.f[5].run(tap)));
            ch.efb = e * (0.35 + 0.3 * s);
            out[c] = ins[c] + e * (0.4 + 0.2 * s);
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "uzay": {
          // Uzay: sağ-sol arasında seken yankı ve çok uzun, parlak hol.
          const [a, b] = this.ch;
          const mid = (l + r) * 0.5;
          const d = (0.38 + 0.1 * s) * sr;
          const ta = a.echo.run(mid + b.efb, d), tb = b.echo.run(a.efb, d);
          const ea = a.f[6].run(a.f[5].run(ta)), eb = b.f[6].run(b.f[5].run(tb));
          const fb = 0.45 + 0.25 * s;
          a.efb = Math.tanh(ea) * fb;
          b.efb = Math.tanh(eb) * fb;
          const ins = [l, r], es = [ea, eb], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            let wet = 0;
            for (const cb of ch.combs) wet += cb.run((ins[c] + es[c]) * 0.15);
            for (const ap of ch.aps) wet = ap.run(wet);
            out[c] = ins[c] * (1 - 0.3 * s) + es[c] * 0.5 + wet * (0.3 + 0.3 * s);
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "robot": {
          // Robot: halka modülasyonu, metalik ve mekanik.
          this.rph += (50 + 60 * s) / sr;
          if (this.rph >= 1) this.rph -= 1;
          const car = Math.sin(TAU * this.rph);
          const k = 0.6 + 0.4 * s;
          const ins = [l, r], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const x = ins[c] * (1 - k) + ins[c] * car * k * 1.4;
            out[c] = ch.f[1].run(ch.f[0].run(x));
          }
          yl = out[0]; yr = out[1];
          break;
        }
        case "megafon": {
          // Megafon: dar bant, sert bozulma.
          const ch = this.ch[0];
          let y = (l + r) * 0.5;
          for (let k = 0; k < 4; k++) y = ch.f[k].run(y);
          const drive = 4 + 6 * s;
          y = Math.tanh(y * drive) / Math.tanh(drive);
          y = ch.f[4].run(y);
          yl = y; yr = y;
          break;
        }
        case "ruya": {
          // Rüya: geniş koro, yumuşak tiz, uzun ve sisli yankı.
          const ins = [l, r], out = [0, 0];
          for (let c = 0; c < 2; c++) {
            const ch = this.ch[c];
            const d = (0.014 + 0.006 * Math.sin(TAU * (0.5 + 0.13 * c) * t + c * 1.7)) * sr;
            let y = (ins[c] + ch.delay.run(ins[c], d)) * 0.7;
            y = ch.f[1].run(ch.f[0].run(y));
            let wet = 0;
            for (const cb of ch.combs) wet += cb.run(y * 0.2);
            for (const ap of ch.aps) wet = ap.run(wet);
            out[c] = y + wet * (0.35 + 0.3 * s);
          }
          yl = out[0]; yr = out[1];
          break;
        }
        default:
          break;
      }
      // 16D: seçili efektin üstüne uzamsal aşama (açılıp kapanırken yumuşak geçiş).
      this.d16w += ((this.d16 ? 1 : 0) - this.d16w) * 0.0015;
      if (this.d16w < 1e-3 && !this.d16) this.d16w = 0;
      else {
        const sp = this.spatial(yl, yr);
        yl += (sp[0] - yl) * this.d16w;
        yr += (sp[1] - yr) * this.d16w;
      }
      const active = this.mode !== "off" || this.d16w > 0 || this.stems.live;
      // Giriş ve çıkışın ortalama gücünü izle (orta-tiz ağırlıklı, 250 Hz altı
      // sayılmaz: eklenen bas geri alınmaz), aradaki farkı yavaşça kapat.
      const wl = this.wt[0].run(l), wr = this.wt[1].run(r);
      const vl = this.wt[2].run(yl), vr = this.wt[3].run(yr);
      const pin = wl * wl + wr * wr, pout = vl * vl + vr * vr;
      this.eIn += (pin - this.eIn) * this.kEnv;
      this.eOut += (pout - this.eOut) * this.kEnv;
      if (active && this.eIn > 1e-7 && this.eOut > 1e-9) {
        const head = this.mode === "bas" ? 0.8 : 1; // büyüyen basa pay
        const want = Math.min(4, Math.max(0.3, Math.sqrt(this.eIn / this.eOut) * head));
        this.makeup += (want - this.makeup) * this.kGain;
      } else if (!active) this.makeup += (1 - this.makeup) * this.kGain;
      const g = this.gain * this.makeup;
      if (!active) {
        outL[i] = yl * g;
        if (outR) outR[i] = yr * g;
      } else {
        // Yumuşak sınırlayıcı: tepeler bozulmadan -1 dB'de tutulur.
        const ol = yl * g, or = yr * g;
        const p = Math.max(Math.abs(ol), Math.abs(or));
        this.limEnv = p > this.limEnv ? p : p + (this.limEnv - p) * this.limRel;
        const lg = this.limEnv > 0.89 ? 0.89 / this.limEnv : 1;
        outL[i] = limit(ol * lg);
        if (outR) outR[i] = limit(or * lg);
      }
    }
    return true;
  }
}

registerProcessor("dalga-fx", DalgaFx);
