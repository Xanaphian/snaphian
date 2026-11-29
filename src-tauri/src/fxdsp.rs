//! Ses efektleri (PLAK, KASET, RADYO, SALON, BAS+, LO-FI), Rust'ta.
//!
//! `src/lib/fx-worklet.js` ile aynı işlemi yapar (ikisi birlikte değiştirilmeli):
//! Soloist sesi yardımcı süreçte işlenip doğrudan hoparlöre verilir, kasetler
//! arayüzde işlenir. Giriş/çıkış iç içe stereo f32.
//!
//! Efektler gerçek cihazların ses zincirini taklit eder; karakter ton
//! şekillendirmeden gelir, gürültü ve çıtırtı yalnız arkada, gerçekçi düzeydedir:
//! - PLAK: sıcak alt-orta, yumuşak tiz düşüşü, alt frekanslar mono, çok hafif
//!   dönüş salınımı, filtrelenmiş yüzey sesi, seyrek ve kısa çıtırtılar.
//! - KASET: kafa tümseği, tizde dik düşüş, asimetrik bant doygunluğu (2. harmonik
//!   sıcaklık), wow ve flutter, tize kaymış bant hışırtısı, hafif kanal geçişi.
//! - RADYO (AM): mono, 200 Hz–4 kHz bant, hoparlör rezonansı, güçlü sıkıştırma,
//!   hafif doygunluk ve dalgalanan, banda sınırlı parazit.
//! - SALON: oda yankısı.
//! - BAS+: temiz alt yükseltme, çamur kesme, küçük hoparlörlerde de duyulsun diye
//!   hafif bas harmonikleri; bozulma yok.
//! - LO-FI: dar bant, yumuşak doygunluk, yavaş salınım, sıkıştırma, daraltılmış
//!   stereo ve arkada hafif plak dokusu.
//! Her efekt otomatik ses düzeyi eşitlemeyle çalışır: yükseklik değişmez.

use std::f32::consts::TAU;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    Off,
    Plak,
    Kaset,
    Radyo,
    Salon,
    Bas,
    Lofi,
}

impl Mode {
    pub fn parse(s: &str) -> Mode {
        match s {
            "plak" => Mode::Plak,
            "kaset" => Mode::Kaset,
            "radyo" => Mode::Radyo,
            "salon" => Mode::Salon,
            "bas" => Mode::Bas,
            "lofi" => Mode::Lofi,
            _ => Mode::Off,
        }
    }
}

#[derive(Clone, Copy)]
enum Kind {
    None,
    Lowpass,
    Highpass,
    Bandpass,
    Peaking,
    Lowshelf,
    Highshelf,
}

#[derive(Clone, Copy)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    x1: f32,
    x2: f32,
    y1: f32,
    y2: f32,
}

impl Biquad {
    fn new() -> Self {
        Self { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0, x1: 0.0, x2: 0.0, y1: 0.0, y2: 0.0 }
    }
    fn of(kind: Kind, freq: f32, q: f32, gain_db: f32, sr: f32) -> Self {
        let mut b = Self::new();
        b.set(kind, freq, q, gain_db, sr);
        b
    }
    // RBJ Audio EQ Cookbook
    fn set(&mut self, kind: Kind, freq: f32, q: f32, gain_db: f32, sr: f32) {
        let w = TAU * freq.min(sr * 0.45) / sr;
        let (cs, sn) = (w.cos(), w.sin());
        let alpha = sn / (2.0 * q);
        let a = 10f32.powf(gain_db / 40.0);
        let (b0, b1, b2, a0, a1, a2) = match kind {
            Kind::Lowpass => ((1.0 - cs) / 2.0, 1.0 - cs, (1.0 - cs) / 2.0, 1.0 + alpha, -2.0 * cs, 1.0 - alpha),
            Kind::Highpass => ((1.0 + cs) / 2.0, -(1.0 + cs), (1.0 + cs) / 2.0, 1.0 + alpha, -2.0 * cs, 1.0 - alpha),
            Kind::Bandpass => (alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * cs, 1.0 - alpha),
            Kind::Peaking => (1.0 + alpha * a, -2.0 * cs, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * cs, 1.0 - alpha / a),
            Kind::Lowshelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cs + s),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cs),
                    a * ((a + 1.0) - (a - 1.0) * cs - s),
                    (a + 1.0) + (a - 1.0) * cs + s,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cs),
                    (a + 1.0) + (a - 1.0) * cs - s,
                )
            }
            Kind::Highshelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cs + s),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cs),
                    a * ((a + 1.0) + (a - 1.0) * cs - s),
                    (a + 1.0) - (a - 1.0) * cs + s,
                    2.0 * ((a - 1.0) - (a + 1.0) * cs),
                    (a + 1.0) - (a - 1.0) * cs - s,
                )
            }
            Kind::None => (1.0, 0.0, 0.0, 1.0, 0.0, 0.0),
        };
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }
    fn run(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.b1 * self.x1 + self.b2 * self.x2 - self.a1 * self.y1 - self.a2 * self.y2;
        self.x2 = self.x1;
        self.x1 = x;
        self.y2 = self.y1;
        self.y1 = if y.abs() < 1e-20 { 0.0 } else { y.clamp(-8.0, 8.0) };
        self.y1
    }
}

