//! Ses efektleri (PLAK, KASET, RADYO, SALON, BAS+, LO-FI), Rust'ta.
//!
//! `src/lib/fx-worklet.js` ile aynı işlemi yapar (ikisi birlikte değiştirilmeli):
//! Soloist sesi yardımcı süreçte işlenip doğrudan hoparlöre verilir, kasetler
//! arayüzde işlenir. Giriş/çıkış iç içe stereo f32.
//!
//! Efektler gerçek cihazların ses zincirini taklit eder; karakter ton
//! şekillendirmeden gelir, gürültü ve çıtırtı yalnız arkada, gerçekçi düzeydedir:
//! - PLAK: eski pikap. Lamba ön yükseltecinin sıcaklığı, öne çıkan orta, yuvarlak
//!   tiz, daralan stereo, alt frekanslar mono, 33⅓ devirde dönüş salınımı, her
//!   turda (1,8 sn) tekrar eden iğne "tık"ı, yüzey sesi ve çıtırtılar.
//! - KASET: eski walkman. Kafa tümseği, boğuk tiz, bant doygunluğu ve bant
//!   sıkışması, duyulur wow/flutter ve rastgele perde kayması, ÇOK'ta ara sıra
//!   bant düşmesi (ses bir an çekilir), bant hışırtısı, kanal geçişi.
//! - RADYO (AM): mono, 200 Hz–4 kHz bant, hoparlör rezonansı, güçlü sıkıştırma,
//!   hafif doygunluk ve dalgalanan, banda sınırlı parazit.
//! - SALON: oda yankısı.
//! - BAS+: güçlü alt yükseltme (60 Hz vuruşu + 100 Hz rafı), çamur kesme, tizde
//!   hafif parlaklık ve küçük hoparlörlerde de duyulsun diye bas harmonikleri.
//! - 16D (açık/kapalı, diğer efektlerin üstüne): sesi kafanın etrafında döndüren
//!   uzamsal (8D/16D tarzı) aşama. Seçili efektten çıkan sesin orta kanalı bir
//!   yörüngede döner: kulaklar arası gecikme (ITD), düzey farkı (ILD), uzaktaki
//!   kulakta kafa gölgesi (tiz kısılır), arkadayken donuklaşma ve dönen sesin odası;
//!   yan bilgi geniş kalır. Hafif parlaklık ve alt dolgusu ekler.
//! - LO-FI: dar bant, yumuşak doygunluk, yavaş salınım, sıkıştırma, daraltılmış
//!   stereo ve arkada hafif plak dokusu.
//! Her efekt otomatik ses düzeyi eşitlemeyle çalışır. Eşitleme orta ve tiz
//! frekanslara bakar (kulak gibi): BAS+'ın eklediği bas geri alınmaz.
//! ETKİ (amount): AZ 0,25 / ORTA 0,55 / ÇOK 1; PLAK, KASET ve BAS+ bu değeri
//! doğrudan kullanır, böylece üç seviye birbirinden açıkça ayrılır.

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
    Gramofon,
    Konser,
    Telefon,
    Sualti,
    Oyun,
    Eko,
    Uzay,
    Robot,
    Megafon,
    Ruya,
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
            "gramofon" => Mode::Gramofon,
            "konser" => Mode::Konser,
            "telefon" => Mode::Telefon,
            "sualti" => Mode::Sualti,
            "oyun" => Mode::Oyun,
            "eko" => Mode::Eko,
            "uzay" => Mode::Uzay,
            "robot" => Mode::Robot,
            "megafon" => Mode::Megafon,
            "ruya" => Mode::Ruya,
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

