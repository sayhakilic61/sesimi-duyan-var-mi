'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../src/engine.js');

const R = 16000;
let seed = 3; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const msg = () => ({ people: 1 + Math.floor(rnd() * 4), state: Math.floor(rnd() * 3), id: Math.floor(rnd() * 32) });
/** snr: tüm bantta (0-8 kHz) işaret/gürültü gücü, dB. ppm: iki telefonun saat farkı */
function listen(sources, sec, noise = 1, extra) {
  const x = new Float32Array(sec * R);
  for (const { m, snr, off = rnd() * 10, ppm = 0 } of sources) { const p = S.synth(m, R, 1), A = Math.pow(10, snr / 20) * Math.SQRT2; for (let i = 0; i < x.length; i++) x[i] += A * p[Math.floor(i * (1 + ppm * 1e-6) + off * R) % p.length]; }
  for (let i = 0; i < x.length; i++) x[i] += noise * gauss() + (extra ? extra(i / R) : 0);
  const r = S.createReceiver(R); for (let i = 0; i < x.length; i += 1111) r.push(x.subarray(i, i + 1111)); // düzensiz parça boyu
  return r.detect();
}

test('kodlama: 384 mesajın hepsi geri çözülür, tek bit hatası yakalanır', () => {
  for (let people = 1; people <= 4; people++) for (let state = 0; state < 3; state++) for (let id = 0; id < 32; id++) {
    const bits = S.encode({ people, state, id }).slice(13);
    assert.deepEqual(S.decodeBits(bits), { people, state, id });
    for (let k = 0; k < bits.length; k++) { const b = bits.slice(); b[k] ^= 1; assert.equal(S.decodeBits(b), null); }
  }
});

test('işaret: 10 saniyelik döngü, taşma yok, 3,24 sn ses', () => {
  const x = S.synth({ people: 2, state: 1, id: 7 }, 48000);
  assert.equal(x.length, 480000); assert.ok(x.every((v) => Math.abs(v) <= 0.95));
  assert.ok(x.subarray(Math.round(3.24 * 48000)).every((v) => v === 0));
});

test('gürültünün altındaki işaret: -20 dB, 60 sn, saat farkı 50 ppm', () => {
  let ok = 0; for (let k = 0; k < 12; k++) { const m = msg(), d = listen([{ m, snr: -20, ppm: k % 2 ? 50 : -50 }], 60); if (d.found) { assert.deepEqual(d.message, m); ok++; } }
  console.log(`-20 dB: ${ok}/12`); assert.ok(ok >= 11);
});

test('yalnız gürültüde ve sürekli tonlarda yanlış işaret yok', () => {
  for (let k = 0; k < 8; k++) assert.equal(listen([], 120).found, false);
  const tone = (f) => (t) => 2 * Math.sin(2 * Math.PI * f * t);
  for (const f of [2700, 3300, 3000]) assert.equal(listen([], 60, 1, tone(f)).found, false, String(f));
  // duman alarmı, iş makinesi darbesi, siren
  assert.equal(listen([], 60, 1, (t) => (t % 4 < 3 && t % 1 < 0.5 ? 3 * Math.sin(2 * Math.PI * 3100 * t) : 0)).found, false);
  assert.equal(listen([], 60, 1, (t) => (t % 0.5 < 0.03 ? 20 * gauss() : 0)).found, false);
  assert.equal(listen([], 60, 1, (t) => 3 * Math.sin(2 * Math.PI * (2500 * t + 1000 / (2 * Math.PI * 0.25) * Math.sin(2 * Math.PI * 0.25 * t)))).found, false);
});

test('darbeli gürültü (kırıcı, çekiç) altında da bulunur', () => {
  const m = msg(), d = listen([{ m, snr: -14 }], 60, 1, (t) => (t % 0.7 < 0.04 ? 15 * gauss() : 0)); assert.deepEqual(d.message, m);
});

test('aynı anda iki kişi: ikisi de ayrılır', () => {
  const a = { people: 1, state: 0, id: 4 }, b = { people: 3, state: 2, id: 21 }, d = listen([{ m: a, snr: -10, off: 0 }, { m: b, snr: -10, off: 5 }], 60);
  assert.deepEqual([d.message, ...d.others].map((x) => x.id).sort((p, q) => p - q), [4, 21]);
});

test('yaklaşınca ses gücü artar', () => {
  const m = msg(); assert.ok(listen([{ m, snr: -6 }], 40).level > listen([{ m, snr: -14 }], 40).level + 4);
});

test('44,1 kHz telefonda da çalışır', () => {
  const m = msg(), p = S.synth(m, 44100, 0.05), r = S.createReceiver(44100), x = new Float32Array(44100 * 40); for (let i = 0; i < x.length; i++) x[i] = p[(i + 99999) % p.length] + 0.1 * gauss();
  r.push(x); assert.deepEqual(r.detect().message, m);
});

test('10 saniyeden kısa dinlemede karar verilmez', () => { assert.equal(listen([{ m: msg(), snr: 10 }], 9).found, false); });

test('güvenlik: dış adres yok, HTML enjeksiyon kapısı yok, çevrimdışı liste eksiksiz', () => {
  const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8'), html = read('index.html');
  assert.match(html, /default-src 'none'/); assert.match(html, /connect-src 'self'/);
  const js = ['src/engine.js', 'src/app.js', 'src/capture.js', 'sw.js'].map(read).join('\n');
  assert.doesNotMatch(html + js, /https?:\/\//);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|XMLHttpRequest|sendBeacon|WebSocket|MediaRecorder/);
  const cached = [...read('sw.js').match(/FILES = \[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  cached.forEach((f) => assert.ok(fs.existsSync(path.join(root, f)), f));
  [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].forEach((m) => assert.ok(cached.includes(m[1]), m[1]));
});