struct ModDelay {
    buf: Vec<f32>,
    w: usize,
}

impl ModDelay {
    fn run(&mut self, x: f32, delay: f32) -> f32 {
        let n = self.buf.len();
        self.buf[self.w] = x;
        let mut r = self.w as f32 - delay;
        while r < 0.0 {
            r += n as f32;
        }
        let i = r.floor() as usize;
        let f = r - i as f32;
        let a = self.buf[i % n];
        let b = self.buf[(i + 1) % n];
        self.w = (self.w + 1) % n;
        a + (b - a) * f
    }
}

struct Comb {
    buf: Vec<f32>,
    i: usize,
    fb: f32,
    damp: f32,
    lp: f32,
}

impl Comb {
    fn run(&mut self, x: f32) -> f32 {
        let y = self.buf[self.i];
        self.lp = y * (1.0 - self.damp) + self.lp * self.damp;
        self.buf[self.i] = x + self.lp * self.fb;
        self.i = (self.i + 1) % self.buf.len();
        y
    }
}

struct Allpass {
    buf: Vec<f32>,
    i: usize,
}

impl Allpass {
    fn run(&mut self, x: f32) -> f32 {
        let b = self.buf[self.i];
        let y = -x + b;
        self.buf[self.i] = x + b * 0.5;
        self.i = (self.i + 1) % self.buf.len();
        y
    }
}

fn limit(x: f32) -> f32 {
    if x.abs() <= 0.95 {
        x
    } else {
        x.signum() * (0.95 + 0.05 * ((x.abs() - 0.95) / 0.05).tanh())
    }
}

/// Pembe gürültü (Paul Kellet'in hızlı yaklaşımı): beyaz gürültüden daha doğal.
#[derive(Default)]
struct Pink {
    b: [f32; 7],
}

impl Pink {
    fn run(&mut self, white: f32) -> f32 {
        let b = &mut self.b;
        b[0] = 0.99886 * b[0] + white * 0.0555179;
        b[1] = 0.99332 * b[1] + white * 0.0750759;
        b[2] = 0.96900 * b[2] + white * 0.1538520;
        b[3] = 0.86650 * b[3] + white * 0.3104856;
        b[4] = 0.55000 * b[4] + white * 0.5329522;
        b[5] = -0.7616 * b[5] - white * 0.0168980;
        let y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362;
        b[6] = white * 0.115926;
        y * 0.11
    }
}

/// Plak çıtırtısı: seyrek, kısa, tizde bir tık; nadiren daha boğuk bir "pat".
struct Crackle {
    env: f32,
    sign: f32,
    pop: f32,
    pop_sign: f32,
    tick: Biquad,
    thump: Biquad,
}

impl Crackle {
    fn new(sr: f32) -> Self {
        Self { env: 0.0, sign: 1.0, pop: 0.0, pop_sign: 1.0, tick: Biquad::of(Kind::Bandpass, 3200.0, 0.9, 0.0, sr), thump: Biquad::of(Kind::Lowpass, 900.0, 0.7, 0.0, sr) }
    }
}

/// Basit sıkıştırıcı (tepe izleyen, dB cinsinden yumuşak diz yok).
struct Comp {
    env: f32,
    att: f32,
    rel: f32,
    thresh: f32,
    ratio: f32,
}

