// Librespot'tan gelen Spotify sesini çalan AudioWorklet kaynağı.
// Ses 44,1 kHz stereo, iç içe (L R L R …) Float32 parçalar halinde gelir.
// Bu düğüm sesi AudioContext'in hızına (çoğu zaman 48 kHz) çevirip çıkışa verir;
// arkasından kasetlerle aynı yol gelir: efekt → analyser → hoparlör.
//
// Mesajlar: { pcm: Float32Array } ses ekler, { flush: true } bekleyen sesi atar
// (duraklatma ve sarmada eski ses çalmaya devam etmesin), { speed } çalma hızı
// (Slowed / Speed Up: plak gibi perde de değişir).

const SRC_RATE = 44100;
const CAP = SRC_RATE * 4; // 4 saniyelik halka tampon (kare)
const PREBUFFER = Math.round(SRC_RATE * 0.12); // boşaldıktan sonra çalmaya başlamadan önce biriktirilen
const MAX_FILL = SRC_RATE * 1.2; // saatler arasındaki kayma tamponu bundan fazla doldurursa
const TRIM_TO = Math.round(SRC_RATE * 0.35); // bu kadarına indir

class DalgaPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.l = new Float32Array(CAP);
    this.r = new Float32Array(CAP);
    this.w = 0; // yazma konumu (kare)
    this.avail = 0; // tampondaki kare sayısı
    this.pos = 0; // okuma konumu (kesirli kare, halka içinde)
    this.waiting = true;
    this.step = SRC_RATE / sampleRate;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.flush) {
        this.avail = 0;
        this.pos = this.w;
        this.waiting = true;
        return;
      }
      if (d.speed) this.step = (SRC_RATE / sampleRate) * d.speed;
      if (d.pcm) this.push(d.pcm);
    };
  }

  push(pcm) {
    const frames = pcm.length >> 1;
    for (let i = 0; i < frames; i++) {
      this.l[this.w] = pcm[2 * i];
      this.r[this.w] = pcm[2 * i + 1];
      this.w = (this.w + 1) % CAP;
    }
    this.avail = Math.min(CAP - 4, this.avail + frames);
    if (this.avail > MAX_FILL) {
      // Eski sesi atla (gecikme birikmesin).
      const drop = this.avail - TRIM_TO;
      this.pos = (this.pos + drop) % CAP;
      this.avail = TRIM_TO;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] ?? out[0];
    const n = L.length;
    if (this.waiting) {
      if (this.avail < PREBUFFER) {
        L.fill(0);
        R.fill(0);
        return true;
      }
      this.waiting = false;
    }
    const step = this.step;
    for (let i = 0; i < n; i++) {
      // Doğrusal ara değer: bir sonraki kare de gerekli.
      if (this.avail < 2) {
        L.fill(0, i);
        R.fill(0, i);
        this.waiting = true;
        break;
      }
      const i0 = Math.floor(this.pos);
      const f = this.pos - i0;
      const i1 = (i0 + 1) % CAP;
      L[i] = this.l[i0] + (this.l[i1] - this.l[i0]) * f;
      R[i] = this.r[i0] + (this.r[i1] - this.r[i0]) * f;
      let np = this.pos + step;
      const used = Math.floor(np) - i0;
      if (np >= CAP) np -= CAP;
      this.pos = np;
      this.avail -= used;
    }
    return true;
  }
}

registerProcessor("dalga-pcm", DalgaPcm);
