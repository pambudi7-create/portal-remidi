/* Fungsi bersama halaman siswa & admin */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const store = {
    get(k, def = null) { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };

  /** Panggil API Apps Script. POST text/plain agar tidak memicu CORS preflight. */
  async function api(action, data = {}, token = '', tries = 2) {
    if (!/^https?:\/\//.test(window.GAS_URL || '')) {
      throw new Error('Alamat server belum diatur (config.js).');
    }
    let lastErr;
    for (let i = 0; i < tries; i++) {
      try {
        const res = await fetch(window.GAS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action, data, token }),
          redirect: 'follow'
        });
        const json = await res.json();
        if (!json.success) {
          const err = new Error(json.message || 'Terjadi kesalahan.');
          err.server = true;
          throw err;
        }
        return json.data;
      } catch (e) {
        lastErr = e;
        if (e.server) break; // kesalahan dari server: jangan ulang
        await new Promise(r => setTimeout(r, 800));
      }
    }
    if (!lastErr.server) lastErr = new Error('Gagal terhubung ke server. Periksa koneksi internet lalu coba lagi.');
    throw lastErr;
  }

  let toastTimer;
  function toast(msg, isErr = false) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.className = 'toast' + (isErr ? ' err' : '');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, isErr ? 5000 : 2800);
  }

  /** Render LaTeX di dalam elemen ($...$, $$...$$, \(...\), \[...\]). */
  function math(el) {
    if (!el || !window.renderMathInElement) return;
    try {
      window.renderMathInElement(el, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\[', right: '\\]', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false }
        ],
        throwOnError: false
      });
    } catch (e) { }
  }

  function loading(text = 'Memuat...') {
    return `<div class="loading"><div class="spinner dark"></div><span>${esc(text)}</span></div>`;
  }

  function setBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner"></span>${text ? '<span>' + esc(text) + '</span>' : ''}`;
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  }

  /** Penampil gambar layar penuh dengan zoom. */
  function viewer(src, title = '') {
    const v = document.createElement('div');
    v.className = 'viewer';
    v.innerHTML = `
      <div class="viewer-bar">
        <span class="small">${esc(title)}</span>
        <div class="row">
          <button class="btn btn-ghost btn-sm" data-z>Perbesar</button>
          <button class="btn btn-ghost btn-sm" data-x>Tutup</button>
        </div>
      </div>
      <div class="viewer-body"><img alt="Pratinjau foto" referrerpolicy="no-referrer"></div>`;
    $('img', v).src = src;
    $('[data-x]', v).onclick = () => v.remove();
    $('[data-z]', v).onclick = (e) => {
      const img = $('img', v);
      img.classList.toggle('zoom');
      e.target.textContent = img.classList.contains('zoom') ? 'Ukuran layar' : 'Perbesar';
    };
    document.body.appendChild(v);
  }

  function confirmBox({ title, body, ok = 'Ya', cancel = 'Batal', okClass = 'btn-primary' }) {
    return new Promise(resolve => {
      const m = document.createElement('div');
      m.className = 'modal';
      m.innerHTML = `<div class="modal-box">
          <h2>${esc(title)}</h2>
          <div class="muted">${body}</div>
          <div class="row mt" style="justify-content:flex-end">
            <button class="btn btn-ghost" data-c>${esc(cancel)}</button>
            <button class="btn ${okClass}" data-o>${esc(ok)}</button>
          </div></div>`;
      const done = v => { m.remove(); resolve(v); };
      $('[data-c]', m).onclick = () => done(false);
      $('[data-o]', m).onclick = () => done(true);
      m.addEventListener('click', e => { if (e.target === m) done(false); });
      document.body.appendChild(m);
    });
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(new Error('Foto tidak bisa dibaca. Hapus foto yang gagal (×), lalu pilih ulang dari Galeri atau foto langsung dengan kamera.'));
      r.readAsDataURL(file);
    });
  }

  /**
   * Perkecil foto pekerjaan sebelum diunggah: sisi terpanjang maks `maks` px, JPEG.
   * Foto HP 2–3 MB menjadi sekitar 250–400 KB, tulisan tetap terbaca.
   * Jika gagal (format tidak didukung) atau hasilnya tidak lebih kecil, file asli yang dipakai.
   */
  async function kompresFoto(file, maks = 1280, mutu = 0.7) {
    const asli = async () => ({ base64: await fileToBase64(file), mime: file.type || 'image/jpeg', size: file.size, kompres: false });
    if (!/^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type || '') && file.type) return asli();
    try {
      const img = await new Promise((ok, no) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.onerror = () => no(new Error('decode'));
        im.src = URL.createObjectURL(file);
      });
      const w = img.naturalWidth, h = img.naturalHeight;
      const skala = Math.min(1, maks / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * skala); c.height = Math.round(h * skala);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      const dataUrl = c.toDataURL('image/jpeg', mutu);
      const base64 = dataUrl.split(',')[1];
      const size = Math.round(base64.length * 3 / 4);
      if (!base64 || size >= file.size) return asli();
      return { base64, mime: 'image/jpeg', size, kompres: true };
    } catch (e) {
      return asli();
    }
  }

  function ukuran(bytes) {
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  function tglIndo(s) {
    if (!s) return '';
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return s;
    const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][+m[2] - 1];
    return `${+m[3]} ${bln} ${m[1]}`;
  }

  /** 'yyyy-MM-dd HH:mm' (WIB) → milidetik. Tanpa jam dianggap 23:59. */
  function batasMs(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return NaN;
    return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4] || '23'}:${m[5] || '59'}:00+07:00`);
  }
  /** '12 Des 2026, 15.00 WIB' */
  function tglJam(s) {
    if (!s) return '';
    const m = String(s).match(/[ T](\d{2}):(\d{2})/);
    return tglIndo(s) + (m ? `, ${m[1]}.${m[2]} WIB` : '');
  }
  /** Sisa waktu yang mudah dibaca: '2 hari 3 jam', '1 jam 20 menit', '04:59'. */
  function sisaWaktu(ms) {
    if (ms <= 0) return 'Waktu habis';
    const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3);
    if (d > 0) return `${d} hari ${h} jam`;
    if (h > 0) return `${h} jam ${m} menit`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  /**
   * Hitung mundur untuk semua elemen [data-batas] di halaman.
   * `selisih` = jam server − jam HP, supaya jam HP yang salah tidak berpengaruh.
   */
  let cdTimer = null;
  function hitungMundur(selisih, onHabis) {
    clearInterval(cdTimer);
    const tick = () => {
      const els = $$('[data-batas]');
      if (!els.length) { clearInterval(cdTimer); return; }
      const now = Date.now() + (selisih || 0);
      els.forEach(el => {
        const sisa = +el.dataset.batas - now;
        const t = $('[data-sisa]', el) || el;
        t.textContent = sisaWaktu(sisa);
        el.classList.toggle('cd-dekat', sisa > 0 && sisa <= 864e5);
        el.classList.toggle('cd-kritis', sisa > 0 && sisa <= 36e5);
        el.classList.toggle('cd-habis', sisa <= 0);
        if (sisa <= 0 && !el.dataset.habis) { el.dataset.habis = '1'; if (onHabis) onHabis(el); }
      });
    };
    tick();
    cdTimer = setInterval(tick, 1000);
  }

  window.U = { $, $$, esc, store, api, toast, math, loading, setBusy, viewer, confirmBox, fileToBase64, kompresFoto, ukuran, tglIndo, tglJam, batasMs, sisaWaktu, hitungMundur };
})();
