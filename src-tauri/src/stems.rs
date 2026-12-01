//! Parçalar (vokal / davul / bas / diğer müzik): gerçek zamanlı spektral ayırma.
//! src/lib/fx-worklet.js içindeki `Stems` sınıfının karşılığı; birini değiştirirken ötekini de değiştir.
//! Her 512 örnekte 2048'lik pencerenin tayfı çıkarılır; her frekans için toplamı 1 olan dört
//! maske hesaplanır (bas = alt frekanslar, davul = ani/geniş bantlı sesler (HPSS), vokal = ortada,
//! kalıcı ve ses bandında, diğer = kalan). Kapatılan parçaların maskesi çıkarılır. Gecikme 2048 örnek.

const N: usize = 2048;
const HOP: usize = 512;
const B: usize = N / 2 + 1;
const HIST: usize = 7;
const VR: usize = 8;
const TAU: f32 = std::f32::consts::TAU;

/// Kapalı parça bitleri: 1 vokal, 2 davul, 4 bas, 8 diğer.
pub struct Stems {
    pub off: u32,
    w: f32,
    k_w: f32,
    live: bool,
    prime: usize,
    win: Vec<f32>,
    in_l: Vec<f32>,
    in_r: Vec<f32>,
    o_l: Vec<f32>,
    o_r: Vec<f32>,
    pos: usize,
    cnt: usize,
    re: Vec<f32>,
    im: Vec<f32>,
    br: Vec<usize>,
    cs: Vec<f32>,
    sn: Vec<f32>,
    mag: Vec<f32>,
    cen: Vec<f32>,
    gain: Vec<f32>,
    g_prev: Vec<f32>,
    hist: Vec<Vec<f32>>,
    hi: usize,
    bass_m: Vec<f32>,
    voc_b: Vec<f32>,
}

fn median(a: &mut [f32]) -> f32 {
    for i in 1..a.len() {
        let v = a[i];
        let mut j = i;
        while j > 0 && a[j - 1] > v {
            a[j] = a[j - 1];
            j -= 1;
        }
        a[j] = v;
    }
    a[a.len() >> 1]
}

impl Stems {
    pub fn new(sr: f32) -> Self {
        let bits = N.trailing_zeros();
        let br = (0..N).map(|i| (i.reverse_bits() >> (usize::BITS - bits)) as usize).collect();
        let mut bass_m = vec![0.0; B];
        let mut voc_b = vec![0.0; B];
        for k in 0..B {
            let f = k as f32 * sr / N as f32;
            bass_m[k] = if f <= 100.0 { 1.0 } else if f >= 180.0 { 0.0 } else { (180.0 - f) / 80.0 };
            voc_b[k] = if f < 150.0 {
                0.0
            } else if f < 200.0 {
                (f - 150.0) / 50.0
            } else if f <= 6000.0 {
                1.0
            } else if f < 9000.0 {
                (9000.0 - f) / 3000.0
            } else {
                0.0
            };
        }
        Self {
            off: 0,
            w: 0.0,
            k_w: 1.0 / (sr * 0.03),
            live: false,
            prime: 0,
            win: (0..N).map(|i| 0.5 - 0.5 * (TAU * i as f32 / N as f32).cos()).collect(),
            in_l: vec![0.0; N],
            in_r: vec![0.0; N],
            o_l: vec![0.0; N],
            o_r: vec![0.0; N],
            pos: 0,
            cnt: 0,
            re: vec![0.0; N],
            im: vec![0.0; N],
            br,
            cs: (0..N / 2).map(|k| (TAU * k as f32 / N as f32).cos()).collect(),
            sn: (0..N / 2).map(|k| (TAU * k as f32 / N as f32).sin()).collect(),
            mag: vec![0.0; B],
            cen: vec![0.0; B],
            gain: vec![1.0; B],
            g_prev: vec![1.0; B],
            hist: vec![vec![0.0; B]; HIST],
            hi: 0,
            bass_m,
            voc_b,
        }
    }

