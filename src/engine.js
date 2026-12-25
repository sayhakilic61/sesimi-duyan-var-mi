/*
 * Sesimi Duyan Var mı? - akustik işaret motoru
 * Enkazdaki telefonun çaldığı kodlu düdüğü, gürültünün altındayken bile ayıklar.
 * Saf fonksiyonlar: mikrofon, DOM ve ağ yok. Tarayıcıda ve Node'da aynı dosya çalışır.
 *
 * İşaret: her 10 saniyede bir, iki tonlu (2700 / 3300 Hz) 27 sembol = 3,24 sn ses + 6,76 sn sessizlik.
 *   13 sembol Barker eşitleme | 9 bit bilgi | 5 bit CRC
 * Telefon hoparlörleri ve insan kulağı bu aralıkta en verimlidir; işaret uygulamasız da "düdük" gibi duyulur.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sinyal = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const F = [2700, 3300];
  const SYM = 0.12, HOP = 0.02, PERIOD = 10;
  const SYNC = [1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1];
  const BITS = 9, CRC = 5, LEN = SYNC.length + BITS + CRC;
  const HPS = SYM / HOP | 0, SLOTS = Math.round(PERIOD / HOP); // sembol başına 6 adım, periyot başına 500 yuva
  const THRESHOLD = 5.5;

  // ---------- bilgi ----------
  /** people: 1-4 (4 = 4 ve üzeri), state: 0 iyi, 1 yaralı var, 2 acil/ağır; id: 0-31 işaret kimliği */
  const pack = (m) => ((m.people - 1) & 3) << 7 | (m.state & 3) << 5 | (m.id & 31);
  const unpack = (v) => ({ people: (v >> 7 & 3) + 1, state: v >> 5 & 3, id: v & 31 });
  function crc5(v) { // x^5 + x^2 + 1
    let r = v << CRC;
    for (let i = BITS + CRC - 1; i >= CRC; i--) if (r >> i & 1) r ^= 0b100101 << (i - CRC);
    return r & 31;
  }
  function encode(m) {
    const v = pack(m), w = v << CRC | (crc5(v) ^ 0b10110), bits = SYNC.slice();
    for (let i = BITS + CRC - 1; i >= 0; i--) bits.push(w >> i & 1);
    return bits;
  }
  function decodeBits(bits) {
    const v = bits.slice(0, BITS).reduce((a, b) => a << 1 | b, 0), c = bits.slice(BITS).reduce((a, b) => a << 1 | b, 0);
    if ((crc5(v) ^ 0b10110) !== c) return null;
    const m = unpack(v);
    return m.state === 3 ? null : m;
  }

  // ---------- verici ----------
  /** Bir periyotluk (10 sn) örnek dizisi üretir; döngüde çalınır. Faz sürekli, sembol geçişlerinde çıtırtı yok. */
  function synth(m, rate, gain) {
    const out = new Float32Array(Math.round(PERIOD * rate)), bits = encode(m), g = gain || 0.95, n = Math.round(LEN * SYM * rate);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate; ph += 2 * Math.PI * F[bits[Math.min(LEN - 1, Math.floor(t / SYM))]] / rate;
      out[i] = g * Math.sin(ph) * Math.min(1, t / 0.005, (n - i) / rate / 0.005);
    }
    return out;
  }

  // ---------- alıcı ----------
  function goertzel(x, start, len, f, rate, win) {
    const k = 2 * Math.cos(2 * Math.PI * f / rate);
    let a = 0, b = 0;
    for (let i = 0; i < len; i++) { const s = x[start + i] * win[i] + k * a - b; b = a; a = s; }
    return a * a + b * b - k * a * b;
  }

  /**
   * Ardışık ses parçalarını alır. Her 20 ms'de iki tonun enerji farkını ölçer ve 10 saniyelik periyotta üst üste ekler:
   * düzenli işaret her turda güçlenir, rastgele gürültü birbirini götürür.
   */
  function createReceiver(rate, opts) {
    const cycles = (opts && opts.cycles) || 12, hop = HOP * rate, len = Math.round(SYM * rate);
    const win = Float64Array.from({ length: len }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / len)));
    let buf = new Float32Array(0), base = 0, step = 0;     // base: buf[0]'ın mutlak örnek sırası
    const hist = Array.from({ length: cycles }, () => new Float64Array(SLOTS)), seen = new Float64Array(cycles).fill(-1);
    const pow = Array.from({ length: cycles }, () => [new Float64Array(SLOTS), new Float64Array(SLOTS)]);
    return {
      get seconds() { return step * HOP; },
      /** Ekranda göstermek için: eskiden yeniye periyot satırları */
      rows() { const c = Math.floor(Math.max(0, step - 1) / SLOTS); return Array.from({ length: cycles }, (_, k) => { const n = c - cycles + 1 + k, r = ((n % cycles) + cycles) % cycles; return n >= 0 && seen[r] === n ? hist[r] : new Float64Array(SLOTS); }); },
      push(chunk) {
        const b = new Float32Array(buf.length + chunk.length); b.set(buf); b.set(chunk, buf.length); buf = b;
        for (;;) {
          const at = Math.round(step * hop) - base; // tam sayıya yuvarla: 44,1 kHz'te bile kayma birikmez
          if (at + len > buf.length) break;
          const e0 = goertzel(buf, at, len, F[0], rate, win), e1 = goertzel(buf, at, len, F[1], rate, win);
          const c = Math.floor(step / SLOTS), row = c % cycles, s = step % SLOTS;
          if (seen[row] !== c) { hist[row].fill(0); pow[row][0].fill(0); pow[row][1].fill(0); seen[row] = c; }
          hist[row][s] = (e1 - e0) / (e1 + e0 + 1e-12);   // -1..1: ani patlama sesleri tek başına sonucu bozamaz
          pow[row][0][s] = e0; pow[row][1][s] = e1; step++;
        }
        const keep = Math.max(0, Math.min(buf.length, Math.round(step * hop) - base)); buf = buf.slice(keep); base += keep;
      },
      /** { score, found, message, others, level, seconds } ; score: gürültünün kaç standart sapma üstünde */
      detect() {
        const used = Math.min(cycles, Math.ceil(step / SLOTS));
        if (step < SLOTS) return { score: 0, found: false, message: null, level: null, seconds: step * HOP };
        // Sürekli ton (alarm, jeneratör) bir yöne sabit kayma yapar: tur içi ortalamayı çıkar
        const sum = new Float64Array(SLOTS);
        for (let r = 0; r < used; r++) { let m = 0; for (const v of hist[r]) m += v; m /= SLOTS; for (let s = 0; s < SLOTS; s++) sum[s] += hist[r][s] - m; }
        const score = new Float64Array(SLOTS), dataLen = LEN - SYNC.length;
        for (let o = 0; o < SLOTS; o++) {
          let v = 0;
          for (let k = 0; k < SYNC.length; k++) v += (SYNC[k] ? 1 : -1) * sum[(o + k * HPS) % SLOTS];
          for (let k = 0; k < dataLen; k++) v += Math.abs(sum[(o + (SYNC.length + k) * HPS) % SLOTS]) * 0.5;
          score[o] = v;
        }
        // Gürültüde (e1-e0)/(e1+e0) düzgün dağılır (σ = 0,577). Renkli gürültüde gerçek yayılım daha büyük olabilir:
        // sessiz yuvalardan ölçülen %30'luk dilimle karşılaştırıp büyük olanı al. İşaretin kendisi bu ölçümü neredeyse etkilemez.
        const mag = Float64Array.from(sum, Math.abs).sort(), sigma = Math.max(0.577 * Math.sqrt(used), mag[Math.floor(SLOTS * 0.3)] / 0.385);
        const mean = 0.5 * dataLen * 0.798 * sigma, sd = sigma * Math.sqrt(SYNC.length + 0.25 * dataLen * 0.363);
        const all = [], order = Array.from(score, (v, o) => [(v - mean) / sd, o]).sort((x, y) => y[0] - x[0]);
        for (const [z, o] of order) {
          if (z < THRESHOLD) break;
          const bits = Array.from({ length: dataLen }, (_, k) => (sum[(o + (SYNC.length + k) * HPS) % SLOTS] > 0 ? 1 : 0));
          const sync = SYNC.filter((b, k) => (sum[(o + k * HPS) % SLOTS] > 0 ? 1 : 0) === b).length, message = decodeBits(bits);
          if (message && sync >= 11 && !all.some((x) => x.message.id === message.id || Math.abs(x.o - o) < HPS * 3)) all.push({ o, message, score: z });
        }
        const best = all[0] || null, top = order[0][0], found = !!best;
        // Yön bulmak için: son turda işaretin geldiği anlardaki ses gücü (dB)
        let level = null;
        if (found) {
          const bits = encode(best.message); let e = 0, n = 0, z = 0;
          for (let r = 0; r < used; r++) if (seen[r] === Math.floor((step - 1) / SLOTS) || seen[r] === Math.floor((step - 1) / SLOTS) - 1) for (let k = 0; k < LEN; k++) { const s = (best.o + k * HPS) % SLOTS; e += pow[r][bits[k]][s]; z += pow[r][1 - bits[k]][s]; n++; }
          level = 10 * Math.log10(Math.max(1e-12, (e - z) / Math.max(1, n)));
        }
        return { score: found ? best.score : top, found, message: found ? best.message : null, others: all.slice(1).map((x) => x.message), level, seconds: step * HOP };
      }
    };
  }

  // Aynı anda birden çok işaret varken konuşurken ayırt etmek için akılda kalan adlar
  const NAMES = 'Ardıç Badem Ceviz Çınar Defne Elma Fındık Gelincik Ihlamur İncir Kavak Kestane Kiraz Lale Limon Manolya Meşe Menekşe Nar Nergis Orkide Papatya Portakal Sardunya Selvi Söğüt Sümbül Şeftali Üzüm Vişne Yasemin Zeytin'.split(' ');
  return { F, SYM, HOP, PERIOD, LEN, SLOTS, THRESHOLD, NAMES, STATES: ['Yaralı yok', 'Yaralı var', 'Durumu ağır olan var'], encode, decodeBits, crc5, synth, createReceiver };
});