impl Comp {
    fn new(sr: f32, attack_ms: f32, release_ms: f32, thresh_db: f32, ratio: f32) -> Self {
        Self {
            env: 0.0,
            att: (-1.0 / (sr * attack_ms / 1000.0)).exp(),
            rel: (-1.0 / (sr * release_ms / 1000.0)).exp(),
            thresh: 10f32.powf(thresh_db / 20.0),
            ratio,
        }
    }
    fn gain(&mut self, level: f32) -> f32 {
        let k = if level > self.env { self.att } else { self.rel };
        self.env = level + (self.env - level) * k;
        if self.env <= self.thresh {
            1.0
        } else {
            (self.env / self.thresh).powf(1.0 / self.ratio - 1.0)
        }
    }
}

struct Channel {
    f: [Biquad; 8],
    noise_f: [Biquad; 2],
    delay: ModDelay,
    combs: Vec<Comb>,
    aps: Vec<Allpass>,
    pink: Pink,
    crackle: Crackle,
}

impl Channel {
    /// Pembe gürültüyü efektin gürültü süzgeçlerinden geçirir.
    fn hiss(&mut self, white: f32) -> f32 {
        let p = self.pink.run(white);
        let a = self.noise_f[0].run(p);
        self.noise_f[1].run(a)
    }

    fn new(sr: f32, seed: usize) -> Self {
        let s = sr / 44100.0;
        let spread = seed * 23;
        Self {
            f: [Biquad::new(); 8],
            noise_f: [Biquad::new(); 2],
            delay: ModDelay { buf: vec![0.0; (sr * 0.05).ceil() as usize], w: 0 },
            combs: [1116usize, 1188, 1277, 1356]
                .iter()
                .map(|l| Comb { buf: vec![0.0; (((l + spread) as f32) * s) as usize], i: 0, fb: 0.8, damp: 0.25, lp: 0.0 })
                .collect(),
            aps: [556usize, 441].iter().map(|l| Allpass { buf: vec![0.0; (((l + spread) as f32) * s) as usize], i: 0 }).collect(),
            pink: Pink::default(),
            crackle: Crackle::new(sr),
        }
    }
}

pub struct Fx {
    sr: f32,
    mode: Mode,
    next: Mode,
    amount: f32,
    gain: f32,
    target: f32,
    t: f64,
    e_in: f32,
    e_out: f32,
    makeup: f32,
    k_env: f32,
    k_gain: f32,
    ch: [Channel; 2],
    /// Plakta alt frekansları tek kanala toplamak için (iki kanal ortak).
    bass_lp: [Biquad; 2],
    comp: Comp,
    /// Radyo parazitinin yavaş dalgalanması.
    fade: f32,
    fade_to: f32,
    rng: u32,
    /// Girişin tepe izleyicisi ve efekt gürültüsünün kapısı: şarkı duraklayınca
    /// (giriş sessizken) hışırtı, çıtırtı ve parazit de susar.
    sig_env: f32,
    sig_rel: f32,
    ngate: f32,
    k_gate: f32,
}

impl Fx {
    pub fn new(sr: f32) -> Self {
        let mut fx = Self {
            sr,
            mode: Mode::Off,
            next: Mode::Off,
            amount: 0.5,
            gain: 1.0,
            target: 1.0,
            t: 0.0,
            e_in: 0.0,
            e_out: 0.0,
            makeup: 1.0,
            k_env: 1.0 / (sr * 0.35),
            k_gain: 1.0 / (sr * 0.12),
            ch: [Channel::new(sr, 0), Channel::new(sr, 1)],
            bass_lp: [Biquad::new(); 2],
            comp: Comp::new(sr, 5.0, 150.0, -24.0, 4.0),
            fade: 1.0,
            fade_to: 1.0,
            rng: 0x1234_5678,
            sig_env: 0.0,
            sig_rel: (-1.0 / (sr * 0.04)).exp(),
            ngate: 0.0,
            k_gate: 1.0 / (sr * 0.08),
        };
        fx.configure();
        fx
    }

    #[allow(dead_code)]
    pub fn mode(&self) -> Mode {
        self.mode
    }

    /// Modu ve miktarı değiştirir. Mod değişince ses önce kısılır (pat sesi olmasın).
    pub fn set(&mut self, mode: Mode, amount: f32) {
        self.amount = amount.clamp(0.0, 1.0);
        if mode != self.mode {
            self.next = mode;
            self.target = 0.0;
        } else {
            self.configure();
        }
    }

