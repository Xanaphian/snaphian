// DJ görünümünün GERİ ÇAL tuşu: basılı tutulduğu sürece şarkı plak elle geri çevriliyormuş
// gibi tersine, kesintisiz çalar (sarma değil, ses geriye akar).
//
// Çalan ses son 30 saniyesiyle bir halka tampona yazılır. Tuşa basılınca canlı ses kısılır,
// okuma başı tamponda geriye doğru yürür (hız 60 ms'de 0'dan -1'e çıkar, plağı elle tutup
// geri çevirmek gibi). Bırakınca okuma başı yine 60 ms'de ileri yöne döner, tampondan ileri
// çalar ("köprü"); arayüz bu sırada kaynağı geri dönülen yere sarar, köprü bitince canlı sese
// yumuşakça geçilir. src-tauri/src/fxdsp.rs > Rev aynı işi Soloist sesi için yapar (birlikte
// değiştirilmeli).
//
// Mesajlar: { arm } kayıt açık/kapalı (yalnız DJ görünümünde ve çalarken), { clear } tamponu
// boşalt (şarkı değişti, sarıldı), { rev: true, maxBackMs } geri çalmaya başla (en çok bu
// kadar geri), { rev: false, settleMs } bırak (köprü süresi).

const HIST_SEC = 30;
const RAMP_SEC = 0.06;
const XFADE_SEC = 0.015;

class DalgaRev extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = Math.ceil(sampleRate * HIST_SEC);
    this.l = new Float32Array(this.cap);
    this.r = new Float32Array(this.cap);
    this.w = 0; // yazılan toplam kare (mutlak)
    this.have = 0; // tampondaki geçerli kare
    this.armed = false;
    this.mode = 0; // 0 canlı, 1 geri, 2 köprü
    this.p = 0; // okuma başı (mutlak, kesirli)
    this.v = 0; // okuma hızı (kare/kare)
    this.vT = 0;
    this.vStep = 1 / (RAMP_SEC * sampleRate);
    this.maxBack = 0;
    this.settle = 0;
    this.mix = 1; // canlı sesin payı
    this.mixStep = 1 / (XFADE_SEC * sampleRate);
    this.hl = 0;
    this.hr = 0;
    this.gStep = Math.min(1, 100 / sampleRate);
    this.g = 1; // tampon sesinin düzeyi (sınıra gelince kısılır)
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.arm !== undefined) this.armed = !!d.arm;
      if (d.clear && this.mode === 0) this.have = 0;
      if (d.rev === true && this.mode === 0 && this.have > 2) {
        this.mode = 1;
        this.p = this.w - 1;
        this.v = 0;
        this.vT = -1;
        this.g = 1;
        this.maxBack = Math.max(0, (d.maxBackMs / 1000) * sampleRate);
      } else if (d.rev === false && this.mode === 1) {
        this.mode = 2;
        this.vT = 1;
        this.settle = Math.max(Math.round(2 * RAMP_SEC * sampleRate), Math.round((d.settleMs / 1000) * sampleRate));
      }
    };
  }

  /** Köprü bitti: canlı sese geç. Okuma başından sonrası artık geçersiz (kaynak oraya sarıldı). */
  join() {
    const head = Math.min(this.w, Math.floor(this.p) + 1);
    this.have = Math.max(0, this.have - (this.w - head));
    this.w = head;
    this.mode = 0;
  }

  read(p) {
    const i0 = Math.floor(p);
    const f = p - i0;
    const a = ((i0 % this.cap) + this.cap) % this.cap;
    const b = (a + 1) % this.cap;
    this.hl = this.l[a] + (this.l[b] - this.l[a]) * f;
    this.hr = this.r[a] + (this.r[b] - this.r[a]) * f;
  }

  process(inputs, outputs) {
    const inp = inputs[0];
    const out = outputs[0];
    const n = out[0].length;
    const iL = inp && inp[0];
    const iR = inp && (inp[1] ?? inp[0]);
    const oL = out[0];
    const oR = out[1] ?? out[0];
    for (let i = 0; i < n; i++) {
      const xl = iL ? iL[i] : 0;
      const xr = iR ? iR[i] : 0;
      if (this.mode === 0 && this.armed) {
        const k = this.w % this.cap;
        this.l[k] = xl;
        this.r[k] = xr;
        this.w++;
        if (this.have < this.cap - 2) this.have++;
      }
      if (this.mode === 0 && this.mix >= 1) {
        oL[i] = xl;
        oR[i] = xr;
        continue;
      }
      // okuma başı
      if (this.v < this.vT) this.v = Math.min(this.vT, this.v + this.vStep);
      else if (this.v > this.vT) this.v = Math.max(this.vT, this.v - this.vStep);
      this.p += this.v;
      const lim = Math.min(this.mode === 1 ? this.maxBack : Infinity, this.have - 2);
      let gT = 1;
      if (this.w - this.p > lim) {
        this.p = this.w - lim;
        if (this.mode === 1) {
          this.v = 0;
          gT = 0;
        }
      }
      if (this.p > this.w - 1) {
        this.p = this.w - 1;
        if (this.mode === 2) this.join();
      }
      if (this.mode === 2 && --this.settle <= 0) this.join();
      this.g += (gT - this.g) * this.gStep;
      this.read(this.p);
      const mT = this.mode === 0 ? 1 : 0;
      this.mix = mT > this.mix ? Math.min(1, this.mix + this.mixStep) : Math.max(0, this.mix - this.mixStep);
      const h = (1 - this.mix) * this.g;
      oL[i] = this.mix * xl + h * this.hl;
      oR[i] = this.mix * xr + h * this.hr;
    }
    return true;
  }
}

registerProcessor("dalga-rev", DalgaRev);