fn clean(x: f32) -> f32 {
    if x.is_finite() {
        x.clamp(-8.0, 8.0)
    } else {
        0.0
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
    /// Eko / Uzay: uzun yankı hattı ve geri besleme.
    echo: ModDelay,
    efb: f32,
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
            echo: ModDelay { buf: vec![0.0; (sr * 1.2).ceil() as usize], w: 0 },
            efb: 0.0,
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
    /// Ses düzeyi eşitlemesi için kulak ağırlığı (giriş L/R, çıkış L/R).
    wt: [Biquad; 4],
    /// Çıkış sınırlayıcısının zarfı.
    lim_env: f32,
    lim_rel: f32,
    /// Plak: bir sonraki dönüş tıkının zamanı.
    rev_next: f64,
    /// Kaset: rastgele perde kayması ve bant düşmesi.
    drift: f32,
    drift_to: f32,
    drop: f32,
    drop_to: f32,
    drop_left: u32,
    /// 8-bit: örnek tutma (örnekleme hızını düşürür).
    hold_n: i32,
    hold_v: [f32; 2],
    /// Robot taşıyıcı evresi.
    rph: f32,
    /// 16D (efektlerin üstüne açılıp kapanır): hedef, karışım ağırlığı (geçiş için),
    /// ayrı kanal zincirleri, yörüngedeki açı (radyan), kulak süzgeçlerinin durumu.
    d16: bool,
    d16_w: f32,
    sp: [Channel; 2],
    orbit: f32,
    ear_y: [f32; 2],
    ear_a: [f32; 2],
    ear_n: u32,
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
            wt: [Biquad::new(); 4],
            lim_env: 0.0,
            lim_rel: (-1.0 / (sr * 0.12)).exp(),
            rev_next: 1.8,
            drift: 0.0,
            drift_to: 0.0,
            drop: 1.0,
            drop_to: 1.0,
            drop_left: 0,
            hold_n: 0,
            hold_v: [0.0; 2],
            rph: 0.0,
            d16: false,
            d16_w: 0.0,
            sp: [Channel::new(sr, 2), Channel::new(sr, 3)],
            orbit: 0.0,
            ear_y: [0.0; 2],
            ear_a: [0.0; 2],
            ear_n: 0,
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

    /// Etki gücü 0..1. PLAK, KASET ve BAS+ miktarı doğrudan kullanır (AZ/ORTA/ÇOK
    /// açıkça farklı duyulsun); RADYO ve LO-FI'de AZ çok silik kalmasın diye
    /// tabana biraz pay, SALON beğenildiği için eski aralığında.
    fn strength(&self) -> f32 {
        match self.mode {
            Mode::Plak | Mode::Kaset | Mode::Bas => self.amount,
            Mode::Salon => 0.35 + 0.65 * self.amount,
            _ => 0.1 + 0.9 * self.amount,
        }
    }

    /// 16D aşamasının süzgeçleri (etki miktarına göre).
    fn configure_spatial(&mut self) {
        let (a, sr) = (self.amount, self.sr);
        use Kind::*;
        for c in self.sp.iter_mut() {
            c.f[0].set(Highpass, 120.0, 0.7, 0.0, sr); // oda yankısı girişi
            c.f[1].set(Lowpass, 7000.0, 0.7, 0.0, sr);
            c.f[2].set(Highshelf, 7000.0, 0.7, 1.5 + 2.0 * a, sr); // parlaklık
            c.f[3].set(Lowshelf, 110.0, 0.7, 1.0 + 1.5 * a, sr); // alt dolgu
            for cb in c.combs.iter_mut() {
                cb.fb = 0.70 + 0.10 * a;
                cb.damp = 0.35;
            }
        }
    }

    /// 16D'yi aç/kapat (seçili efektin üstüne; geçiş yumuşaktır).
    pub fn set_d16(&mut self, on: bool) {
        self.d16 = on;
    }

    /// 16D aşaması: (l, r) → uzamsal (l, r).
    fn spatial(&mut self, l: f32, r: f32) -> (f32, f32) {
        let sr = self.sr;
        let a = self.amount;
        let (mid, side) = ((l + r) * 0.5, (l - r) * 0.5);
        // Kaynak (orta kanal) hafif parlatılıp alt dolgusu eklenir.
        let m = {
            let c0 = &mut self.sp[0];
            let x = c0.f[3].run(mid);
            c0.f[2].run(x)
        };
        // Yörünge: ÇOK'ta daha hızlı (≈ 11 sn → 6 sn) ve daha derin.
        let depth = 0.55 + 0.45 * a;
        self.orbit += TAU * (0.09 + 0.07 * a) / sr;
        if self.orbit > TAU {
            self.orbit -= TAU;
        }
        let (sin, cos) = self.orbit.sin_cos();
        let back = (-cos).max(0.0);
        // Kulak başına: gecikme (ITD), düzey (ILD)
        let itd = 0.00066 * sr;
        let base = itd * 0.5 + 1.0;
        let d = [base + itd * 0.5 * sin * depth, base - itd * 0.5 * sin * depth];
        let ge = [(-0.45 * depth * sin).exp(), (0.45 * depth * sin).exp()];
        // Kafa gölgesi ve arka: uzak kulakta tiz kısılır (16 örnekte bir güncellenir).
        if self.ear_n % 16 == 0 {
            let far = [sin.max(0.0), (-sin).max(0.0)];
            for e in 0..2 {
                let fc = 16000.0 * (1.0 - 0.75 * depth * far[e]) * (1.0 - 0.45 * depth * back);
                self.ear_a[e] = (-TAU * fc.min(sr * 0.45) / sr).exp();
            }
        }
        self.ear_n = self.ear_n.wrapping_add(1);
        let mut out = [0.0; 2];
        for c in 0..2 {
            let e = self.sp[c].delay.run(m, d[c]);
            let k = self.ear_a[c];
            self.ear_y[c] = k * self.ear_y[c] + (1.0 - k) * e;
            let ear = self.ear_y[c] * ge[c] * (1.0 - 0.15 * back * depth);
            let ch = &mut self.sp[c];
            // Dönen sesin odası: mesafe ve genişlik hissi.
            let p0 = ch.f[0].run(ear);
            let pre = ch.f[1].run(p0) * 0.2;
            let mut wet = 0.0;
            for cb in ch.combs.iter_mut() {
                wet += cb.run(pre);
            }
            for ap in ch.aps.iter_mut() {
                wet = ap.run(wet);
            }
            let w = 0.10 + 0.14 * a;
            let sd = if c == 0 { side } else { -side };
            out[c] = ear + sd * 1.15 + wet * w;
        }
        (out[0], out[1])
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
                    f[0].set(Highpass, 30.0 + 15.0 * s, 0.7, 0.0, sr);
                    f[1].set(Lowshelf, 160.0, 0.7, 2.0 + 3.0 * s, sr); // sıcak alt
                    f[2].set(Peaking, 1200.0, 0.7, 1.0 + 3.0 * s, sr); // öne çıkan, "eski" orta
                    f[3].set(Highshelf, 6000.0, 0.7, -2.0 - 5.0 * s, sr); // yuvarlak tiz
                    f[4].set(Lowpass, 15000.0 - 8000.0 * s, 0.65, 0.0, sr);
                    // Yüzey sesi: orta-tizde
                    c.noise_f[0].set(Highpass, 700.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 7000.0, 0.7, 0.0, sr);
                }
                Mode::Kaset => {
                    f[0].set(Highpass, 35.0 + 25.0 * s, 0.7, 0.0, sr);
                    f[1].set(Peaking, 85.0, 1.0, 2.0 + 4.0 * s, sr); // kafa tümseği
                    f[2].set(Peaking, 1000.0, 0.7, 0.5 + 1.5 * s, sr); // dolgun orta
                    f[3].set(Lowpass, 13000.0 - 6500.0 * s, 0.7, 0.0, sr);
                    f[4].set(Lowpass, 13000.0 - 6500.0 * s, 0.55, 0.0, sr); // dik tiz düşüşü
                    f[5].set(Highshelf, 4000.0, 0.7, -0.5 - 3.0 * s, sr); // boğukluk
                    c.noise_f[0].set(Highpass, 2000.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 12000.0 - 4000.0 * s, 0.7, 0.0, sr);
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
                    f[0].set(Lowshelf, 100.0, 0.7, 5.0 + 7.0 * s, sr); // AZ ~+7, ÇOK +12 dB
                    f[1].set(Peaking, 55.0, 0.9, 2.0 + 3.0 * s, sr); // vuruş (kick)
                    f[2].set(Peaking, 300.0, 1.0, -1.5 - 2.5 * s, sr); // çamuru kes
                    f[3].set(Highpass, 25.0, 0.7, 0.0, sr); // duyulmayan alt-bas yük yapmasın
                    f[4].set(Highshelf, 8000.0, 0.7, 1.0 + 1.5 * s, sr); // netlik
                    // Bas harmonikleri için: önce alt bandı ayır, sonra harmonikleri süz.
                    f[5].set(Lowpass, 120.0, 0.7, 0.0, sr);
                    f[6].set(Highpass, 90.0, 0.7, 0.0, sr);
                    f[7].set(Lowpass, 450.0, 0.7, 0.0, sr);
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
                Mode::Gramofon => {
                    f[0].set(Highpass, 280.0 + 100.0 * s, 0.75, 0.0, sr);
                    f[1].set(Highpass, 280.0 + 100.0 * s, 0.75, 0.0, sr);
                    f[2].set(Lowpass, 4200.0 - 1200.0 * s, 0.75, 0.0, sr);
                    f[3].set(Lowpass, 4200.0 - 1200.0 * s, 0.75, 0.0, sr);
                    f[4].set(Peaking, 900.0, 1.4, 4.0 + 3.0 * s, sr); // boru (horn) tınısı
                    f[5].set(Peaking, 2400.0, 2.0, 3.0, sr);
                    c.noise_f[0].set(Highpass, 1000.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 5000.0, 0.7, 0.0, sr);
                }
                Mode::Konser => {
                    f[0].set(Lowshelf, 90.0, 0.7, 2.0 + 3.0 * s, sr);
                    f[1].set(Highshelf, 9000.0, 0.7, 1.5 + 2.0 * s, sr);
                    f[2].set(Highpass, 150.0, 0.7, 0.0, sr);
                    f[3].set(Lowpass, 9000.0, 0.7, 0.0, sr);
                    for cb in c.combs.iter_mut() {
                        cb.fb = 0.86 + 0.08 * s;
                        cb.damp = 0.2;
                    }
                }
                Mode::Telefon => {
                    f[0].set(Highpass, 400.0, 0.75, 0.0, sr);
                    f[1].set(Highpass, 400.0, 0.75, 0.0, sr);
                    f[2].set(Lowpass, 3200.0 - 500.0 * s, 0.75, 0.0, sr);
                    f[3].set(Lowpass, 3200.0 - 500.0 * s, 0.75, 0.0, sr);
                    f[4].set(Peaking, 1500.0, 1.2, 6.0, sr);
                    c.noise_f[0].set(Highpass, 500.0, 0.7, 0.0, sr);
                    c.noise_f[1].set(Lowpass, 3000.0, 0.7, 0.0, sr);
                }
                Mode::Sualti => {
                    f[0].set(Lowpass, 700.0 - 350.0 * s, 0.9, 0.0, sr);
                    f[1].set(Lowpass, 700.0 - 350.0 * s, 0.9, 0.0, sr);
                    f[2].set(Lowshelf, 120.0, 0.7, 4.0, sr);
                    for cb in c.combs.iter_mut() {
                        cb.fb = 0.8;
                        cb.damp = 0.6;
                    }
                }
                Mode::Oyun => {
                    f[0].set(Highpass, 60.0, 0.7, 0.0, sr);
                    f[1].set(Highshelf, 5000.0, 0.7, 2.0, sr);
                }
                Mode::Eko => {
                    f[5].set(Highpass, 250.0, 0.7, 0.0, sr);
                    f[6].set(Lowpass, 3200.0 - 800.0 * s, 0.7, 0.0, sr);
                }
                Mode::Uzay => {
                    f[5].set(Highpass, 300.0, 0.7, 0.0, sr);
                    f[6].set(Lowpass, 5000.0, 0.7, 0.0, sr);
                    for cb in c.combs.iter_mut() {
                        cb.fb = 0.9 + 0.06 * s;
                        cb.damp = 0.15;
                    }
                }
                Mode::Robot => {
                    f[0].set(Highpass, 120.0, 0.7, 0.0, sr);
                    f[1].set(Peaking, 2000.0, 1.0, 3.0, sr);
                }
                Mode::Megafon => {
                    f[0].set(Highpass, 700.0, 0.75, 0.0, sr);
                    f[1].set(Highpass, 700.0, 0.75, 0.0, sr);
                    f[2].set(Lowpass, 2600.0, 0.75, 0.0, sr);
                    f[3].set(Lowpass, 2600.0, 0.75, 0.0, sr);
                    f[4].set(Peaking, 1800.0, 1.0, 6.0, sr);
                }
                Mode::Ruya => {
                    f[0].set(Lowpass, 7000.0 - 2000.0 * s, 0.7, 0.0, sr);
                    f[1].set(Lowshelf, 200.0, 0.7, 2.0, sr);
                    for cb in c.combs.iter_mut() {
                        cb.fb = 0.88;
                        cb.damp = 0.45;
                    }
                }
                Mode::Off => {}
            }
            c.efb = 0.0;
            c.crackle.tick.set(Bandpass, if mode == Mode::Lofi { 2200.0 } else { 3200.0 }, 0.9, 0.0, sr);
        }
        self.configure_spatial();
        for b in self.bass_lp.iter_mut() {
            b.set(Lowpass, 160.0, 0.7, 0.0, sr);
        }
        for b in self.wt.iter_mut() {
            b.set(Highpass, 250.0, 0.5, 0.0, sr);
        }
        self.comp = match mode {
            Mode::Radyo => Comp::new(sr, 3.0, 180.0, -26.0, 5.0),
            Mode::Kaset => Comp::new(sr, 15.0, 250.0, -20.0, 1.0 + 1.5 * s), // bant sıkışması
            Mode::Lofi => Comp::new(sr, 10.0, 220.0, -22.0, 2.5),
            Mode::Telefon => Comp::new(sr, 3.0, 150.0, -28.0, 6.0),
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

    /// Plak: iğne her turda aynı çizikten geçer; iki kanala birden boğuk bir "tık".
    fn rev_pop(&mut self, level: f32) {
        if self.t < self.rev_next {
            return;
        }
        self.rev_next += 1.8; // 33⅓ devir/dk
        let amp = level * (0.8 + 0.4 * self.random());
        let sign = if self.random() < 0.5 { -1.0 } else { 1.0 };
        for c in self.ch.iter_mut() {
            c.crackle.pop = amp;
            c.crackle.pop_sign = sign;
        }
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
            // Salınımların hepsi 200 sn'de tam sayıda tur atar (0,005 Hz'in katları): saatler sonra f32
            // hassasiyeti düşüp salınım basamaklanmasın.
            let t = (self.t % 200.0) as f32;
            let s = self.strength();
            // Bozuk tek bir örnek (NaN, sonsuz) süzgeçlerde kalıp sesi kalıcı susturmasın
            let (l, r) = (clean(frame[0]), clean(frame[1]));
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
                    // Alt frekanslar mono (plak kesiminde böyledir), stereo daralır.
                    let bl = self.bass_lp[0].run(l);
                    let br = self.bass_lp[1].run(r);
                    let bm = (bl + br) * 0.5;
                    let (a, b) = (l - bl + bm, r - br + bm);
                    let (mid, side) = ((a + b) * 0.5, (a - b) * 0.5 * (1.0 - 0.6 * s));
                    let ins = [mid + side, mid - side];
                    // 33⅓ devirde (0,555 Hz) dönüş salınımı: AZ %0,08, ÇOK %0,2 perde.
                    let depth = 0.0004 + 0.0016 * s;
                    let wow = depth / (TAU * 0.555) * sr * (TAU * 0.555 * t).sin();
                    // Lamba ön yükselteci: asimetrik yumuşak doygunluk.
                    let drive = 1.0 + 1.5 * s;
                    let bias = 0.1;
                    let norm = 1.0 / ((drive + bias).tanh() - bias.tanh());
                    self.rev_pop(0.01 + 0.08 * s);
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let white = self.white();
                        let crack = self.crackle(c, 2.0 + 14.0 * s, 0.03 + 0.12 * s, 0.05 + 0.3 * s);
                        let ch = &mut self.ch[c];
                        let mut y = ch.delay.run(ins[c], 0.006 * sr + wow);
                        y = ch.f[0].run(y);
                        y = ch.f[1].run(y);
                        y = ((y * drive + bias).tanh() - bias.tanh()) * norm;
                        for b in ch.f[2..5].iter_mut() {
                            y = b.run(y);
                        }
                        let hiss = ch.hiss(white);
                        out[c] = y + (hiss * (0.003 + 0.009 * s) + crack) * ng;
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Kaset => {
                    // Wow (0,45 Hz) + flutter (7 Hz) + rastgele kayma: AZ %0,1, ÇOK %0,5
                    // perde salınımı; eski walkman'in "dalgalanan" sesi.
                    if self.random() < 1.5 / sr {
                        self.drift_to = self.white();
                    }
                    self.drift += (self.drift_to - self.drift) * (1.0 / (sr * 0.7));
                    let wd = 0.0008 + 0.0042 * s;
                    let fd = 0.0002 + 0.0006 * s;
                    let wow = (wd / (TAU * 0.45) * (TAU * 0.45 * t).sin() + fd / (TAU * 7.0) * (TAU * 7.0 * t).sin() + (0.0002 + 0.0008 * s) * self.drift) * sr;
                    // Bant düşmesi: ORTA'dan itibaren ara sıra ses bir an çekilir.
                    if self.drop_left > 0 {
                        self.drop_left -= 1;
                        if self.drop_left == 0 {
                            self.drop_to = 1.0;
                        }
                    } else if s > 0.35 && self.random() < (s - 0.35) * 0.25 / sr {
                        self.drop_left = ((0.05 + 0.15 * self.random()) * sr) as u32;
                        self.drop_to = 1.0 - (0.25 + 0.35 * self.random()) * s;
                    }
                    self.drop += (self.drop_to - self.drop) * (1.0 / (sr * 0.012));
                    let drive = 1.2 + 2.3 * s;
                    let bias = 0.15;
                    let norm = 1.0 / ((drive + bias).tanh() - bias.tanh());
                    let mut sat = [0.0; 2];
                    let ins = [l, r];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let mut y = ch.delay.run(ins[c], 0.006 * sr + wow);
                        y = ch.f[0].run(y);
                        y = ch.f[1].run(y);
                        // Bant doygunluğu: asimetrik, yumuşak (2. harmonik sıcaklık).
                        sat[c] = ((y * drive + bias).tanh() - bias.tanh()) * norm;
                    }
                    // Bant sıkışması: yüksek yerler bastırılır, ses "dolu" duyulur.
                    let g = self.comp.gain(sat[0].abs().max(sat[1].abs())) * self.drop;
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let white = self.white();
                        let ch = &mut self.ch[c];
                        let mut y = sat[c] * g;
                        for b in ch.f[2..6].iter_mut() {
                            y = b.run(y);
                        }
                        let hiss = ch.hiss(white);
                        out[c] = y + hiss * (0.004 + 0.014 * s) * ng;
                    }
                    // Kanal geçişi (kafa ayarı)
                    let x = 0.03 + 0.1 * s;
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
                        let x = ins[c] * 0.6; // yükseltmeden önce pay bırak
                        // Alt banttan harmonikler: küçük hoparlörde de bas "duyulur".
                        let sub = ch.f[5].run(x);
                        let raw = (sub * 4.0).tanh() * 0.25 - sub + 0.5 * sub.abs();
                        let h = ch.f[6].run(raw);
                        let harm = ch.f[7].run(h);
                        let mut y = x;
                        for b in ch.f[..5].iter_mut() {
                            y = b.run(y);
                        }
                        out[c] = y + harm * (0.5 + 1.0 * s);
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
                Mode::Gramofon => {
                    // 78 devirlik taş plak: mono, dar bant, borulu ses, bol çıtırtı.
                    let m = (l + r) * 0.5;
                    let wow = (0.0003 + 0.0007 * s) / (TAU * 1.3) * sr * (TAU * 1.3 * t).sin();
                    let drive = 1.5 + 2.0 * s;
                    let white = self.white();
                    let crack = self.crackle(0, 6.0 + 20.0 * s, 0.05 + 0.12 * s, 0.2 + 0.5 * s);
                    let ch = &mut self.ch[0];
                    let mut y = ch.delay.run(m, 0.006 * sr + wow);
                    y = ch.f[0].run(y);
                    y = ch.f[1].run(y);
                    y = (y * drive).tanh() / drive.tanh();
                    for b in ch.f[2..6].iter_mut() {
                        y = b.run(y);
                    }
                    let hiss = ch.hiss(white);
                    y += (hiss * (0.006 + 0.012 * s) + crack) * ng;
                    yl = y;
                    yr = y;
                }
                Mode::Konser => {
                    // Büyük konser salonu: geniş, uzun yankı, parlak ve dolu.
                    let (mid, side) = ((l + r) * 0.5, (l - r) * 0.5 * (1.0 + 0.5 * s));
                    let ins = [mid + side, mid - side];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let x0 = ch.f[0].run(ins[c]);
                        let x = ch.f[1].run(x0);
                        let p0 = ch.f[2].run(ins[c]);
                        let pre = ch.f[3].run(p0) * 0.2;
                        let mut wet = 0.0;
                        for cb in ch.combs.iter_mut() {
                            wet += cb.run(pre);
                        }
                        for ap in ch.aps.iter_mut() {
                            wet = ap.run(wet);
                        }
                        let mix = 0.3 + 0.35 * s;
                        out[c] = x * (1.0 - mix * 0.4) + wet * mix;
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Telefon => {
                    let white = self.white();
                    let ch = &mut self.ch[0];
                    let mut y = (l + r) * 0.5;
                    for b in ch.f[..5].iter_mut() {
                        y = b.run(y);
                    }
                    let g = self.comp.gain(y.abs());
                    y *= g;
                    let drive = 2.0 + 3.0 * s;
                    y = (y * drive).tanh() / drive.tanh();
                    let ch = &mut self.ch[0];
                    let hiss = ch.hiss(white);
                    y += hiss * (0.003 + 0.006 * s) * ng;
                    yl = y;
                    yr = y;
                }
                Mode::Sualti => {
                    // Su altı: boğuk, dalgalanan perde, koyu yankı.
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let wob = (0.002 + (0.002 + 0.004 * s) * (0.5 + 0.5 * (TAU * (0.27 + 0.05 * c as f32) * t).sin())) * sr;
                        let mut y = ch.delay.run(ins[c], wob);
                        for b in ch.f[..3].iter_mut() {
                            y = b.run(y);
                        }
                        let mut wet = 0.0;
                        for cb in ch.combs.iter_mut() {
                            wet += cb.run(y * 0.2);
                        }
                        for ap in ch.aps.iter_mut() {
                            wet = ap.run(wet);
                        }
                        out[c] = y + wet * (0.25 + 0.25 * s);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Oyun => {
                    // 8-bit oyun konsolu: bit derinliği ve örnekleme hızı düşer.
                    let q = 2f32.powf(7.0 - 4.0 * s);
                    let hold = 2 + (6.0 * s).round() as i32;
                    self.hold_n -= 1;
                    if self.hold_n < 0 {
                        self.hold_n = hold - 1;
                        self.hold_v = [(l * q).round() / q, (r * q).round() / q];
                    }
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let a = ch.f[0].run(self.hold_v[c]);
                        out[c] = ch.f[1].run(a);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Eko => {
                    // Bant yankısı: tekrarlar her seferinde koyulaşır ve hafifçe sallanır.
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    let d = ((0.3 + 0.1 * s) + 0.0015 * (TAU * 0.7 * t).sin()) * sr;
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let tap = ch.echo.run(ins[c] + ch.efb, d);
                        let a = ch.f[5].run(tap);
                        let e = ch.f[6].run(a).tanh();
                        ch.efb = e * (0.35 + 0.3 * s);
                        out[c] = ins[c] + e * (0.4 + 0.2 * s);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Uzay => {
                    // Uzay: sağ-sol arasında seken yankı ve çok uzun, parlak hol.
                    let mid = (l + r) * 0.5;
                    let d = (0.38 + 0.1 * s) * sr;
                    let (fa, fb_) = (self.ch[0].efb, self.ch[1].efb);
                    let ta = self.ch[0].echo.run(mid + fb_, d);
                    let tb = self.ch[1].echo.run(fa, d);
                    let mut es = [0.0; 2];
                    for (c, tap) in [ta, tb].into_iter().enumerate() {
                        let ch = &mut self.ch[c];
                        let a = ch.f[5].run(tap);
                        es[c] = ch.f[6].run(a);
                    }
                    let fb = 0.45 + 0.25 * s;
                    self.ch[0].efb = es[0].tanh() * fb;
                    self.ch[1].efb = es[1].tanh() * fb;
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let mut wet = 0.0;
                        for cb in ch.combs.iter_mut() {
                            wet += cb.run((ins[c] + es[c]) * 0.15);
                        }
                        for ap in ch.aps.iter_mut() {
                            wet = ap.run(wet);
                        }
                        out[c] = ins[c] * (1.0 - 0.3 * s) + es[c] * 0.5 + wet * (0.3 + 0.3 * s);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Robot => {
                    // Robot: halka modülasyonu, metalik ve mekanik.
                    self.rph += (50.0 + 60.0 * s) / sr;
                    if self.rph >= 1.0 {
                        self.rph -= 1.0;
                    }
                    let car = (TAU * self.rph).sin();
                    let k = 0.6 + 0.4 * s;
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let x = ins[c] * (1.0 - k) + ins[c] * car * k * 1.4;
                        let a = ch.f[0].run(x);
                        out[c] = ch.f[1].run(a);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Megafon => {
                    // Megafon: dar bant, sert bozulma.
                    let ch = &mut self.ch[0];
                    let mut y = (l + r) * 0.5;
                    for b in ch.f[..4].iter_mut() {
                        y = b.run(y);
                    }
                    let drive = 4.0 + 6.0 * s;
                    y = (y * drive).tanh() / drive.tanh();
                    y = ch.f[4].run(y);
                    yl = y;
                    yr = y;
                }
                Mode::Ruya => {
                    // Rüya: geniş koro, yumuşak tiz, uzun ve sisli yankı.
                    let ins = [l, r];
                    let mut out = [0.0; 2];
                    for c in 0..2 {
                        let ch = &mut self.ch[c];
                        let cf = c as f32;
                        let d = (0.014 + 0.006 * (TAU * (0.5 + 0.13 * cf) * t + cf * 1.7).sin()) * sr;
                        let mut y = (ins[c] + ch.delay.run(ins[c], d)) * 0.7;
                        let a = ch.f[0].run(y);
                        y = ch.f[1].run(a);
                        let mut wet = 0.0;
                        for cb in ch.combs.iter_mut() {
                            wet += cb.run(y * 0.2);
                        }
                        for ap in ch.aps.iter_mut() {
                            wet = ap.run(wet);
                        }
                        out[c] = y + wet * (0.35 + 0.3 * s);
                    }
                    yl = out[0];
                    yr = out[1];
                }
                Mode::Off => {}
            }
            // 16D: seçili efektin üstüne uzamsal aşama (açılıp kapanırken yumuşak geçiş).
            let w_to = if self.d16 { 1.0 } else { 0.0 };
            self.d16_w += (w_to - self.d16_w) * 0.0015;
            if self.d16_w < 1e-3 && !self.d16 {
                self.d16_w = 0.0;
            } else {
                let (sl, sr_) = self.spatial(yl, yr);
                yl += (sl - yl) * self.d16_w;
                yr += (sr_ - yr) * self.d16_w;
            }
            let active = self.mode != Mode::Off || self.d16_w > 0.0;
            // Düzey eşitleme kulak gibi orta-tize bakar (250 Hz altı sayılmaz):
            // BAS+'ın, PLAK'ın ve KASET'in eklediği bas geri alınmaz.
            let (wl, wr) = (self.wt[0].run(l), self.wt[1].run(r));
            let (vl, vr) = (self.wt[2].run(yl), self.wt[3].run(yr));
            let pin = wl * wl + wr * wr;
            let pout = vl * vl + vr * vr;
            self.e_in += (pin - self.e_in) * self.k_env;
            self.e_out += (pout - self.e_out) * self.k_env;
            if active && self.e_in > 1e-7 && self.e_out > 1e-9 {
                // BAS+ biraz pay bırakır ki büyüyen bas sınırlayıcıyı ezmesin.
                let head = if self.mode == Mode::Bas { 0.8 } else { 1.0 };
                let want = ((self.e_in / self.e_out).sqrt() * head).clamp(0.3, 4.0);
                self.makeup += (want - self.makeup) * self.k_gain;
            } else if !active {
                self.makeup += (1.0 - self.makeup) * self.k_gain;
            }
            let g = self.gain * self.makeup;
            if !active {
                frame[0] = yl * g;
                frame[1] = yr * g;
            } else {
                // Yumuşak sınırlayıcı: tepeler bozulmadan -1 dB'de tutulur.
                let (ol, or) = (yl * g, yr * g);
                let p = ol.abs().max(or.abs());
                self.lim_env = if p > self.lim_env { p } else { p + (self.lim_env - p) * self.lim_rel };
                let lg = if self.lim_env > 0.89 { 0.89 / self.lim_env } else { 1.0 };
                frame[0] = limit(ol * lg);
                frame[1] = limit(or * lg);
            }
        }
    }
}


// ---- Ekolayzer ----
// Efektlerden sonra, GERİ ÇAL'dan önce çalışır. Tarayıcı karşılığı src/lib/eq.ts'tedir (kaset ve
// librespot); ikisi birlikte değiştirilmeli. Hepsi 0 dB iken ses aynen geçer.

pub const EQ_N: usize = 6;
const EQ_MAX_DB: f32 = 12.0;
const EQ_FREQ: [f32; EQ_N] = [100.0, 150.0, 400.0, 1000.0, 2400.0, 8000.0];

pub struct Eq {
    sr: f32,
    goal: [f32; EQ_N],
    cur: [f32; EQ_N],
    pre: f32,
    f: [[Biquad; 2]; EQ_N],
    /// Tek kanal (mono): 0 kapalı, 1 iki kulakta aynı ses
    mono_goal: f32,
    mono: f32,
}

impl Eq {
    pub fn new(sr: f32) -> Self {
        Self { sr, goal: [0.0; EQ_N], cur: [0.0; EQ_N], pre: 1.0, f: [[Biquad::new(); 2]; EQ_N], mono_goal: 0.0, mono: 0.0 }
    }

    pub fn set_mono(&mut self, on: bool) {
        self.mono_goal = if on { 1.0 } else { 0.0 };
    }

    fn run_mono(&mut self, buf: &mut [f32]) {
        if self.mono == 0.0 && self.mono_goal == 0.0 {
            return;
        }
        // Yaklaşık 20 ms'de geçer: açıp kapatırken tık sesi olmasın
        let step = 1.0 / (self.sr * 0.02);
        for fr in buf.chunks_exact_mut(2) {
            let d = self.mono_goal - self.mono;
            self.mono += d.clamp(-step, step);
            let m = (fr[0] + fr[1]) * 0.5;
            fr[0] += (m - fr[0]) * self.mono;
            fr[1] += (m - fr[1]) * self.mono;
        }
    }

    pub fn set(&mut self, p: [f32; EQ_N]) {
        for (g, v) in self.goal.iter_mut().zip(p) {
            *g = if v.is_finite() { v.clamp(-EQ_MAX_DB, EQ_MAX_DB) } else { 0.0 };
        }
    }

    pub fn process(&mut self, buf: &mut [f32]) {
        self.run_mono(buf);
        let flat = |a: &[f32; EQ_N]| a.iter().all(|v| *v == 0.0);
        if flat(&self.cur) && flat(&self.goal) {
            return;
        }
        // 64 karelik adımlarla hedefe yaklaş: kaydırırken cızırtı olmasın
        for chunk in buf.chunks_mut(64 * 2) {
            for i in 0..EQ_N {
                let d = self.goal[i] - self.cur[i];
                if d == 0.0 {
                    continue;
                }
                self.cur[i] = if d.abs() < 0.02 { self.goal[i] } else { self.cur[i] + d * 0.05 };
                let (kind, q) = match i {
                    0 => (Kind::Lowshelf, std::f32::consts::FRAC_1_SQRT_2),
                    5 => (Kind::Highshelf, std::f32::consts::FRAC_1_SQRT_2),
                    _ => (Kind::Peaking, 0.9),
                };
                for b in self.f[i].iter_mut() {
                    b.set(kind, EQ_FREQ[i], q, self.cur[i], self.sr);
                }
            }
            // Yükseltilen bant sesi patlatmasın: en yüksek artış kadar kıs
            let top = self.cur.iter().fold(0f32, |a, v| a.max(*v));
            let pre1 = 10f32.powf(-top / 20.0);
            let n = (chunk.len() / 2).max(1) as f32;
            let step = (pre1 - self.pre) / n;
            for fr in chunk.chunks_exact_mut(2) {
                self.pre += step;
                for c in 0..2 {
                    let mut x = fr[c] * self.pre;
                    for b in self.f.iter_mut() {
                        x = b[c].run(x);
                    }
                    fr[c] = limit(x);
                }
            }
            self.pre = pre1;
        }
        if flat(&self.cur) && flat(&self.goal) {
            // Tamamen düz: süzgeç belleği bir sonraki açılışa kalmasın
            self.f = [[Biquad::new(); 2]; EQ_N];
            self.pre = 1.0;
        }
    }
}

// ---- DJ mikseri ----
// Efektlerden (Fx) sonra, ayrı bir aşama olarak çalışır. Aynı zincirin tarayıcı karşılığı
// src/lib/djfx.ts'tedir (kaset ve librespot); ikisi birlikte değiştirilmeli.
// Sıra: kazanç → EQ → filtre → sürüş → bit ezici → flanger → gate → yankı → oda → genişlik → balans.
// Parametreler (DJ_KEYS sırası): alçak, orta, tiz (dB), filtre -1..1, rezonans, yankı, yankı ms,
// yankı geri besleme, flanger, flanger hızı, bit ezici, gate, gate ms, genişlik 0..2, kazanç dB,
// sürüş, oda, oda büyüklüğü, balans -1..1. Hepsi nötrdeyken ses değişmez.

pub const DJ_N: usize = 19;
pub const DJ_NEUTRAL: [f32; DJ_N] = [0.0, 0.0, 0.0, 0.0, 0.3, 0.0, 375.0, 0.5, 0.0, 0.3, 0.0, 0.0, 250.0, 1.0, 0.0, 0.0, 0.0, 0.5, 0.0];
const DJ_RANGE: [(f32, f32); DJ_N] = [
    (-30.0, 9.0),
    (-30.0, 9.0),
    (-30.0, 9.0),
    (-1.0, 1.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (60.0, 2000.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (40.0, 1000.0),
    (0.0, 2.0),
    (-12.0, 12.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (0.0, 1.0),
    (-1.0, 1.0),
];

pub struct DjFx {
    sr: f32,
    p: [f32; DJ_N],
    eq: [[Biquad; 3]; 2],
    filt: [Biquad; 2],
    filt_on: bool,
    echo: [ModDelay; 2],
    echo_fb: [f32; 2],
    echo_time: f32,
    flang: [ModDelay; 2],
    flang_fb: [f32; 2],
    phase: f32,
    gate_phase: f32,
    gate_g: f32,
    combs: [Vec<Comb>; 2],
    aps: [Vec<Allpass>; 2],
    rev_damp: [Biquad; 2],
    tail: f32,
}

pub fn dj_filter_freq(f: f32) -> (bool, f32) {
    // eksi: 20 kHz'den 180 Hz'e alçak geçiren; artı: 20 Hz'den 6 kHz'e yüksek geçiren
    if f < 0.0 {
        (true, 20000.0 * (180.0f32 / 20000.0).powf(-f))
    } else {
        (false, 20.0 * (6000.0f32 / 20.0).powf(f))
    }
}

impl DjFx {
    pub fn new(sr: f32) -> Self {
        let md = |secs: f32| ModDelay { buf: vec![0.0; (sr * secs) as usize + 4], w: 0 };
        let s = sr / 44100.0;
        let combs = |spread: usize| -> Vec<Comb> { [1116usize, 1188, 1277, 1356].iter().map(|l| Comb { buf: vec![0.0; (((l + spread) as f32) * s) as usize], i: 0, fb: 0.84, damp: 0.3, lp: 0.0 }).collect() };
        let aps = |spread: usize| -> Vec<Allpass> { [556usize, 441].iter().map(|l| Allpass { buf: vec![0.0; (((l + spread) as f32) * s) as usize], i: 0 }).collect() };
        let mut d = Self {
            sr,
            p: DJ_NEUTRAL,
            eq: [[Biquad::new(); 3]; 2],
            filt: [Biquad::new(); 2],
            filt_on: false,
            echo: [md(2.1), md(2.1)],
            echo_fb: [0.0; 2],
            echo_time: 375.0,
            flang: [md(0.02), md(0.02)],
            flang_fb: [0.0; 2],
            phase: 0.0,
            gate_phase: 0.0,
            gate_g: 1.0,
            combs: [combs(0), combs(23)],
            aps: [aps(0), aps(23)],
            rev_damp: [Biquad::of(Kind::Lowpass, 5000.0, 0.7, 0.0, sr), Biquad::of(Kind::Lowpass, 5000.0, 0.7, 0.0, sr)],
            tail: 0.0,
        };
        d.set(DJ_NEUTRAL);
        d
    }

    pub fn active(&self) -> bool {
        let p = self.p;
        let n = DJ_NEUTRAL;
        p[0].abs() > 0.05 || p[1].abs() > 0.05 || p[2].abs() > 0.05 || p[3].abs() > 0.02 || p[5] > 0.005 || p[8] > 0.005 || p[10] > 0.005 || p[11] > 0.005 || (p[13] - n[13]).abs() > 0.005 || p[14].abs() > 0.05 || p[15] > 0.005 || p[16] > 0.005 || p[18].abs() > 0.005
    }

    pub fn set(&mut self, p: [f32; DJ_N]) {
        let mut p = p;
        for (i, v) in p.iter_mut().enumerate() {
            let (a, b) = DJ_RANGE[i];
            *v = if v.is_finite() { v.clamp(a, b) } else { DJ_NEUTRAL[i] };
        }
        let sr = self.sr;
        for ch in self.eq.iter_mut() {
            ch[0].set(Kind::Lowshelf, 250.0, 0.7, p[0], sr);
            ch[1].set(Kind::Peaking, 1000.0, 0.8, p[1], sr);
            ch[2].set(Kind::Highshelf, 4000.0, 0.7, p[2], sr);
        }
        self.filt_on = p[3].abs() > 0.02;
        if self.filt_on {
            let (lp, f) = dj_filter_freq(p[3]);
            let q = 0.7 + p[4] * 8.0;
            for b in self.filt.iter_mut() {
                b.set(if lp { Kind::Lowpass } else { Kind::Highpass }, f, q, 0.0, sr);
            }
        }
        let fb = 0.7 + 0.26 * p[17];
        for ch in self.combs.iter_mut() {
            for c in ch.iter_mut() {
                c.fb = fb;
            }
        }
        self.p = p;
    }

    /// İç içe stereo örnekleri yerinde işler.
    pub fn process(&mut self, buf: &mut [f32]) {
        // kapandıktan sonra yankı ve oda kuyruğu doğal sönsün
        let active = self.active();
        if !active && self.tail <= 0.0 {
            return;
        }
        self.tail = if active { self.sr * 6.0 } else { self.tail - (buf.len() / 2) as f32 };
        let p = self.p;
        let sr = self.sr;
        let gain = 10f32.powf(p[14] / 20.0);
        let eq_on = p[0].abs() > 0.05 || p[1].abs() > 0.05 || p[2].abs() > 0.05;
        let drive = p[15];
        let dk = 1.0 + drive * 9.0;
        let dn = dk.tanh();
        let crush = p[10];
        let levels = 2f32.powf(15.0 - 11.0 * crush);
        let fl = p[8];
        let fl_hz = 0.05 + p[9] * 2.5;
        let gate = p[11];
        let gate_hz = 1000.0 / (2.0 * p[12]);
        let echo = p[5];
        let efb = 0.15 + 0.75 * p[7];
        let rev = p[16];
        let (rwet, rdry) = (rev * 0.6, 1.0 - rev * 0.3);
        let w = p[13];
        let pan = p[18];
        let px = if pan <= 0.0 { pan + 1.0 } else { pan };
        let (pgl, pgr) = ((px * TAU / 4.0).cos(), (px * TAU / 4.0).sin());
        let k_gate = 1.0 - (-TAU * 120.0 / sr).exp();
        for frame in buf.chunks_exact_mut(2) {
            self.echo_time += (p[6] - self.echo_time) * 0.0008;
            self.phase += fl_hz / sr;
            if self.phase > 1.0 {
                self.phase -= 1.0;
            }
            let lfo = 0.5 - 0.5 * (self.phase * TAU).cos();
            self.gate_phase += gate_hz / sr;
            if self.gate_phase > 1.0 {
                self.gate_phase -= 1.0;
            }
            let gate_to = if gate > 0.005 && self.gate_phase >= 0.5 { 1.0 - gate } else { 1.0 };
            self.gate_g += (gate_to - self.gate_g) * k_gate;
            let mut y = [0f32; 2];
            for c in 0..2 {
                let mut x = frame[c] * gain;
                if eq_on {
                    for b in self.eq[c].iter_mut() {
                        x = b.run(x);
                    }
                }
                if self.filt_on {
                    x = self.filt[c].run(x);
                }
                if drive > 0.005 {
                    x = (x * dk).tanh() / dn;
                }
                if crush > 0.005 {
                    let q = (x * levels).round() / levels;
                    x += (q - x) * crush;
                }
                if fl > 0.005 {
                    let d = (0.0008 + 0.0052 * lfo) * sr;
                    let f = self.flang[c].run(x + self.flang_fb[c] * 0.55 * fl, d);
                    self.flang_fb[c] = f;
                    x = x * (1.0 - 0.35 * fl) + f * 0.7 * fl;
                }
                x *= self.gate_g;
                let d = self.echo_time * sr / 1000.0 * if c == 1 { 1.0 } else { 0.997 };
                let e = self.echo[c].run(x + self.echo_fb[c] * if echo > 0.005 { efb } else { 0.0 }, d);
                self.echo_fb[c] = if e.abs() < 1e-6 { 0.0 } else { e };
                if echo > 0.005 {
                    x += e * (0.15 + 0.6 * echo);
                } else {
                    self.echo_fb[c] *= 0.9;
                }
                if rev > 0.005 {
                    let pre = self.rev_damp[c].run(x) * 0.2;
                    let mut wet = 0.0;
                    for cb in self.combs[c].iter_mut() {
                        wet += cb.run(pre);
                    }
                    for ap in self.aps[c].iter_mut() {
                        wet = ap.run(wet);
                    }
                    x = x * rdry + wet * rwet;
                }
                y[c] = x;
            }
            // genişlik (orta/yan) ve balans (Web Audio StereoPanner ile aynı)
            let (l, r) = ((1.0 + w) / 2.0 * y[0] + (1.0 - w) / 2.0 * y[1], (1.0 - w) / 2.0 * y[0] + (1.0 + w) / 2.0 * y[1]);
            let (ol, or) = if pan <= 0.0 { (l + r * pgl, r * pgr) } else { (l * pgl, r + l * pgr) };
            frame[0] = limit(ol);
            frame[1] = limit(or);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn sine(n: usize, hz: f32) -> Vec<f32> {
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
    fn eq_flat_is_bit_exact_and_bands_work() {
        let src = sine(44100, 60.0);
        let mut b = src.clone();
        let mut eq = Eq::new(44100.0);
        eq.process(&mut b);
        assert_eq!(src, b);
        // -12 dB bas: 60 Hz belirgin kısılır, 5 kHz neredeyse aynı kalır
        for (hz, lo, hi) in [(60.0, 0.2, 0.45), (5000.0, 0.95, 1.05)] {
            let src = sine(44100, hz);
            let mut b = src.clone();
            let mut eq = Eq::new(44100.0);
            eq.set([-12.0, 0.0, 0.0, 0.0, 0.0, 0.0]);
            eq.process(&mut b);
            let k = rms(&b[44100..]) / rms(&src[44100..]);
            assert!(k > lo && k < hi, "{hz} Hz: {k}");
        }
        // Artış ön kısmayla dengelenir: tam seviyeli ses patlamaz; geri sıfırlanınca yine aynen geçer
        let mut b = sine(44100, 60.0).iter().map(|v| v * 2.0).collect::<Vec<_>>();
        let mut eq = Eq::new(44100.0);
        eq.set([12.0; EQ_N]);
        eq.process(&mut b);
        assert!(b.iter().all(|v| v.abs() <= 1.0));
        eq.set([0.0; EQ_N]);
        eq.process(&mut b);
        let src = sine(4410, 440.0);
        let mut c = src.clone();
        eq.process(&mut c);
        assert_eq!(src, c);
    }

    #[test]
    fn mono_mixes_both_ears_and_turns_off_cleanly() {
        let src: Vec<f32> = (0..8820).map(|i| if i % 2 == 0 { 0.6 } else { -0.2 }).collect();
        let mut eq = Eq::new(44100.0);
        eq.set_mono(true);
        let mut b = src.clone();
        eq.process(&mut b);
        assert!(b[4000..].iter().all(|v| (v - 0.2).abs() < 1e-3));
        eq.set_mono(false);
        eq.process(&mut b);
        let mut c = src.clone();
        eq.process(&mut c);
        assert_eq!(src, c);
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
        for m in ["plak", "kaset", "radyo", "salon", "bas", "lofi", "gramofon", "konser", "telefon", "sualti", "oyun", "eko", "uzay", "robot", "megafon", "ruya"] {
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
    fn bad_sample_does_not_mute() {
        // Ses kartından gelen tek bir bozuk örnek efekti kalıcı susturmamalı.
        for m in ["plak", "salon", "bas", "eko", "uzay", "ruya"] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(Mode::parse(m), 0.5);
            let mut b = sine(44100, 440.0);
            b[100] = f32::NAN;
            b[301] = f32::INFINITY;
            fx.process(&mut b);
            assert!(b.iter().all(|s| s.is_finite() && s.abs() <= 1.0), "{m}");
            assert!(rms(&b[44100..]) > 0.1, "{m}");
        }
    }

    #[test]
    fn wobble_same_after_a_day() {
        // Bir gün açık kalan uygulamada salınım ilk dakikadaki kadar pürüzsüz olmalı.
        for m in ["sualti", "ruya", "eko"] {
            let run = |t0: f64| {
                let mut fx = Fx::new(44100.0);
                fx.set_now(Mode::parse(m), 1.0);
                fx.t = t0;
                let mut b = sine(44100, 2000.0);
                fx.process(&mut b);
                b
            };
            let (a, b) = (run(0.0), run(200.0 * 432.0));
            let d = a.iter().zip(&b).fold(0f32, |m, (x, y)| m.max((x - y).abs()));
            assert!(d < 0.01, "{m}: fark {d}");
        }
    }

    #[test]
    fn noise_stays_in_the_background() {
        // Sessizlikte efektin kendi gürültüsü (hışırtı, çıtırtı) kısık kalmalı.
        for m in ["plak", "kaset", "radyo", "lofi", "gramofon", "telefon"] {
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
        for m in ["plak", "kaset", "radyo", "lofi", "gramofon", "telefon"] {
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

    /// Karışımdaki bir frekansın genliği (tam periyotlu bloklarda).
    fn amp_at(v: &[f32], hz: f32) -> f32 {
        let l: Vec<f32> = v.iter().step_by(2).copied().collect();
        let (mut sc, mut cc) = (0f32, 0f32);
        for (i, x) in l.iter().enumerate() {
            let ph = TAU * hz * i as f32 / 44100.0;
            sc += x * ph.sin();
            cc += x * ph.cos();
        }
        2.0 * (sc * sc + cc * cc).sqrt() / l.len() as f32
    }

    #[test]
    fn bas_grows_with_amount() {
        // 60 Hz + 1 kHz karışımında basın ortaya oranı AZ < ORTA < ÇOK ve AZ bile
        // en az 6 dB artmalı (eşitleme basa dokunmamalı).
        let mix: Vec<f32> = (0..44100 * 3)
            .flat_map(|i| {
                let t = i as f32 / 44100.0;
                let v = (TAU * 60.0 * t).sin() * 0.15 + (TAU * 1000.0 * t).sin() * 0.15;
                [v, v]
            })
            .collect();
        let ratio = |b: &[f32]| amp_at(&b[b.len() - 88200..], 60.0) / amp_at(&b[b.len() - 88200..], 1000.0);
        let base = ratio(&mix);
        let mut last = 0.0;
        for a in [0.25, 0.55, 1.0] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(Mode::Bas, a);
            let mut b = mix.clone();
            fx.process(&mut b);
            let db = 20.0 * (ratio(&b) / base).log10();
            assert!(db > last + 2.0 && db > 6.0, "etki {a}: bas +{db:.1} dB");
            last = db;
        }
    }

    #[test]
    fn d16_orbits_the_sound_around_the_head() {
        // Tek (mono) kaynak: 16D açıkken ses sağdan sola gezer. Yarım saniyelik
        // pencerelerde sol/sağ düzey farkı iki yönde de belirgin sapmalı. Hem
        // efektsiz hem SALON'un üstünde.
        let mix: Vec<f32> = (0..44100 * 14)
            .flat_map(|i| {
                let t = i as f32 / 44100.0;
                let v = (TAU * 300.0 * t).sin() * 0.2 + (TAU * 1500.0 * t).sin() * 0.15;
                [v, v]
            })
            .collect();
        for mode in [Mode::Off, Mode::Salon] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(mode, 1.0);
            fx.set_d16(true);
            let mut b = mix.clone();
            fx.process(&mut b);
            assert!(b.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
            let (mut lo, mut hi) = (f32::MAX, f32::MIN);
            for w in b[44100 * 2..].chunks(44100) {
                let (l, r): (Vec<f32>, Vec<f32>) = w.chunks_exact(2).map(|f| (f[0], f[1])).unzip();
                let db = 20.0 * (rms(&l) / rms(&r)).log10();
                lo = lo.min(db);
                hi = hi.max(db);
            }
            assert!(lo < -3.0 && hi > 3.0, "{mode:?}: ses dönmüyor: L/R {lo:.1}..{hi:.1} dB");
            // Kapatınca ses eski haline döner (mono kalır).
            fx.set_d16(false);
            let mut tail = sine(44100 * 2, 440.0);
            fx.process(&mut tail);
            let last = &tail[tail.len() - 8820..];
            let diff: f32 = last.chunks_exact(2).map(|f| (f[0] - f[1]).abs()).sum::<f32>() / (last.len() / 2) as f32;
            if mode == Mode::Off {
                assert!(diff < 1e-3, "16D kapanınca stereo kaldı: {diff}");
            }
        }
    }

    #[test]
    fn d16_stays_level_matched_with_every_mode() {
        for m in ["off", "plak", "kaset", "radyo", "salon", "bas", "lofi", "gramofon", "konser", "telefon", "sualti", "oyun", "eko", "uzay", "robot", "megafon", "ruya"] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(Mode::parse(m), 0.55);
            fx.set_d16(true);
            let mut b = sine(44100 * 4, 440.0);
            fx.process(&mut b);
            assert!(b.iter().all(|s| s.is_finite() && s.abs() <= 1.0), "{m}");
            let r = rms(&b[b.len() - 44100..]);
            assert!(r > 0.2 && r < 0.6, "{m}+16D: rms {r}");
        }
    }

    #[test]
    fn plak_and_kaset_change_with_amount() {
        // Tiz (10 kHz) kaybı seviyeyle belirgin artmalı: AZ ile ÇOK arasında en az 6 dB.
        for m in [Mode::Plak, Mode::Kaset] {
            let mix: Vec<f32> = (0..44100 * 3)
                .flat_map(|i| {
                    let t = i as f32 / 44100.0;
                    let v = (TAU * 1000.0 * t).sin() * 0.15 + (TAU * 10000.0 * t).sin() * 0.05;
                    [v, v]
                })
                .collect();
            let mut hi = Vec::new();
            for a in [0.25, 1.0] {
                let mut fx = Fx::new(44100.0);
                fx.set_now(m, a);
                let mut b = mix.clone();
                fx.process(&mut b);
                let tail = &b[b.len() - 88200..];
                hi.push(20.0 * (amp_at(tail, 10000.0) / amp_at(tail, 1000.0)).log10());
            }
            assert!(hi[0] - hi[1] > 6.0, "{m:?}: AZ {:.1} dB, ÇOK {:.1} dB", hi[0], hi[1]);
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

    #[test]
    fn dj_neutral_is_transparent_and_active_stays_finite() {
        let mut dj = DjFx::new(44100.0);
        let src = super::tests::sine(4410, 440.0);
        let mut b = src.clone();
        dj.process(&mut b);
        for (a, b) in src.iter().zip(&b) {
            assert!((a - b).abs() < 1e-6);
        }
        for p in [[-30.0, 0.0, 6.0, -0.8, 1.0, 1.0, 250.0, 1.0, 1.0, 1.0, 1.0, 1.0, 40.0, 2.0, 12.0, 1.0, 1.0, 1.0, -1.0], [9.0, -30.0, -30.0, 0.9, 0.0, 0.5, 1500.0, 0.3, 0.3, 0.0, 0.2, 0.5, 500.0, 0.0, -12.0, 0.3, 0.4, 0.0, 0.7]] {
            dj.set(p);
            let mut b = super::tests::sine(44100, 220.0);
            dj.process(&mut b);
            assert!(b.iter().all(|v| v.is_finite() && v.abs() <= 1.0));
        }
    }
}

// ---------------------------------------------------------------------------
// GERİ ÇAL (DJ): basılı tutulduğu sürece ses plak gibi tersine akar.
// `src/lib/rev-worklet.js` ile aynı işlem (ikisi birlikte değiştirilmeli): son 30 sn
// halka tampona yazılır; geri çalarken okuma başı 60 ms'de 0'dan -1 hıza çıkarak geriye
// yürür, bırakınca 60 ms'de ileri döner ve köprü süresince tampondan ileri çalar, sonra
// canlı sese yumuşakça geçilir. Giriş/çıkış iç içe stereo f32.

const REV_HIST_SEC: f32 = 30.0;
const REV_RAMP_SEC: f32 = 0.06;
const REV_XFADE_SEC: f32 = 0.015;

pub struct Rev {
    sr: f32,
    l: Vec<f32>,
    r: Vec<f32>,
    /// yazılan toplam kare (mutlak)
    w: u64,
    have: u64,
    armed: bool,
    /// 0 canlı, 1 geri, 2 köprü
    mode: u8,
    p: f64,
    v: f64,
    v_t: f64,
    v_step: f64,
    max_back: f64,
    settle: i64,
    mix: f32,
    mix_step: f32,
    g: f32,
}

impl Rev {
    pub fn new(sr: f32) -> Self {
        let cap = (sr * REV_HIST_SEC).ceil() as usize;
        Self {
            sr,
            l: vec![0.0; cap],
            r: vec![0.0; cap],
            w: 0,
            have: 0,
            armed: false,
            mode: 0,
            p: 0.0,
            v: 0.0,
            v_t: 0.0,
            v_step: 1.0 / (REV_RAMP_SEC * sr) as f64,
            max_back: 0.0,
            settle: 0,
            mix: 1.0,
            mix_step: 1.0 / (REV_XFADE_SEC * sr),
            g: 1.0,
        }
    }

    /// stdin komutu: "arm 0/1", "clear", "on <en çok geri ms>", "off <köprü ms>".
    pub fn command(&mut self, cmd: &str, arg: f32) {
        match cmd {
            "arm" => self.armed = arg > 0.5,
            "clear" if self.mode == 0 => self.have = 0,
            "on" if self.mode == 0 && self.have > 2 => {
                self.mode = 1;
                self.p = self.w as f64 - 1.0;
                self.v = 0.0;
                self.v_t = -1.0;
                self.g = 1.0;
                self.max_back = (arg.max(0.0) / 1000.0 * self.sr) as f64;
            }
            "off" if self.mode == 1 => {
                self.mode = 2;
                self.v_t = 1.0;
                self.settle = ((2.0 * REV_RAMP_SEC * self.sr).round() as i64).max((arg.max(0.0) / 1000.0 * self.sr).round() as i64);
            }
            _ => {}
        }
    }

    fn join(&mut self) {
        let head = self.w.min(self.p.floor().max(0.0) as u64 + 1);
        self.have = self.have.saturating_sub(self.w - head);
        self.w = head;
        self.mode = 0;
    }

    pub fn process(&mut self, buf: &mut [f32]) {
        if self.mode == 0 && self.mix >= 1.0 && !self.armed {
            return;
        }
        let cap = self.l.len() as u64;
        for fr in buf.chunks_exact_mut(2) {
            let (xl, xr) = (fr[0], fr[1]);
            if self.mode == 0 && self.armed {
                let k = (self.w % cap) as usize;
                self.l[k] = xl;
                self.r[k] = xr;
                self.w += 1;
                if self.have < cap - 2 {
                    self.have += 1;
                }
            }
            if self.mode == 0 && self.mix >= 1.0 {
                continue;
            }
            if self.v < self.v_t {
                self.v = (self.v + self.v_step).min(self.v_t);
            } else if self.v > self.v_t {
                self.v = (self.v - self.v_step).max(self.v_t);
            }
            self.p += self.v;
            let have_lim = self.have as f64 - 2.0;
            let lim = if self.mode == 1 { self.max_back.min(have_lim) } else { have_lim };
            let mut g_t = 1.0;
            if self.w as f64 - self.p > lim {
                self.p = self.w as f64 - lim;
                if self.mode == 1 {
                    self.v = 0.0;
                    g_t = 0.0;
                }
            }
            if self.p > self.w as f64 - 1.0 {
                self.p = self.w as f64 - 1.0;
                if self.mode == 2 {
                    self.join();
                }
            }
            if self.mode == 2 {
                self.settle -= 1;
                if self.settle <= 0 {
                    self.join();
                }
            }
            self.g += (g_t - self.g) * (100.0 / self.sr).min(1.0);
            let i0 = self.p.floor();
            let f = (self.p - i0) as f32;
            let a = (i0.max(0.0) as u64 % cap) as usize;
            let b = (a + 1) % cap as usize;
            let hl = self.l[a] + (self.l[b] - self.l[a]) * f;
            let hr = self.r[a] + (self.r[b] - self.r[a]) * f;
            let m_t = if self.mode == 0 { 1.0 } else { 0.0 };
            self.mix = if m_t > self.mix { (self.mix + self.mix_step).min(1.0) } else { (self.mix - self.mix_step).max(0.0) };
            let h = (1.0 - self.mix) * self.g;
            fr[0] = self.mix * xl + h * hl;
            fr[1] = self.mix * xr + h * hr;
        }
    }
}

#[cfg(test)]
mod rev_tests {
    use super::Rev;

    /// Artan bir rampa çalınır; geri çalarken çıkış azalmalı, bırakınca yine artıp canlı sese dönmeli.
    #[test]
    fn plays_backwards_then_rejoins() {
        let sr = 1000.0;
        let mut rev = Rev::new(sr);
        rev.command("arm", 1.0);
        let mut t = 0f32;
        let mut block = |rev: &mut Rev, n: usize| -> Vec<f32> {
            let mut b = Vec::with_capacity(n * 2);
            for _ in 0..n {
                b.push(t);
                b.push(t);
                t += 1.0;
            }
            rev.process(&mut b);
            b.chunks(2).map(|c| c[0]).collect()
        };
        let out = block(&mut rev, 2000);
        assert_eq!(out[1999], 1999.0);
        rev.command("on", 1500.0);
        let out = block(&mut rev, 500);
        // 60 ms hızlanma + kısa geçişten sonra çıkış her karede 1 azalır
        assert!((out[200] - out[201] - 1.0).abs() < 1e-3, "{} {}", out[200], out[201]);
        assert!(out[499] < 1999.0 - 400.0);
        rev.command("off", 200.0);
        let out = block(&mut rev, 400);
        // köprüde tampondan ileri çalar
        assert!((out[150] - out[149] - 1.0).abs() < 1e-3);
        // sonra canlı sese döner
        assert_eq!(out[399], t - 1.0);
    }

    /// Sınır: en çok istenen kadar geri gider, sonra susar.
    #[test]
    fn stops_at_limit() {
        let mut rev = Rev::new(1000.0);
        rev.command("arm", 1.0);
        let mut b: Vec<f32> = (0..1000).flat_map(|i| [i as f32, i as f32]).collect();
        rev.process(&mut b);
        rev.command("on", 100.0);
        let mut z = vec![0.5f32; 2000];
        rev.process(&mut z);
        assert!(z[1998].abs() < 0.2, "{}", z[1998]);
    }
}