    /// Hemen uygula (başlangıçta, geçiş olmadan).
    pub fn set_now(&mut self, mode: Mode, amount: f32) {
        self.amount = amount.clamp(0.0, 1.0);
        self.mode = mode;
        self.next = mode;
        self.configure();
    }

    /// 0..1 rastgele (xorshift32).
    fn random(&mut self) -> f32 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        (x >> 8) as f32 / (1u32 << 24) as f32
    }

    /// -1..1 rastgele.
    fn white(&mut self) -> f32 {
        self.random() * 2.0 - 1.0
    }

    /// Etki: AZ bile duyulsun diye 0..1 miktar 0,35..1 aralığına çekilir.
    fn strength(&self) -> f32 {
        0.35 + 0.65 * self.amount
    }

    fn configure(&mut self) {
        let (s, sr, mode) = (self.strength(), self.sr, self.mode);
        use Kind::*;
        for c in self.ch.iter_mut() {
            let f = &mut c.f;
            for b in f.iter_mut() {
                b.set(None, 0.0, 1.0, 0.0, sr);
            }
            for b in c.noise_f.iter_mut() {
                b.set(None, 0.0, 1.0, 0.0, sr);
            }
            match mode {
                Mode::Plak => {
                    f[0].set(Highpass, 22.0, 0.7, 0.0, sr);
                    f[1].set(Lowshelf, 140.0, 0.7, 1.5 + 2.5 * s, sr); // sıcak alt
                    f[2].set(Peaking, 2800.0, 0.8, -1.0 - 1.5 * s, sr); // yumuşak orta-tiz
                    f[3].set(Lowpass, 15500.0 - 5000.0 * s, 0.6, 0.0, sr);
                    f[4].set(Highshelf, 9000.0, 0.7, -1.0 - 2.0 * s, sr);
                    // Yüzey sesi: orta-tizde, çok kısık
                    c.noise_f[0].set(Highpass, 700.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 7000.0, 0.7, 0.0, sr);
                }
                Mode::Kaset => {
                    f[0].set(Highpass, 32.0, 0.7, 0.0, sr);
                    f[1].set(Peaking, 75.0, 1.1, 1.5 + 2.0 * s, sr); // kafa tümseği
                    f[2].set(Lowpass, 14000.0 - 5500.0 * s, 0.7, 0.0, sr);
                    f[3].set(Lowpass, 14000.0 - 5500.0 * s, 0.55, 0.0, sr); // dik tiz düşüşü
                    f[4].set(Peaking, 3500.0, 0.9, -1.0 * s, sr);
                    c.noise_f[0].set(Highpass, 2500.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 11000.0 - 3000.0 * s, 0.7, 0.0, sr);
                }
                Mode::Radyo => {
                    f[0].set(Highpass, 170.0 + 130.0 * s, 0.75, 0.0, sr);
                    f[1].set(Highpass, 170.0 + 130.0 * s, 0.75, 0.0, sr);
                    f[2].set(Lowpass, 4800.0 - 1600.0 * s, 0.75, 0.0, sr);
                    f[3].set(Lowpass, 4800.0 - 1600.0 * s, 0.75, 0.0, sr);
                    f[4].set(Peaking, 1700.0, 1.0, 2.0 + 2.5 * s, sr); // küçük hoparlör
                    f[5].set(Peaking, 450.0, 1.2, 1.5, sr);
                    c.noise_f[0].set(Highpass, 300.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 4000.0, 0.7, 0.0, sr);
                }
                Mode::Salon => {
                    f[0].set(Highpass, 120.0, 0.7, 0.0, sr);
                    f[1].set(Lowpass, 7000.0, 0.7, 0.0, sr);
                    for cb in c.combs.iter_mut() {
                        cb.fb = 0.76 + 0.14 * s;
                        cb.damp = 0.3;
                    }
                }
                Mode::Bas => {
                    f[0].set(Lowshelf, 105.0, 0.7, 3.0 + 6.0 * s, sr);
                    f[1].set(Peaking, 260.0, 1.0, -1.0 - 2.0 * s, sr); // çamuru kes
                    f[2].set(Highpass, 24.0, 0.7, 0.0, sr); // duyulmayan alt-bas yük yapmasın
                    f[3].set(Highshelf, 7000.0, 0.7, 1.0, sr); // netlik
                    // Bas harmonikleri için: önce alt bandı ayır, sonra harmonikleri süz.
                    f[4].set(Lowpass, 120.0, 0.7, 0.0, sr);
                    f[5].set(Highpass, 90.0, 0.7, 0.0, sr);
                    f[6].set(Lowpass, 450.0, 0.7, 0.0, sr);
                }
                Mode::Lofi => {
                    f[0].set(Highpass, 110.0, 0.7, 0.0, sr);
                    f[1].set(Lowpass, 5600.0 - 2400.0 * s, 0.7, 0.0, sr);
                    f[2].set(Lowpass, 5600.0 - 2400.0 * s, 0.6, 0.0, sr);
                    f[3].set(Peaking, 900.0, 0.8, 1.5 + 1.0 * s, sr);
                    f[4].set(Lowshelf, 180.0, 0.7, 1.5, sr);
                    c.noise_f[0].set(Highpass, 900.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 5000.0, 0.7, 0.0, sr);
                }
                Mode::Off => {}
            }
            c.crackle.tick.set(Bandpass, if mode == Mode::Lofi { 2200.0 } else { 3200.0 }, 0.9, 0.0, sr);
        }
        for b in self.bass_lp.iter_mut() {
            b.set(Lowpass, 160.0, 0.7, 0.0, sr);
        }
        self.comp = match mode {
            Mode::Radyo => Comp::new(sr, 3.0, 180.0, -26.0, 5.0),
            Mode::Lofi => Comp::new(sr, 10.0, 220.0, -22.0, 2.5),
            _ => Comp::new(sr, 5.0, 150.0, -24.0, 1.0),
        };
    }

    /// Plak/lo-fi çıtırtısı: saniyede `rate` olay, en çok `level` yükseklikte.
    fn crackle(&mut self, c: usize, rate: f32, level: f32, pops: f32) -> f32 {
        let p = rate / self.sr;
        if self.random() < p {
            let r = self.random();
            let amp = level * (0.15 + 0.85 * r * r * r); // çoğu küçük, arada bir belirgin
            let sign = if self.random() < 0.5 { -1.0 } else { 1.0 };
            let ch = &mut self.ch[c].crackle;
            ch.env = amp;
            ch.sign = sign;
        }
        if pops > 0.0 && self.random() < pops / self.sr {
            let amp = level * (0.6 + 0.6 * self.random());
            let sign = if self.random() < 0.5 { -1.0 } else { 1.0 };
            let ch = &mut self.ch[c].crackle;
            ch.pop = amp;
            ch.pop_sign = sign;
        }
        let ch = &mut self.ch[c].crackle;
        let tick = ch.tick.run(ch.env * ch.sign);
        ch.env *= 0.55; // ~0,1 ms
        ch.sign = -ch.sign;
        let thump = ch.thump.run(ch.pop * ch.pop_sign);
        ch.pop *= 0.93; // ~0,3 ms
        tick * 3.0 + thump
    }

    /// İç içe stereo örnekleri yerinde işler.
    pub fn process(&mut self, buf: &mut [f32]) {
        let sr = self.sr;
        for frame in buf.chunks_exact_mut(2) {
            self.gain += (self.target - self.gain) * 0.0025;
            if self.target == 0.0 && self.gain < 0.002 {
                self.mode = self.next;
                self.configure();
                self.target = 1.0;
            }
            self.t += 1.0 / sr as f64;
            let t = self.t as f32;
            let s = self.strength();
            let (l, r) = (frame[0], frame[1]);
            let pin = l * l + r * r;
            let (mut yl, mut yr) = (l, r);
            // Gürültü kapısı: giriş -60 dBFS'in altındaysa (duraklatıldı, şarkı yok)
            // efektin kendi gürültüsü yumuşakça kapanır.
            let lvl = l.abs().max(r.abs());
            self.sig_env = if lvl > self.sig_env { lvl } else { self.sig_env * self.sig_rel };
            let gate_to = ((self.sig_env - 2e-4) / 8e-4).clamp(0.0, 1.0);
            self.ngate += (gate_to - self.ngate) * self.k_gate;
            let ng = self.ngate;
            match self.mode {
                Mode::Plak => {
                    // Alt frekanslar mono (plak kesiminde böyledir).
                    let bl = self.bass_lp[0].run(l);
                    let br = self.bass_lp[1].run(r);
                    let bm = (bl + br) * 0.5;
                    let ins = [l - bl + bm, r - br + bm];
                    // Dönüş salınımı: ~%0,05–0,1 perde, fark edilmeyecek kadar ince.
                    let wow = (0.00015 + 0.0002 * s) * sr * (TAU * 0.55 * t).sin();
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let white = self.white();
                        let crack = self.crackle(c, 1.5 + 7.0 * s, 0.05 + 0.1 * s, 0.08 + 0.25 * s);
                        let ch = &mut self.ch[c];
                        let mut y = ch.delay.run(ins[c], 0.003 * sr + wow);
                        for b in ch.f[..5].iter_mut() {
                            y = b.run(y);
                        }
                        let hiss = ch.hiss(white);
                        out[c] = y + (hiss * (0.004 + 0.006 * s) + crack) * ng;
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Kaset => {
                    // Wow (0,5 Hz) + flutter (6,5 Hz), gerçek bir kasetçalar ölçüsünde.
                    let wow = (0.00012 + 0.00022 * s) * sr * (TAU * 0.5 * t).sin() + (0.00002 + 0.00003 * s) * sr * (TAU * 6.5 * t).sin();
                    let drive = 1.1 + 1.6 * s;
                    let bias = 0.12;
                    let norm = 1.0 / ((drive + bias).tanh() - bias.tanh());
                    let mut out = [0.0; 2];
                    let ins = [l, r];
                    for c in 0..2 {
                        let white = self.white();
                        let ch = &mut self.ch[c];
                        let mut y = ch.delay.run(ins[c], 0.004 * sr + wow);
                        y = ch.f[0].run(y);
                        y = ch.f[1].run(y);
                        // Bant doygunluğu: asimetrik, yumuşak (2. harmonik sıcaklık).
                        y = ((y * drive + bias).tanh() - bias.tanh()) * norm;
                        y = ch.f[2].run(y);
                        y = ch.f[3].run(y);
                        y = ch.f[4].run(y);
                        let hiss = ch.hiss(white);
                        out[c] = y + hiss * (0.006 + 0.01 * s) * ng;
                    }
                    // Hafif kanal geçişi (kafa ayarı)
                    let x = 0.04 * s;
                    yl = out[0] * (1.0 - x) + out[1] * x;
                    yr = out[1] * (1.0 - x) + out[0] * x;
                }
                Mode::Radyo => {
                    let m = (l + r) * 0.5;
                    // Parazit yavaşça dalgalanır (sinyal gücü değişir gibi).
                    if self.random() < 2.0 / sr {
                        self.fade_to = 0.4 + 0.6 * self.random();
                    }
                    self.fade += (self.fade_to - self.fade) * (1.0 / (sr * 0.4));
                    let white = self.white();
                    let fade = self.fade;
                    let ch = &mut self.ch[0];
                    let mut y = m;
                    for b in ch.f[..6].iter_mut() {
                        y = b.run(y);
                    }
                    let g = self.comp.gain(y.abs());
                    y *= g;
                    let drive = 1.3 + 1.4 * s;
                    y = (y * drive).tanh() / drive.tanh();
                    let ch = &mut self.ch[0];
                    let st = ch.hiss(white);
                    y += st * (0.006 + 0.012 * s) * fade * ng;
                    yl = y;
                    yr = y;
                }
                Mode::Salon => {
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let p0 = ch.f[0].run(ins[c]);
                        let pre = ch.f[1].run(p0) * 0.2;
                        let mut wet = 0.0;
                        for cb in ch.combs.iter_mut() {
                            wet += cb.run(pre);
                        }
                        for ap in ch.aps.iter_mut() {
                            wet = ap.run(wet);
                        }
                        let mix = 0.25 + 0.4 * s;
                        out[c] = ins[c] * (1.0 - mix * 0.5) + wet * mix;
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Bas => {
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let x = ins[c] * 0.7; // yükseltmeden önce pay bırak
                        // Alt banttan hafif harmonikler: küçük hoparlörde de bas "duyulur".
                        let sub = ch.f[4].run(x);
                        let raw = (sub * 4.0).tanh() * 0.25 - sub + 0.5 * sub.abs();
                        let h5 = ch.f[5].run(raw);
                        let harm = ch.f[6].run(h5);
                        let mut y = ch.f[0].run(x);
                        y = ch.f[1].run(y);
                        y = ch.f[2].run(y);
                        y = ch.f[3].run(y);
                        out[c] = y + harm * (0.4 + 0.6 * s);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Lofi => {
                    // Daraltılmış stereo
                    let (mid, side) = ((l + r) * 0.5, (l - r) * 0.5 * (0.75 - 0.35 * s));
                    let ins = [mid + side, mid - side];
                    let wow = (0.0003 + 0.0004 * s) * sr * (TAU * 0.4 * t).sin();
                    let drive = 1.3 + 1.2 * s;
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let white = self.white();
                        let crack = self.crackle(c, 1.0 + 3.0 * s, 0.03 + 0.05 * s, 0.0);
                        let ch = &mut self.ch[c];
                        let mut y = ch.delay.run(ins[c], 0.004 * sr + wow);
                        y = ch.f[0].run(y);
                        y = (y * drive).tanh() / drive.tanh();
                        for b in ch.f[1..5].iter_mut() {
                            y = b.run(y);
                        }
                        let hiss = ch.hiss(white);
                        out[c] = y + (hiss * (0.004 + 0.005 * s) + crack) * ng;
                    }
                    let g = self.comp.gain(out[0].abs().max(out[1].abs()));
                    yl = out[0] * g;
                    yr = out[1] * g;
                }
                Mode::Off => {}
            }
            let pout = yl * yl + yr * yr;
            self.e_in += (pin - self.e_in) * self.k_env;
            self.e_out += (pout - self.e_out) * self.k_env;
            if self.mode != Mode::Off && self.e_in > 1e-7 && self.e_out > 1e-9 {
                let want = (self.e_in / self.e_out).sqrt().clamp(0.3, 4.0);
                self.makeup += (want - self.makeup) * self.k_gain;
            } else if self.mode == Mode::Off {
                self.makeup += (1.0 - self.makeup) * self.k_gain;
            }
            let g = self.gain * self.makeup;
            if self.mode == Mode::Off {
                frame[0] = yl * g;
                frame[1] = yr * g;
            } else {
                frame[0] = limit(yl * g);
                frame[1] = limit(yr * g);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(n: usize, hz: f32) -> Vec<f32> {
        (0..n)
            .flat_map(|i| {
                let v = (i as f32 / 44100.0 * hz * TAU).sin() * 0.5;
                [v, v]
            })
            .collect()
    }

    fn rms(v: &[f32]) -> f32 {
        (v.iter().map(|s| s * s).sum::<f32>() / v.len() as f32).sqrt()
    }

    #[test]
    fn off_is_transparent() {
        let mut fx = Fx::new(44100.0);
        let src = sine(4410, 440.0);
        let mut b = src.clone();
        fx.process(&mut b);
        for (a, b) in src.iter().zip(&b) {
            assert!((a - b).abs() < 1e-6);
        }
    }

    #[test]
    fn every_mode_stays_finite_and_level_matched() {
        for m in ["plak", "kaset", "radyo", "salon", "bas", "lofi"] {
            for amount in [0.0, 0.5, 1.0] {
                let mut fx = Fx::new(44100.0);
                fx.set_now(Mode::parse(m), amount);
                let mut b = sine(44100 * 3, 440.0);
                fx.process(&mut b);
                assert!(b.iter().all(|s| s.is_finite() && s.abs() <= 1.0), "{m}");
                let tail = &b[b.len() - 44100..];
                let r = rms(tail);
                // Giriş rms ~0,354; eşitleme sonrası yakın olmalı.
                assert!(r > 0.2 && r < 0.6, "{m} {amount}: rms {r}");
            }
        }
    }

    #[test]
    fn noise_stays_in_the_background() {
        // Sessizlikte efektin kendi gürültüsü (hışırtı, çıtırtı) kısık kalmalı.
        for m in ["plak", "kaset", "radyo", "lofi"] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(Mode::parse(m), 1.0);
            let mut b = vec![0f32; 44100 * 2 * 2];
            fx.process(&mut b);
            let r = rms(&b[44100..]);
            assert!(r < 0.02, "{m}: sessizlikte gürültü rms {r}");
        }
    }

    #[test]
    fn silent_when_paused() {
        // Şarkı çalarken gürültü var, duraklayınca (sessiz giriş) tamamen susar.
        for m in ["plak", "kaset", "radyo", "lofi"] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(Mode::parse(m), 1.0);
            let mut b = sine(44100, 440.0);
            b.extend(vec![0f32; 44100 * 2 * 2]);
            fx.process(&mut b);
            let tail = &b[b.len() - 44100..];
            assert!(tail.iter().all(|x| x.abs() < 1e-5), "{m}: duraklatınca ses var");
        }
    }

    #[test]
    fn radyo_is_band_limited_and_mono() {
        let mut fx = Fx::new(44100.0);
        fx.set_now(Mode::Radyo, 0.5);
        // Yüksek bir ton (10 kHz) büyük ölçüde kesilmeli; çıkış mono.
        let mut hi = sine(44100, 10000.0);
        let mut lo = sine(44100, 1000.0);
        fx.process(&mut lo);
        let mut fx2 = Fx::new(44100.0);
        fx2.set_now(Mode::Radyo, 0.5);
        fx2.makeup = 1.0;
        fx2.k_gain = 0.0;
        let mut fx3 = Fx::new(44100.0);
        fx3.set_now(Mode::Radyo, 0.5);
        fx3.k_gain = 0.0;
        fx2.process(&mut hi);
        let mut lo2 = sine(44100, 1000.0);
        fx3.process(&mut lo2);
        assert!(rms(&hi[22050..]) < rms(&lo2[22050..]) * 0.2);
        for f in lo.chunks_exact(2) {
            assert_eq!(f[0], f[1]);
        }
    }

    #[test]
    fn mode_change_fades() {
        let mut fx = Fx::new(44100.0);
        fx.set(Mode::Radyo, 0.5);
        let mut b = sine(44100, 440.0);
        fx.process(&mut b);
        assert_eq!(fx.mode(), Mode::Radyo);
    }
}

#[cfg(test)]
mod report {
    use super::*;
    /// cargo test fxdsp::report -- --ignored --nocapture
    #[test]
    #[ignore]
    fn print_character() {
        let sr = 44100.0;
        for m in ["plak", "kaset", "radyo", "bas", "lofi"] {
            let mut fx = Fx::new(sr);
            fx.set_now(Mode::parse(m), 0.55);
            // 440 Hz ton 3 sn, sonra 1 sn sessizlik
            let n = 44100 * 4;
            let mut b: Vec<f32> = (0..n).flat_map(|i| { let v = if i < 44100 * 3 { (i as f32 / sr * 440.0 * TAU).sin() * 0.3 } else { 0.0 }; [v, v] }).collect();
            fx.process(&mut b);
            let l: Vec<f32> = b.iter().step_by(2).copied().collect();
            let seg = &l[44100..44100 * 3];
            // 440 Hz bileşenini kısa bloklarda çıkar (salınım perdeyi kaydırdığı için)
            let blk = 2205; // 50 ms = 22 tam periyot
            let (mut fe, mut te) = (0f64, 0f64);
            for b0 in (0..seg.len() - blk).step_by(blk) {
                let w = &seg[b0..b0 + blk];
                let (mut sc, mut cc) = (0f64, 0f64);
                for (i, x) in w.iter().enumerate() { let t = i as f64 / 44100.0; sc += *x as f64 * (std::f64::consts::TAU * 440.0 * t).sin(); cc += *x as f64 * (std::f64::consts::TAU * 440.0 * t).cos(); }
                let k = 2.0 / blk as f64;
                fe += ((sc * k).powi(2) + (cc * k).powi(2)) / 2.0;
                te += w.iter().map(|x| (*x as f64).powi(2)).sum::<f64>() / blk as f64;
            }
            let fund = fe.sqrt();
            let total = te.sqrt();
            let resid = (te - fe).max(0.0).sqrt();
            let sil = &l[44100 * 3 + 4410..];
            let noise = (sil.iter().map(|x| (*x as f64).powi(2)).sum::<f64>() / sil.len() as f64).sqrt();
            println!("{m:6} out rms {total:.3}  non-fundamental {:.1} dB  noise floor {:.1} dBFS", 20.0 * (resid / fund).log10(), 20.0 * noise.max(1e-9).log10());
        }
    }
}
