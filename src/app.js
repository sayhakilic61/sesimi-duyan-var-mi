/* Arayüz. Kullanıcı metni yalnızca textContent / value ile basılır. */
(function () {
  'use strict';
  const S = window.Sinyal, $ = (id) => document.getElementById(id), KEY = 'sesimi-duyan-v1';
  const el = (tag, txt) => { const e = document.createElement(tag); if (txt) e.textContent = txt; return e; };
  let store = {};
  try { const d = JSON.parse(localStorage.getItem(KEY) || '{}'); if (d && typeof d === 'object' && !Array.isArray(d)) store = d; } catch (e) { store = {}; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); return true; } catch (e) { return false; } };
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ---------- bölümler ----------
  const tabs = [...document.querySelectorAll('nav button')];
  tabs.forEach((b) => b.addEventListener('click', () => {
    tabs.forEach((x) => { x.setAttribute('aria-pressed', String(x === b)); $(x.dataset.go).hidden = x !== b; });
    if (b.dataset.go !== 'dinle') stopListen();
  }));

  let lock = null;
  const wake = async () => { try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; } };
  const sleep = () => { if (lock) lock.release().catch(() => {}); lock = null; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (tx || rx)) wake(); });

  // ---------- işaret ver ----------
  let tx = null;
  if (!Number.isInteger(store.id) || store.id < 0 || store.id > 31) { store.id = crypto.getRandomValues(new Uint8Array(1))[0] & 31; save(); }
  const pick = (n) => Number(document.querySelector(`input[name=${n}]:checked`).value);
  const describe = (m) => `${m.people === 4 ? '4 veya daha fazla' : m.people} kişi, ${S.STATES[m.state].toLocaleLowerCase('tr-TR')}`;

  $('send').addEventListener('click', async () => {
    $('send-err').textContent = '';
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
      const m = { people: pick('people'), state: pick('state'), id: store.id };
      const data = S.synth(m, ctx.sampleRate), buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.copyToChannel(data, 0);
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(ctx.destination); src.start();
      const t0 = Date.now();
      tx = { ctx, src, timer: setInterval(() => { $('tx-time').textContent = `${mmss((Date.now() - t0) / 1000)} geçti`; if (ctx.state !== 'running') ctx.resume(); }, 1000) };
      $('tx-info').textContent = `${S.NAMES[m.id]}: ${describe(m)}`; $('tx-time').textContent = '0:00 geçti';
      $('tx').hidden = false; document.body.classList.add('sending'); wake(); $('stop').focus();
    } catch (e) { $('send-err').textContent = 'Ses açılamadı. Sayfayı yenileyip tekrar dene.'; }
  });
  // Cepte ya da enkazda yanlışlıkla kapanmasın diye basılı tutma
  let hold = null;
  const endSend = () => { if (!tx) return; clearInterval(tx.timer); tx.src.stop(); tx.ctx.close(); tx = null; sleep(); $('tx').hidden = true; document.body.classList.remove('sending'); $('send').focus(); };
  const press = () => { if (hold) return; $('stop').classList.add('hold'); hold = setTimeout(() => { release(); endSend(); }, 2000); };
  const release = () => { clearTimeout(hold); hold = null; $('stop').classList.remove('hold'); };
  $('stop').addEventListener('pointerdown', press);
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((e) => $('stop').addEventListener(e, release));
  $('stop').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(); } });
  $('stop').addEventListener('keyup', release);
  $('stop').addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- dinle ----------
  let rx = null, spots = [];
  const g = $('fold').getContext('2d');
  function drawFold(rows) { // her satır bir periyot; parlaklık ton farkının büyüklüğü
    const c = $('fold'), h = c.height / rows.length, w = c.width / S.SLOTS, col = getComputedStyle(document.body).color;
    g.clearRect(0, 0, c.width, c.height); g.fillStyle = col;
    rows.forEach((r, y) => r.forEach((v, x) => { const a = Math.abs(v); if (a > 0.35) { g.globalAlpha = (a - 0.35) / 0.65; g.fillRect(x * w, y * h, w + 0.4, h - 1); } }));
    g.globalAlpha = 1;
  }
  function show(d) {
    const box = $('result');
    if (d.found) {
      box.className = 'result yes'; $('r-title').textContent = 'İşaret var';
      $('r-sub').textContent = [`${S.NAMES[d.message.id]}: ${describe(d.message)}`, ...d.others.map((m) => `${S.NAMES[m.id]}: ${describe(m)}`)].join(' | ');
      $('meter').textContent = `Ses gücü ${d.level.toFixed(0)} dB. Daha yüksek sayı daha yakın demektir; noktaları karşılaştır.`;
      if (!rx.told) { rx.told = true; if (navigator.vibrate) navigator.vibrate([300, 100, 300]); }
      rx.best = { level: d.level, name: S.NAMES[d.message.id] };
    } else {
      box.className = 'result'; $('r-title').textContent = d.seconds < 60 ? 'Dinliyorum' : 'Henüz işaret yok';
      $('r-sub').textContent = d.seconds < 60 ? `${Math.max(1, 60 - Math.floor(d.seconds))} saniye daha bekle, sessiz olun` : `${mmss(d.seconds)} dinlendi. Başka bir noktayı da dene.`;
      $('meter').textContent = '';
    }
  }
  async function startListen() {
    $('listen-err').textContent = '';
    let stream = null, ctx = null;
    try {
      if (!navigator.mediaDevices) throw new Error('Bu tarayıcı mikrofona izin vermiyor.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
      await ctx.audioWorklet.addModule('src/capture.js');
      const node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 0 });
      rx = { ctx, stream, node, r: S.createReceiver(ctx.sampleRate), told: false, best: null };
      node.port.onmessage = (e) => { if (rx) rx.r.push(e.data); };
      ctx.createMediaStreamSource(stream).connect(node);
      rx.timer = setInterval(() => { const d = rx.r.detect(); drawFold(rx.r.rows()); show(d); }, 1000);
      stream.getAudioTracks()[0].addEventListener('ended', () => { stopListen(); $('listen-err').textContent = 'Mikrofon bağlantısı kesildi.'; });
      $('rx').hidden = false; $('listen').textContent = 'Durdur'; wake(); show({ found: false, seconds: 0 });
    } catch (e) {
      if (stream) stream.getTracks().forEach((t) => t.stop()); if (ctx) ctx.close(); rx = null;
      $('listen-err').textContent = e.name === 'NotAllowedError' ? 'Mikrofon izni verilmedi. Tarayıcı ayarlarından izin ver.' : e.name === 'NotFoundError' ? 'Mikrofon bulunamadı.' : 'Dinleme başlatılamadı: ' + e.message;
    }
  }
  function stopListen() {
    if (!rx) return;
    clearInterval(rx.timer); rx.stream.getTracks().forEach((t) => t.stop()); rx.ctx.close(); rx = null; sleep();
    $('listen').textContent = 'Dinlemeye başla'; $('rx').hidden = !spots.length;
    if (!$('rx').hidden) { $('r-title').textContent = 'Durdu'; $('r-sub').textContent = ''; $('result').className = 'result'; }
  }
  $('listen').addEventListener('click', () => (rx ? stopListen() : startListen()));
  $('mark').addEventListener('click', () => {
    if (!rx) return;
    spots.push({ n: spots.length + 1, best: rx.best, sec: rx.r.seconds });
    const top = Math.max(...spots.map((s) => (s.best ? s.best.level : -Infinity)));
    $('spots').replaceChildren(...spots.map((s) => { const li = el('li', `${s.n}. nokta: ${s.best ? `${s.best.name}, ${s.best.level.toFixed(0)} dB` : `işaret yok (${mmss(s.sec)})`}`); if (s.best && s.best.level === top) { li.className = 'top'; li.textContent += ', en güçlü'; } return li; }));
    rx.r = S.createReceiver(rx.ctx.sampleRate); rx.best = null; rx.told = false; show({ found: false, seconds: 0 });
  });

  // ---------- hazırlık ----------
  const BAG = ['Su (kişi başı, en az 3 gün)', 'Bozulmayan yüksek kalorili yiyecek', 'İlk yardım çantası ve düzenli ilaçlar', 'Düdük', 'El feneri ve yedek pil', 'Pilli radyo', 'Taşınabilir şarj cihazı ve kablo', 'Kimlik, tapu, sigorta fotokopileri', 'Nakit para', 'Mont, yağmurluk, yedek giysi', 'Battaniye ya da uyku tulumu', 'Hijyen malzemeleri', 'Çakı, kalem, kâğıt', 'Bebek, yaşlı, engelli ve evcil hayvan ihtiyaçları'];
  if (!store.plan || typeof store.plan !== 'object') store.plan = {};
  if (!Array.isArray(store.bag)) store.bag = [];
  [...$('plan').elements].forEach((f) => { if (f.name && typeof store.plan[f.name] === 'string') f.value = store.plan[f.name].slice(0, 300); });
  $('plan').addEventListener('input', (e) => { store.plan[e.target.name] = e.target.value; $('plan-msg').textContent = save() ? 'Kaydedildi.' : 'Bu tarayıcı kaydedemiyor. Bir kâğıda da yaz.'; });
  $('plan').addEventListener('submit', (e) => e.preventDefault());
  function bag() {
    $('bag').replaceChildren(...BAG.map((t, i) => { const li = el('li'), l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = store.bag.includes(i); c.addEventListener('change', () => { store.bag = store.bag.filter((x) => x !== i); if (c.checked) store.bag.push(i); save(); count(); }); l.append(c, el('span', t)); li.append(l); return li; }));
    count();
  }
  const count = () => { $('bag-n').textContent = `${store.bag.length}/${BAG.length}`; };
  $('wipe').addEventListener('click', () => {
    const b = $('wipe');
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Emin misin? Silmek için tekrar dokun'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Bu telefondaki bilgileri sil'; }, 4000); return; }
    store = { id: store.id, plan: {}, bag: [] }; save(); $('plan').reset(); bag(); $('plan-msg').textContent = 'Silindi.';
  });
  bag();

  // ---------- çevrimdışı ----------
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { $('offline').textContent = 'Hazır. Bu telefonda internetsiz de açılır; ana ekrana ekle.'; }).catch(() => {});
  }
})();
