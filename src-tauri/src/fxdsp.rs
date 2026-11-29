//! Ses efektleri (PLAK, KASET, RADYO, SALON, BAS+, LO-FI), Rust'ta.
//!
//! `src/lib/fx-worklet.js` ile aynı işlemi yapar; Soloist sesi arayüzden değil,
//! doğrudan yardımcı süreçte işlenip hoparlöre verildiği için burada da gerekir.
//! Her efekt otomatik ses düzeyi eşitlemeyle çalışır. Giriş/çıkış iç içe stereo f32.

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
    Peaking,
    Lowshelf,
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
    // RBJ Audio EQ Cookbook
    fn set(&mut self, kind: Kind, freq: f32, q: f32, gain_db: f32, sr: f32) {
        let w = TAU * freq.min(sr * 0.45) / sr;
        let (cs, sn) = (w.cos(), w.sin());
        let alpha = sn / (2.0 * q);
        let a = 10f32.powf(gain_db / 40.0);
        let (b0, b1, b2, a0, a1, a2) = match kind {
            Kind::Lowpass => ((1.0 - cs) / 2.0, 1.0 - cs, (1.0 - cs) / 2.0, 1.0 + alpha, -2.0 * cs, 1.0 - alpha),
            Kind::Highpass => ((1.0 + cs) / 2.0, -(1.0 + cs), (1.0 + cs) / 2.0, 1.0 + alpha, -2.0 * cs, 1.0 - alpha),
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

fn chain3(f: &mut [Biquad; 4], x: f32) -> f32 {
    let y = f[0].run(x);
    let y = f[1].run(y);
    f[2].run(y)
}

fn soft_clip(x: f32) -> f32 {
    if x > 1.5 {
        1.0
    } else if x < -1.5 {
        -1.0
    } else {
        x - x * x * x / 6.75
    }
}

fn limit(x: f32) -> f32 {
    if x.abs() <= 0.95 {
        x
    } else {
        x.signum() * (0.95 + 0.05 * ((x.abs() - 0.95) / 0.05).tanh())
    }
}

struct Channel {
    f: [Biquad; 4],
    delay: ModDelay,
    combs: Vec<Comb>,
    aps: Vec<Allpass>,
    crackle: f32,
    hold: u32,
    held: f32,
}

impl Channel {
    fn new(sr: f32, seed: usize) -> Self {
        let s = sr / 44100.0;
        let spread = seed * 23;
        Self {
            f: [Biquad::new(); 4],
            delay: ModDelay { buf: vec![0.0; (sr * 0.05).ceil() as usize], w: 0 },
            combs: [1116usize, 1188, 1277, 1356]
                .iter()
                .map(|l| Comb { buf: vec![0.0; (((l + spread) as f32) * s) as usize], i: 0, fb: 0.8, damp: 0.25, lp: 0.0 })
                .collect(),
            aps: [556usize, 441].iter().map(|l| Allpass { buf: vec![0.0; (((l + spread) as f32) * s) as usize], i: 0 }).collect(),
            crackle: 0.0,
            hold: 0,
            held: 0.0,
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
    rng: u32,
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
            rng: 0x1234_5678,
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

    fn random(&mut self) -> f32 {
        // xorshift32, 0..1
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        (x >> 8) as f32 / (1u32 << 24) as f32
    }

    /// Etki: AZ bile duyulsun diye 0..1 miktar 0,35..1 aralığına çekilir.
    fn strength(&self) -> f32 {
        0.35 + 0.65 * self.amount
    }

    fn configure(&mut self) {
        let (a, sr, mode) = (self.strength(), self.sr, self.mode);
        for c in self.ch.iter_mut() {
            let f = &mut c.f;
            use Kind::*;
            match mode {
                Mode::Plak => {
                    f[0].set(Highpass, 35.0, 0.7, 0.0, sr);
                    f[1].set(Lowpass, 9500.0 - 5500.0 * a, 0.7, 0.0, sr);
                    f[2].set(Peaking, 180.0, 0.9, 3.0 + 3.0 * a, sr);
                    f[3].set(None, 0.0, 1.0, 0.0, sr);
                }
                Mode::Kaset => {
                    f[0].set(Highpass, 45.0, 0.7, 0.0, sr);
                    f[1].set(Lowpass, 8500.0 - 4500.0 * a, 0.6, 0.0, sr);
                    f[2].set(Peaking, 120.0, 0.8, 3.0 + 3.0 * a, sr);
                    f[3].set(Highpass, 5000.0, 0.7, 0.0, sr);
                }
                Mode::Radyo => {
                    f[0].set(Highpass, 400.0 + 300.0 * a, 0.8, 0.0, sr);
                    f[1].set(Lowpass, 3400.0 - 1000.0 * a, 0.9, 0.0, sr);
                    f[2].set(Peaking, 1600.0, 1.2, 4.0 + 3.0 * a, sr);
                    f[3].set(Highpass, 2000.0, 0.7, 0.0, sr);
                }
                Mode::Salon => {
                    f[0].set(Highpass, 120.0, 0.7, 0.0, sr);
                    f[1].set(Lowpass, 7000.0, 0.7, 0.0, sr);
                    f[2].set(None, 0.0, 1.0, 0.0, sr);
                    f[3].set(None, 0.0, 1.0, 0.0, sr);
                    for cb in c.combs.iter_mut() {
                        cb.fb = 0.76 + 0.14 * a;
                        cb.damp = 0.3;
                    }
                }
                Mode::Bas => {
                    f[0].set(Lowshelf, 100.0, 0.8, 6.0 + 9.0 * a, sr);
                    f[1].set(Peaking, 55.0, 1.0, 3.0 + 5.0 * a, sr);
                    f[2].set(Peaking, 350.0, 1.0, -1.0 - 2.0 * a, sr);
                    f[3].set(None, 0.0, 1.0, 0.0, sr);
                }
                Mode::Lofi => {
                    f[0].set(Highpass, 90.0, 0.7, 0.0, sr);
                    f[1].set(Lowpass, 4400.0 - 2000.0 * a, 0.7, 0.0, sr);
                    f[2].set(Peaking, 900.0, 0.8, 2.0, sr);
                    f[3].set(Highpass, 4000.0, 0.7, 0.0, sr);
                }
                Mode::Off => {
                    for b in f.iter_mut() {
                        b.set(None, 0.0, 1.0, 0.0, sr);
                    }
                }
            }
        }
    }

    /// İç içe stereo örnekleri yerinde işler.
    pub fn process(&mut self, buf: &mut [f32]) {
        let (sr, a) = (self.sr, self.strength());
        for frame in buf.chunks_exact_mut(2) {
            self.gain += (self.target - self.gain) * 0.0025;
            if self.target == 0.0 && self.gain < 0.002 {
                self.mode = self.next;
                self.configure();
                self.target = 1.0;
            }
            self.t += 1.0 / sr as f64;
            let t = self.t as f32;
            let (mut pin, mut pout) = (0f32, 0f32);
            for c in 0..2 {
                let x = frame[c];
                pin += x * x;
                let mut y = x;
                match self.mode {
                    Mode::Plak => {
                        let r1 = self.random();
                        let r2 = self.random();
                        let r3 = self.random();
                        let ch = &mut self.ch[c];
                        let wow = (0.8 + 0.9 * a) * 0.001 * sr * (0.5 + 0.5 * (TAU * 0.55 * t).sin());
                        y = ch.delay.run(y, 0.004 * sr + wow);
                        y = chain3(&mut ch.f, y);
                        if r1 < 0.00012 + 0.0005 * a {
                            ch.crackle = (r2 - 0.5) * (0.2 + 0.4 * a);
                        }
                        ch.crackle *= 0.86;
                        y += ch.crackle + (r3 - 0.5) * 0.006 * a;
                    }
                    Mode::Kaset => {
                        let r = self.random();
                        let ch = &mut self.ch[c];
                        let wow = 0.0018 * sr * (0.6 + a) * (0.5 + 0.5 * (TAU * 0.7 * t).sin()) + 0.00012 * sr * a * (TAU * 7.3 * t).sin();
                        y = ch.delay.run(y, 0.005 * sr + wow);
                        let drive = 1.2 + 2.0 * a;
                        y = (y * drive).tanh() / drive.tanh();
                        y = chain3(&mut ch.f, y);
                        y += ch.f[3].run((r - 0.5) * 0.04 * a);
                    }
                    Mode::Radyo => {
                        let r = self.random();
                        let ch = &mut self.ch[c];
                        y = chain3(&mut ch.f, y);
                        let drive = 1.5 + 2.5 * a;
                        y = (y * drive).tanh() / drive.tanh();
                        y *= 1.0 - 0.08 * a * (0.5 + 0.5 * (TAU * 0.3 * t).sin());
                        y += ch.f[3].run((r - 0.5) * 0.03 * a);
                    }
                    Mode::Salon => {
                        let ch = &mut self.ch[c];
                        let p0 = ch.f[0].run(y);
                        let pre = ch.f[1].run(p0) * 0.2;
                        let mut wet = 0.0;
                        for cb in ch.combs.iter_mut() {
                            wet += cb.run(pre);
                        }
                        for ap in ch.aps.iter_mut() {
                            wet = ap.run(wet);
                        }
                        let mix = 0.25 + 0.4 * a;
                        y = y * (1.0 - mix * 0.5) + wet * mix;
                    }
                    Mode::Bas => {
                        let ch = &mut self.ch[c];
                        y = chain3(&mut ch.f, y * (0.55 - 0.2 * a));
                        y = soft_clip(y);
                    }
                    Mode::Lofi => {
                        let r = self.random();
                        let ch = &mut self.ch[c];
                        let wow = 0.0018 * sr * (0.5 + 0.5 * (TAU * 0.45 * t).sin());
                        y = ch.delay.run(y, 0.006 * sr + wow);
                        let hold = (1.0 + 3.0 * a).round().max(1.0) as u32;
                        if ch.hold % hold == 0 {
                            ch.held = y;
                        }
                        ch.hold = ch.hold.wrapping_add(1);
                        y = ch.held;
                        let steps = 2f32.powi(12 - (4.0 * a).round() as i32);
                        y = (y * steps).round() / steps;
                        y = chain3(&mut ch.f, y);
                        y += ch.f[3].run((r - 0.5) * 0.02 * a);
                    }
                    Mode::Off => {}
                }
                pout += y * y;
                frame[c] = y;
            }
            self.e_in += (pin - self.e_in) * self.k_env;
            self.e_out += (pout - self.e_out) * self.k_env;
            if self.mode != Mode::Off && self.e_in > 1e-7 && self.e_out > 1e-9 {
                let want = (self.e_in / self.e_out).sqrt().clamp(0.3, 3.0);
                self.makeup += (want - self.makeup) * self.k_gain;
            } else if self.mode == Mode::Off {
                self.makeup += (1.0 - self.makeup) * self.k_gain;
            }
            let g = self.gain * self.makeup;
            for s in frame.iter_mut() {
                *s = if self.mode == Mode::Off { *s * g } else { limit(*s * g) };
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(n: usize) -> Vec<f32> {
        (0..n).flat_map(|i| {
            let v = (i as f32 / 44100.0 * 440.0 * TAU).sin() * 0.5;
            [v, v]
        }).collect()
    }

    #[test]
    fn off_is_transparent() {
        let mut fx = Fx::new(44100.0);
        let src = sine(4410);
        let mut b = src.clone();
        fx.process(&mut b);
        for (a, b) in src.iter().zip(&b) {
            assert!((a - b).abs() < 1e-6);
        }
    }

    #[test]
    fn every_mode_stays_finite_and_level_matched() {
        for m in ["plak", "kaset", "radyo", "salon", "bas", "lofi"] {
            let mut fx = Fx::new(44100.0);
            fx.set_now(Mode::parse(m), 0.5);
            let mut b = sine(44100 * 3);
            fx.process(&mut b);
            assert!(b.iter().all(|s| s.is_finite() && s.abs() <= 1.0), "{m}");
            let tail = &b[b.len() - 44100..];
            let rms = (tail.iter().map(|s| s * s).sum::<f32>() / tail.len() as f32).sqrt();
            // Giriş rms ~0,354; eşitleme sonrası yakın olmalı.
            assert!(rms > 0.15 && rms < 0.7, "{m}: rms {rms}");
        }
    }

    #[test]
    fn mode_change_fades() {
        let mut fx = Fx::new(44100.0);
        fx.set(Mode::Radyo, 0.5);
        let mut b = sine(44100);
        fx.process(&mut b);
        assert_eq!(fx.mode(), Mode::Radyo);
    }
}