    /// Kapalı parçalar (bit maskesi).
    pub fn set(&mut self, off: u32) {
        self.off = off & 15;
    }

    pub fn active(&self) -> bool {
        self.live
    }

    fn reset(&mut self) {
        for v in [&mut self.in_l, &mut self.in_r, &mut self.o_l, &mut self.o_r] {
            v.fill(0.0);
        }
        for h in self.hist.iter_mut() {
            h.fill(0.0);
        }
        self.g_prev.fill(1.0);
        self.cnt = 0;
        self.prime = N;
    }

    fn fft(&mut self, inv: bool) {
        let (re, im) = (&mut self.re, &mut self.im);
        for i in 0..N {
            let j = self.br[i];
            if j > i {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut size = 2;
        while size <= N {
            let half = size >> 1;
            let step = N / size;
            let mut i = 0;
            while i < N {
                for j in 0..half {
                    let k = j * step;
                    let wr = self.cs[k];
                    let wi = if inv { self.sn[k] } else { -self.sn[k] };
                    let a = i + j;
                    let b = a + half;
                    let xr = re[b] * wr - im[b] * wi;
                    let xi = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - xr;
                    im[b] = im[a] - xi;
                    re[a] += xr;
                    im[a] += xi;
                }
                i += size;
            }
            size <<= 1;
        }
    }

    fn frame(&mut self) {
        for j in 0..N {
            let i = (self.pos + j) % N;
            self.re[j] = self.in_l[i] * self.win[j];
            self.im[j] = self.in_r[i] * self.win[j];
        }
        self.fft(false);
        let hi = self.hi;
        self.hi = (self.hi + 1) % HIST;
        for k in 0..B {
            // L ve R aynı FFT'den: Z = L + iR
            let m = (N - k) % N;
            let (zr, zi, cr, ci) = (self.re[k], self.im[k], self.re[m], -self.im[m]);
            let (lr, li) = ((zr + cr) * 0.5, (zi + ci) * 0.5);
            let (rr, ri) = ((zi - ci) * 0.5, -(zr - cr) * 0.5);
            let p = lr * lr + li * li + rr * rr + ri * ri;
            let mg = p.sqrt();
            self.mag[k] = mg;
            self.hist[hi][k] = mg;
            let cross = 2.0 * (lr * rr + li * ri) / (p + 1e-12);
            self.cen[k] = ((cross - 0.6) / 0.35).clamp(0.0, 1.0);
        }
        let off = self.off;
        let mut tv = [0.0f32; 2 * VR + 1];
        let mut th = [0.0f32; HIST];
        for k in 0..B {
            let lo = k.saturating_sub(VR);
            let hi_k = (k + VR).min(B - 1);
            let n = hi_k - lo + 1;
            tv[..n].copy_from_slice(&self.mag[lo..=hi_k]);
            let v = median(&mut tv[..n]);
            for q in 0..HIST {
                th[q] = self.hist[q][k];
            }
            let h = median(&mut th);
            let p = v * v / (v * v + h * h + 1e-12);
            let mb = self.bass_m[k];
            let pd = p * (1.0 - 0.4 * mb);
            let m_bass = mb * (1.0 - pd);
            let m_drum = pd;
            let rest = 1.0 - m_bass - m_drum;
            let m_voc = rest * self.cen[k] * self.voc_b[k];
            let m_oth = rest - m_voc;
            let g = (if off & 1 != 0 { 0.0 } else { m_voc })
                + (if off & 2 != 0 { 0.0 } else { m_drum })
                + (if off & 4 != 0 { 0.0 } else { m_bass })
                + (if off & 8 != 0 { 0.0 } else { m_oth });
            self.gain[k] = 0.7 * g + 0.3 * self.g_prev[k];
            self.g_prev[k] = g;
        }
        for k in 0..N {
            let g = self.gain[if k <= N / 2 { k } else { N - k }];
            self.re[k] *= g;
            self.im[k] *= g;
        }
        self.fft(true);
        let sc = 1.0 / (N as f32 * 1.5);
        for j in 0..N {
            let i = (self.pos + j) % N;
            self.o_l[i] += self.re[j] * self.win[j] * sc;
            self.o_r[i] += self.im[j] * self.win[j] * sc;
        }
    }

    /// Bir örnek çiftini işler.
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let on = self.off != 0;
        if !self.live {
            if !on {
                return (l, r);
            }
            self.live = true;
            self.reset();
        }
        let p = self.pos;
        let (wl, wr) = (self.o_l[p], self.o_r[p]);
        self.o_l[p] = 0.0;
        self.o_r[p] = 0.0;
        self.in_l[p] = l;
        self.in_r[p] = r;
        self.pos = (p + 1) % N;
        self.cnt += 1;
        if self.cnt == HOP {
            self.cnt = 0;
            self.frame();
        }
        if self.prime > 0 {
            self.prime -= 1;
        } else {
            self.w += ((if on { 1.0 } else { 0.0 }) - self.w) * self.k_w * 3.0;
        }
        if !on && self.w < 1e-3 {
            self.w = 0.0;
            self.live = false;
        }
        (l + (wl - l) * self.w, r + (wr - r) * self.w)
    }

    /// Ara katmanlı stereo arabelleği yerinde işler.
    pub fn process(&mut self, buf: &mut [f32]) {
        if !self.live && self.off == 0 {
            return;
        }
        for fr in buf.chunks_exact_mut(2) {
            let (l, r) = self.run(fr[0], fr[1]);
            fr[0] = l;
            fr[1] = r;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ratio(off: u32, gen: impl Fn(usize) -> (f32, f32)) -> f32 {
        let sr = 48000;
        let mut s = Stems::new(sr as f32);
        s.set(off);
        let (mut e, mut ei) = (0.0f64, 0.0f64);
        for i in 0..sr * 2 {
            let (l, r) = gen(i);
            let (a, b) = s.run(l, r);
            assert!(a.is_finite() && b.is_finite());
            if i > sr {
                e += (a * a + b * b) as f64;
                ei += (l * l + r * r) as f64;
            }
        }
        (e / ei).sqrt() as f32
    }

    fn sin(f: f32, i: usize) -> f32 {
        (TAU * f * i as f32 / 48000.0).sin()
    }

    #[test]
    fn bass_mute_removes_low_tone() {
        assert!(ratio(4, |i| (sin(50.0, i), sin(50.0, i))) < 0.05);
        assert!((ratio(1, |i| (sin(50.0, i), sin(50.0, i))) - 1.0).abs() < 0.05);
    }

    #[test]
    fn vocal_mute_removes_center_keeps_sides() {
        assert!(ratio(1, |i| (0.5 * sin(1000.0, i), 0.5 * sin(1000.0, i))) < 0.05);
        assert!((ratio(1, |i| (0.5 * sin(1000.0, i), -0.5 * sin(1000.0, i))) - 1.0).abs() < 0.05);
        assert!((ratio(8, |i| (0.5 * sin(1000.0, i), 0.5 * sin(1000.0, i))) - 1.0).abs() < 0.05);
    }

    #[test]
    fn drum_mute_removes_clicks() {
        let click = |i: usize| {
            let ph = (i as f32 / 48000.0 * 4.0) % 1.0;
            let v = if ph < 0.01 { (-ph * 300.0).exp() * if i % 3 == 0 { 1.0 } else { -0.7 } } else { 0.0 };
            (v, v)
        };
        assert!(ratio(2, click) < 0.15);
        assert!((ratio(1, click) - 1.0).abs() < 0.1);
    }

    #[test]
    fn bypass_when_all_on() {
        let mut s = Stems::new(48000.0);
        let mut buf = vec![0.25f32; 512];
        s.process(&mut buf);
        assert!(buf.iter().all(|&v| v == 0.25));
    }
}
