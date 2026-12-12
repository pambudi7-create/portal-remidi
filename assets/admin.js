/* Halaman admin — Portal Remidi */
(function () {
  'use strict';
  const { $, $$, esc, store, api, toast, math, loading, setBusy, viewer, confirmBox, fileToBase64, tglIndo, tglJam } = window.U;
  const view = $('#view');
  const KEY = 'remidi_admin';
  // Penanda versi di kaki halaman: memastikan versi terbaru sudah termuat setelah refresh.
  const VERSI = '48';
  const kaki = document.querySelector('.site-foot');
  if (kaki) kaki.insertAdjacentHTML('beforeend', ` <span class="tiny muted">· versi ${VERSI}</span>`);

  const A = {
    token: (store.get(KEY) || {}).token || '',
    data: null,
    tab: store.get('remidi_admin_tab', 'verif'),
    soalCache: {},    // asesmenId -> daftar soal + kunci
    fotoCache: {},    // fileId -> objectURL
    pw: null,         // daftar password (dimuat saat tab dibuka)
    f: { vStatus: 'MENUNGGU', vAses: '', vKelas: '', rKelas: '', rAses: '', rStat: [] }
  };

  const LABEL = {
    TUNTAS: 'Tuntas', TUNTAS_REMIDI: 'Tuntas (Remidi)', MENUNGGU: 'Menunggu Dikoreksi', DITOLAK: 'Foto Ditolak',
    DRAF: 'Sedang Mengunggah', REMIDI: 'Belum Tuntas', DITUTUP: 'Belum Tuntas (Ditutup)',
    DISETUJUI: 'Disetujui', BELUM_TUNTAS: 'Belum Tuntas'
  };
  const BADGE = {
    TUNTAS: 'b-ok', TUNTAS_REMIDI: 'b-ok', DISETUJUI: 'b-ok', MENUNGGU: 'b-tunggu', DRAF: 'b-tutup',
    DITOLAK: 'b-tolak', REMIDI: 'b-remidi', BELUM_TUNTAS: 'b-remidi', DITUTUP: 'b-tutup'
  };
  const badge = s => `<span class="badge ${BADGE[s] || ''}">${esc(LABEL[s] || s)}</span>`;
  const fmt = n => n === null || n === undefined || n === '' ? '-' : String(Math.round(n * 100) / 100).replace('.', ',');
  const asesNama = id => { const a = (A.data.asesmen || []).find(x => x.id === id); return a ? `${a.jenjang} · ${a.nama}` : id; };

  function gagal(e) {
    if (String(e && e.message).indexOf('SESI_HABIS') >= 0) {
      store.del(KEY); A.token = ''; toast('Sesi admin berakhir. Masuk lagi.', true); showLogin(); return true;
    }
    toast(e.message, true);
    return false;
  }

  // ------------------------------------------------------------
  // ANTREAN VERIFIKASI: keputusan disimpan di perangkat dulu, lalu dikirim berkala dalam satu permintaan
  // ------------------------------------------------------------
  const KEY_Q = 'remidi_admin_antrean';
  const Q = { isi: store.get(KEY_Q) || {}, jalan: false, gagal: 0, timer: null, baruKirim: [], seri: 0 };
  const jedaKirim = () => Math.min(60, Math.max(3, +store.get('remidi_admin_jeda', 8) || 8)) * 1000;
  const jumlahQ = () => Object.keys(Q.isi).length;
  const simpanQ = () => store.set(KEY_Q, Q.isi);

  function statusQ(mode) {
    const el = $('#qStat'), btn = $('#qKirim'), box = $('#qBox');
    if (!el || !box) return;
    if (!A.token) { box.hidden = true; return; }
    const n = jumlahQ();
    btn.hidden = !n || mode === 'kirim'; btn.disabled = Q.jalan;
    box.hidden = false;
    el.className = 'q-stat ' + (mode === 'kirim' ? 'is-kirim' : mode === 'gagal' && n ? 'is-gagal' : n ? 'is-antre' : 'is-ok');
    el.textContent = mode === 'kirim' ? 'Mengirim...'
      : mode === 'gagal' && n ? `Gagal, dicoba lagi (${n} belum terkirim)`
      : n ? `${n} belum terkirim` : 'Semua tersimpan ✓';
  }
  function jadwalQ(ms) {
    clearTimeout(Q.timer); Q.timer = null;
    if (jumlahQ()) Q.timer = setTimeout(kirimQ, ms === undefined ? jedaKirim() : ms);
  }
  /** Catat keputusan. Keputusan terbaru untuk pengumpulan yang sama menimpa yang lama. */
  function antreVerif(id, setuju, catatan) {
    Q.isi[id] = { id, setuju, catatan, t: Date.now() };
    simpanQ(); statusQ();
    if (!Q.timer && !Q.jalan) jadwalQ();
  }
  const muatanQ = items => items.map(({ id, setuju, catatan }) => ({ id, setuju, catatan }));
  async function kirimQ() {
    Q.timer = null;
    if (Q.jalan || !A.token) return;               // cegah dua kiriman bersamaan
    const items = Object.values(Q.isi);
    if (!items.length) { statusQ(); return; }
    Q.jalan = true; statusQ('kirim');
    let r;
    try {
      r = await api('adminVerifikasiBatch', { items: muatanQ(items) }, A.token);
    } catch (e) {
      Q.jalan = false;
      if (String(e.message).indexOf('SESI_HABIS') >= 0) { gagal(e); return; } // antrean tetap, dikirim setelah masuk lagi
      Q.gagal++; statusQ('gagal');
      jadwalQ(Math.min(60000, jedaKirim() * Math.pow(2, Q.gagal)));
      return;
    }
    // hapus dari antrean hanya yang terkirim dan belum diubah lagi selama pengiriman
    const selesai = Date.now();
    Q.baruKirim = Q.baruKirim.filter(x => selesai - x.selesai < 120000).concat(items.map(it => ({ ...it, selesai })));
    Q.seri++;
    items.forEach(it => { const kini = Q.isi[it.id]; if (kini && kini.t === it.t) delete Q.isi[it.id]; });
    simpanQ(); Q.gagal = 0; Q.jalan = false;
    if (r.gagal && r.gagal.length) toast(`${r.gagal.length} koreksi tidak bisa disimpan: ${r.gagal[0].pesan}`, true);
    statusQ();
    if (jumlahQ()) jadwalQ(); else segarkanDiam();
  }
  /** Muat ulang data di belakang layar tanpa mengganggu jendela/editor yang sedang terbuka. */
  function segarkanDiam() {
    if ($('.modal') || !['verif', 'rekap'].includes(A.tab) || A.memuat) { A.basi = true; return; }
    A.basi = false; muat(true);
  }
  /** Terapkan antrean ke data dari server, agar tampilan tidak kembali ke status lama. */
  function terapkanQ(mulai) {
    // termasuk keputusan yang terkirim selagi data ini sedang diambil
    Q.baruKirim.filter(x => x.selesai >= mulai).concat(Object.values(Q.isi)).forEach(it => {
      const p = (A.data.pengumpulan || []).find(x => x.id === it.id);
      if (p) { p.status = it.setuju ? 'DISETUJUI' : 'DITOLAK'; p.catatan = it.catatan; }
    });
  }
  function kirimBeacon() {
    const items = Object.values(Q.isi);
    if (!items.length || !A.token || !navigator.sendBeacon || !/^https?:\/\//.test(window.GAS_URL || '')) return;
    try {
      const body = JSON.stringify({ action: 'adminVerifikasiBatch', data: { items: muatanQ(items) }, token: A.token });
      navigator.sendBeacon(window.GAS_URL, new Blob([body], { type: 'text/plain;charset=utf-8' }));
    } catch (e) { }
    // antrean tidak dihapus: dikirim ulang saat aplikasi dibuka lagi (aman, tidak dobel)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') kirimBeacon();
    else if (jumlahQ()) kirimQ();
  });
  window.addEventListener('pagehide', kirimBeacon);
  // Kirim manual tanpa menunggu jeda otomatis
  $('#qKirim').onclick = () => {
    if (Q.jalan) { toast('Sedang mengirim, tunggu sebentar.'); return; }
    Q.gagal = 0;
    clearTimeout(Q.timer); Q.timer = null;
    kirimQ();
  };
  window.addEventListener('online', () => { if (jumlahQ()) { Q.gagal = 0; kirimQ(); } });

  $('#btnLogout').onclick = async () => {
    if (jumlahQ()) {
      const ok = await confirmBox({ title: 'Ada koreksi belum terkirim', body: `${jumlahQ()} keputusan masih tersimpan di perangkat ini dan akan dikirim saat Bapak/Ibu masuk lagi di perangkat yang sama. Tetap keluar?`, ok: 'Keluar' });
      if (!ok) return;
    }
    clearTimeout(Q.timer); Q.timer = null;
    store.del(KEY); A.token = ''; statusQ(); showLogin();
  };
  $('#btnRefresh').onclick = async e => {
    if (!A.data) return muat();
    const btn = e.currentTarget;
    setBusy(btn, true, 'Memperbarui...');
    const ok = await muat(true);
    setBusy(btn, false);
    if (ok) toast('Data sudah diperbarui.');
  };

  // ------------------------------------------------------------
  // LOGIN
  // ------------------------------------------------------------
  function showLogin() {
    $('#btnLogout').hidden = true; $('#btnRefresh').hidden = true;
    view.innerHTML = `
      <section class="login">
        <header class="page-head">
          <p class="eyebrow">Khusus guru</p>
          <h1>Masuk admin</h1>
          <p class="lead">Kelola soal, koreksi foto, dan rekap nilai remidi.</p>
        </header>
        <form class="form" id="f">
          <div class="field"><label class="lbl" for="s">Sandi admin</label>
            <input id="s" class="input" type="password" autocomplete="current-password" required></div>
          <button class="btn btn-primary btn-block btn-lg" id="b">Masuk</button>
        </form>
      </section>`;
    $('#s').focus();
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      setBusy($('#b'), true, 'Memeriksa...');
      try {
        const r = await api('adminLogin', { sandi: $('#s').value });
        A.token = r.token; store.set(KEY, { token: r.token });
        muat();
      } catch (er) { toast(er.message, true); setBusy($('#b'), false); }
    };
  }

  async function muat(diam) {
    $('#btnLogout').hidden = false; $('#btnRefresh').hidden = false;
    if (!diam) view.innerHTML = loading('Memuat data...');
    const mulai = Date.now();
    A.memuat = true;
    try {
      const data = await api('adminData', {}, A.token);
      if (!A.token) return false; // sudah keluar selagi memuat
      A.data = data;
      A.basi = false;
      terapkanQ(mulai);
      render();
      statusQ();
      if (jumlahQ() && !Q.jalan) jadwalQ(500); // kirim sisa antrean saat aplikasi dibuka
      return true;
    } catch (e) {
      // saat memperbarui di belakang layar, data lama tetap ditampilkan
      if (!gagal(e) && !diam) view.innerHTML = `<div class="notice err">${esc(e.message)}</div>`;
      return false;
    } finally { A.memuat = false; }
  }

  // ------------------------------------------------------------
  // KERANGKA TAB
  // ------------------------------------------------------------
  const TABS = [
    ['verif', 'Koreksi'], ['rekap', 'Rekap & Ekspor'], ['soal', 'Soal & Jadwal'],
    ['nilai', 'Impor Nilai'], ['wa', 'Verifikasi WA'], ['pw', 'Cek Password'], ['set', 'Pengaturan']
  ];
  // ------------------------------------------------------------
  // PANTAU PEKERJAAN BARU & NOMOR WA BARU (dicek berkala selama admin terbuka)
  // ------------------------------------------------------------
  let pantauJalan = false;
  const kunciPerlu = x => `${x.kelas}|${x.absen}`;
  /** Nomor yang belum terverifikasi DAN belum dikirimi kode dari perangkat ini. */
  const perluKirim = () => {
    const terkirim = store.get(KEY_WA_KIRIM, {}) || {};
    return (A.waPerlu || []).filter(x => !x.oto && terkirim[kunciPerlu(x)] !== x.kode);
  };
  function perbaruiBadge() {
    const tab = document.querySelector('.tab[data-t="wa"]');
    if (!tab) return;
    const n = perluKirim().length, c = tab.querySelector('.count');
    if (n) { if (c) c.textContent = n; else tab.insertAdjacentHTML('beforeend', `<span class="count" title="Nomor WA perlu divalidasi">${n}</span>`); }
    else if (c) c.remove();
  }
  /** Tandai nomor yang dipakai lebih dari satu siswa (setelah daftar di perangkat berubah). */
  function hitungGanda() {
    const pemakai = {};
    A.wa.forEach(s => { if (s.wa62) (pemakai[s.wa62] = pemakai[s.wa62] || []).push(s); });
    A.wa.forEach(s => { s.ganda = s.wa62 ? pemakai[s.wa62].filter(x => x !== s).map(x => `${x.kelas}/${x.absen} ${x.nama}`) : []; });
  }
  /** Masukkan nomor baru / yang baru terverifikasi ke daftar yang sudah dimuat, tanpa membaca ulang database SSO. */
  function gabungWA(perlu, sekarang) {
    if (!A.wa) return false;
    const peta = {};
    perlu.forEach(x => { peta[kunciPerlu(x)] = x; });
    let berubah = false;
    A.wa.forEach(s => {
      const x = peta[kunciPerlu(s)];
      if (x) {
        if (s.wa62 === x.wa62 && s.kode === x.kode && !!s.oto === !!x.oto && !s.verif) return;
        Object.assign(s, { wa62: x.wa62, wa: x.wa, kode: x.kode, oto: x.oto, verif: '' });
      } else {
        if (!s.kode || s.verif) return;
        Object.assign(s, { verif: sekarang.slice(0, 16), kode: '' }); // siswa sudah memasukkan kodenya
      }
      berubah = true;
    });
    if (berubah) hitungGanda();
    return berubah;
  }
  /** Gambar ulang tab yang sedang dibuka, asalkan tidak sedang ada jendela atau isian yang belum disimpan. */
  function gambarUlangWA() {
    if (!A.data || $('.modal')) return;
    if (A.tab === 'rekap') tabRekap();
    else if (A.tab === 'wa' && $('#wt') && !$('#wt').value.trim()) tabWA();
  }
  const sudahDiberitahu = new Set();
  /** Ada pekerjaan yang menunggu dikoreksi tetapi belum ada di layar? Ambil datanya di belakang layar. */
  function cekPekerjaan(antre) {
    if (!antre || !A.data) return;
    const ada = new Map(A.data.pengumpulan.map(p => [p.id, p.status]));
    const menunggu = antre.filter(id => !Q.isi[id]);
    const baru = menunggu.filter(id => ada.get(id) !== 'MENUNGGU');
    if (!baru.length) return;
    const belum = baru.filter(id => !sudahDiberitahu.has(id));
    if (belum.length) {
      belum.forEach(id => sudahDiberitahu.add(id));
      toast(`${belum.length} pekerjaan baru masuk.`);
    }
    const tab = document.querySelector('.tab[data-t="verif"]');
    if (tab) {
      const c = tab.querySelector('.count');
      if (c) c.textContent = menunggu.length; else tab.insertAdjacentHTML('beforeend', `<span class="count">${menunggu.length}</span>`);
    }
    segarkanDiam();
  }
  let sedangCek = false;
  async function pantau() {
    if (!A.token || document.hidden || sedangCek) return;
    sedangCek = true;
    const mulai = Date.now(), seri = Q.seri;
    try {
      const r = await api('adminCekWABaru', {}, A.token, 1);
      // hasil yang diambil sebelum ada perubahan dari halaman ini dilewati; dicek lagi pada putaran berikutnya
      if ((A.waUbah || 0) < mulai) {
        A.waPerlu = r.perlu;
        perbaruiBadge();
        if (gabungWA(r.perlu, r.sekarang)) gambarUlangWA();
      }
      if (seri === Q.seri && !Q.jalan && !A.memuat) cekPekerjaan(r.antre);
    } catch (e) { if (String(e.message).indexOf('SESI_HABIS') >= 0) gagal(e); }
    finally { sedangCek = false; }
  }
  function mulaiPantau() {
    if (pantauJalan) return;
    pantauJalan = true;
    setTimeout(pantau, 0);
    setInterval(pantau, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pantau(); });
  }
  function render() {
    mulaiPantau();
    const menunggu = A.data.pengumpulan.filter(p => p.status === 'MENUNGGU').length;
    view.innerHTML = `
      <div class="row between" style="margin-bottom:6px">
        <div><h1>Portal Remidi</h1><div class="small muted">Semester ${esc(A.data.pengaturan.SEMESTER)} · KKTP ${A.data.kktp}</div></div>
        <div class="row" style="gap:10px">
          <button class="btn btn-accent btn-sm" id="btnSiswa">Dashboard siswa</button>
          <a class="btn btn-ghost btn-sm" href="${esc(A.data.spreadsheetUrl)}" target="_blank" rel="noopener">Buka spreadsheet</a>
        </div>
      </div>
      <nav class="tabs" role="tablist">
        ${TABS.map(([k, l]) => `<button class="tab" role="tab" data-t="${k}" aria-selected="${A.tab === k}">${l}${k === 'verif' && menunggu ? `<span class="count">${menunggu}</span>` : ''}${k === 'wa' && perluKirim().length ? `<span class="count" title="Nomor WA perlu divalidasi">${perluKirim().length}</span>` : ''}</button>`).join('')}
      </nav>
      <section id="tabBody"></section>`;
    $$('.tab').forEach(b => b.onclick = () => { A.tab = b.dataset.t; store.set('remidi_admin_tab', A.tab); render(); if (A.basi && !jumlahQ()) segarkanDiam(); });
    $('#btnSiswa').onclick = dialogSiswa;
    ({ verif: tabVerif, rekap: tabRekap, soal: tabSoal, nilai: tabNilai, wa: tabWA, pw: tabPw, set: tabSet }[A.tab] || tabVerif)();
  }

  /** Dialog: buka portal siswa, atau masuk sebagai siswa tertentu tanpa password. */
  async function dialogSiswa() {
    const portal = location.href.replace(/admin\.html.*$/, '');
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="dsTitle">
      <h2 id="dsTitle" style="margin-top:0">Dashboard siswa</h2>
      <p class="small muted">Lihat portal persis seperti yang dilihat siswa. Terbuka di tab baru.</p>
      <div class="field"><label class="lbl" for="dsK">Kelas</label>
        <select class="input" id="dsK"><option value="">Pilih kelas</option>${A.data.kelas.map(k => `<option>${esc(k)}</option>`).join('')}</select></div>
      <div class="field"><label class="lbl" for="dsN">Nama siswa</label>
        <select class="input" id="dsN" disabled><option value="">Pilih kelas dulu</option></select></div>
      <div class="notice small" style="margin-bottom:14px">Masuk sebagai siswa berarti Bapak/Ibu bisa melihat dan mengerjakan atas nama siswa itu. Sesi berlaku 2 jam.</div>
      <div class="row" style="gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary grow" id="dsMasuk" disabled>Masuk sebagai siswa ini</button>
        <a class="btn btn-ghost grow" href="${esc(portal)}" target="_blank" rel="noopener">Buka halaman login siswa</a>
      </div>
      <button class="btn btn-ghost btn-sm mt" data-close style="width:100%">Tutup</button>
    </div>`;
    document.body.appendChild(m);
    const tutup = () => m.remove();
    $('[data-close]', m).onclick = tutup;
    m.addEventListener('click', e => { if (e.target === m) tutup(); });
    const selK = $('#dsK', m), selN = $('#dsN', m), btn = $('#dsMasuk', m);
    selK.onchange = async () => {
      selN.disabled = true; btn.disabled = true;
      selN.innerHTML = '<option value="">Memuat...</option>';
      try {
        if (!A.pw) A.pw = await api('adminPassword', {}, A.token);
        const list = A.pw.filter(x => x.kelas === selK.value).sort((a, b) => a.absen - b.absen);
        selN.innerHTML = '<option value="">Pilih nama</option>' + list.map(x => `<option value="${x.absen}">${x.absen}. ${esc(x.nama)}</option>`).join('');
        selN.disabled = !list.length;
      } catch (e) { gagal(e); selN.innerHTML = '<option value="">Gagal memuat</option>'; }
    };
    selN.onchange = () => { btn.disabled = !selN.value; };
    btn.onclick = async () => {
      // buka tab lebih dulu (agar tidak diblokir browser), lalu isi alamatnya setelah token didapat
      const w = window.open('', '_blank');
      setBusy(btn, true, 'Menyiapkan...');
      try {
        const r = await api('adminMasukSiswa', { kelas: selK.value, absen: +selN.value }, A.token);
        const sesi = btoa(unescape(encodeURIComponent(JSON.stringify(r))));
        const url = `${portal}#sesi=${encodeURIComponent(sesi)}`;
        if (w) w.location.href = url; else location.href = url;
        tutup();
      } catch (e) { if (w) w.close(); gagal(e); setBusy(btn, false); }
    };
  }

  const optKelas = (sel) => `<option value="">Semua kelas</option>` + A.data.kelas.map(k => `<option ${sel === k ? 'selected' : ''}>${esc(k)}</option>`).join('');
  /** Jenjang dari nama kelas: 'VII A' → 'VII', 'VIII F' → 'VIII'. */
  const jenjangKelas = k => String(k || '').trim().split(/\s+/)[0];
  /** Asesmen yang cocok dengan kelas (semua asesmen jika kelas kosong). */
  const asesKelas = kelas => A.data.asesmen.filter(a => !kelas || a.jenjang === jenjangKelas(kelas));
  /** Kosongkan pilihan asesmen yang tidak cocok dengan kelas yang baru dipilih. */
  const cocokAses = (id, kelas) => (id && !asesKelas(kelas).some(a => a.id === id)) ? '' : id;
  const optAses = (sel, semua = true, kelas = '') => (semua ? `<option value="">Semua asesmen</option>` : '') +
    asesKelas(kelas).map(a => `<option value="${a.id}" ${sel === a.id ? 'selected' : ''}>${esc(a.jenjang + ' · ' + a.nama)}</option>`).join('');

  // ------------------------------------------------------------
  // TAB VERIFIKASI
  // ------------------------------------------------------------
  function tabVerif() {
    const f = A.f;
    const body = $('#tabBody');
    const list = A.data.pengumpulan
      .filter(p => !f.vStatus || p.status === f.vStatus)
      .filter(p => !f.vAses || p.asesmen === f.vAses)
      .filter(p => !f.vKelas || p.kelas === f.vKelas)
      .sort((a, b) => f.vStatus === 'MENUNGGU' ? (a.waktu < b.waktu ? -1 : 1) : (a.waktu > b.waktu ? -1 : 1));
    body.innerHTML = `
      <div class="filters">
        <select class="input" id="fs">
          ${[['MENUNGGU', 'Menunggu dikoreksi'], ['DISETUJUI', 'Disetujui'], ['DITOLAK', 'Ditolak'], ['BELUM_TUNTAS', 'Belum tuntas'], ['DRAF', 'Sedang mengunggah'], ['', 'Semua status']]
            .map(([v, l]) => `<option value="${v}" ${f.vStatus === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <select class="input" id="fa">${optAses(f.vAses, true, f.vKelas)}</select>
        <select class="input" id="fk">${optKelas(f.vKelas)}</select>
      </div>
      ${list.length ? `<div class="table-wrap"><table class="tbl">
        <thead><tr><th>Waktu</th><th>Kelas</th><th>Abs</th><th>Nama</th><th>Asesmen</th><th>Ke-</th><th>Nilai PG</th><th>Foto</th><th>Status</th></tr></thead>
        <tbody>${list.map(p => `<tr class="click" data-id="${p.id}">
          <td class="small">${esc(p.waktu)}</td><td>${esc(p.kelas)}</td><td class="num">${p.absen}</td><td>${esc(p.nama)}</td>
          <td>${esc(asesNama(p.asesmen))}</td><td class="num">${p.percobaan}</td><td class="num"><b>${fmt(p.nilai)}</b></td>
          <td class="num">${p.foto.length}</td><td>${badge(p.status)}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="card soft muted">Tidak ada data untuk filter ini.</div>`}`;
    $('#fs').onchange = e => { f.vStatus = e.target.value; tabVerif(); };
    $('#fa').onchange = e => { f.vAses = e.target.value; tabVerif(); };
    $('#fk').onchange = e => { f.vKelas = e.target.value; f.vAses = cocokAses(f.vAses, f.vKelas); tabVerif(); };
    $$('tr[data-id]', body).forEach(tr => tr.onclick = () => detail(tr.dataset.id, list.map(x => x.id)));
  }

  async function soalDengan(asesId) {
    if (!A.soalCache[asesId]) A.soalCache[asesId] = (await api('adminSoal', { asesmen: asesId }, A.token)).soal;
    return A.soalCache[asesId];
  }

  // Foto diambil LANGSUNG dari server gambar Google Drive (folder dibagikan "siapa saja yang punya link: Pelihat").
  // Jika gagal (misal akses folder ditutup), otomatis kembali lewat Apps Script.
  const LEBAR_FOTO = 1600;
  const fotoLangsung = fileId => `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=w${LEBAR_FOTO}`;
  let gagalLangsung = 0; // 3x gagal berturut-turut -> sesi ini pakai Apps Script saja

  function muatGambar(url, batasMs) {
    return new Promise((ok, no) => {
      const img = new Image();
      const t = setTimeout(() => { img.src = ''; no(new Error('Waktu habis')); }, batasMs);
      img.onload = () => { clearTimeout(t); img.naturalWidth > 1 ? ok(url) : no(new Error('Gambar kosong')); };
      img.onerror = () => { clearTimeout(t); no(new Error('Gagal memuat')); };
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    });
  }
  function fotoLewatScript(id, fileId) {
    return api('adminFoto', { id, fileId }, A.token).then(r => {
      const bin = atob(r.base64); const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([arr], { type: r.mime }));
    });
  }
  /** Ambil satu foto (disimpan di cache; permintaan yang sama tidak diulang). */
  function fotoUrl(id, fileId) {
    if (A.fotoCache[fileId]) return A.fotoCache[fileId];
    const janji = (gagalLangsung >= 3 ? Promise.reject(new Error('lewati')) : muatGambar(fotoLangsung(fileId), 15000))
      .then(url => { gagalLangsung = 0; return url; })
      .catch(e => { if (e.message !== 'lewati') gagalLangsung++; return fotoLewatScript(id, fileId); });
    A.fotoCache[fileId] = janji;
    janji.catch(() => { delete A.fotoCache[fileId]; });
    return janji;
  }
  const idFoto = u => (String(u).match(/[-\w]{25,}/) || [])[0];
  /** Muat foto beberapa siswa berikutnya di belakang layar. */
  function siapkanFoto(daftar) {
    const antre = [];
    (daftar || []).forEach(p => { if (p && p.foto) p.foto.map(idFoto).filter(Boolean).forEach(f => antre.push([p.id, f])); });
    const jalan = async () => { while (antre.length) { const [pid, f] = antre.shift(); try { await fotoUrl(pid, f); } catch (e) { } } };
    for (let i = 0; i < 4; i++) jalan();
  }

  async function detail(id, urutan) {
    const p = A.data.pengumpulan.find(x => x.id === id);
    if (!p) return;
    const m = document.createElement('div');
    m.className = 'modal';
    const idx = urutan.indexOf(id);
    const bisaVerif = ['MENUNGGU', 'DISETUJUI', 'DITOLAK'].includes(p.status);
    m.innerHTML = `<div class="modal-box big">
      <div class="row between">
        <div><h2 style="margin:0">${esc(p.nama)}</h2>
          <div class="small muted">${esc(p.kelas)} · No. ${p.absen} · ${esc(asesNama(p.asesmen))} · percobaan ke-${p.percobaan} · ${esc(p.waktu)}</div></div>
        <div class="row">
          <button class="btn btn-ghost btn-sm" data-nav="-1" ${idx <= 0 ? 'disabled' : ''}>← Sebelumnya</button>
          <button class="btn btn-ghost btn-sm" data-nav="1" ${idx >= urutan.length - 1 ? 'disabled' : ''}>Berikutnya →</button>
          <button class="btn btn-ghost btn-sm" data-close>Tutup</button>
        </div>
      </div>
      <div class="verif-grid mt">
        <div>
          <h3>Foto pekerjaan (${p.foto.length})</h3>
          <div class="photos" id="photos">${p.foto.length ? p.foto.map((u, i) => `<div class="photo-slot" data-slot="${i}">${loading('Memuat foto ' + (i + 1) + '...')}</div>`).join('') : '<div class="card soft muted">Belum ada foto.</div>'}</div>
          ${p.folder ? `<a class="small" href="${esc(p.folder)}" target="_blank" rel="noopener">Buka folder di Google Drive</a>` : ''}
        </div>
        <div>
          <div class="stats" style="grid-template-columns:1fr 1fr">
            <div class="stat"><div class="v">${fmt(p.nilai)}</div><div class="l">Nilai PG (${p.benar ?? '-'} / ${p.jumlah ?? '-'} benar)</div></div>
            <div class="stat"><div class="v" style="font-size:16px;padding-top:6px">${badge(p.status)}</div><div class="l">Status</div></div>
          </div>
          <h3>Jawaban siswa</h3>
          <div id="ans">${loading('Memuat kunci...')}</div>
          ${bisaVerif ? `
          <div class="field mt"><label class="lbl" for="cat">Catatan untuk siswa <span class="tiny">(wajib jika ditolak)</span></label>
            <textarea id="cat" class="input" rows="3" placeholder="Contoh: Foto halaman 2 buram, tolong foto ulang dengan cahaya terang.">${esc(p.catatan)}</textarea></div>
          <div class="row">
            <button class="btn btn-danger grow" id="tolak">Tolak, minta foto ulang</button>
            <button class="btn btn-ok grow" id="setuju">Setujui (nilai akhir ${A.data.kktp})</button>
          </div>
          ${p.verif ? `<div class="tiny mt">Terakhir dikoreksi ${esc(p.verif)}</div>` : ''}` :
          `<div class="notice mt">${p.status === 'BELUM_TUNTAS' ? 'Nilai PG di bawah KKTP, jadi siswa mengulang. Tidak perlu dikoreksi.' : 'Siswa belum menyelesaikan pengiriman foto.'}</div>`}
        </div>
      </div></div>`;
    document.body.appendChild(m);
    const tutup = () => {
      m.remove();
      setTimeout(() => { if (A.basi && !jumlahQ() && !$('.modal')) segarkanDiam(); }, 0);
    };
    $('[data-close]', m).onclick = tutup;
    m.addEventListener('click', e => { if (e.target === m) tutup(); });
    $$('[data-nav]', m).forEach(b => b.onclick = () => { tutup(); detail(urutan[idx + +b.dataset.nav], urutan); });

    // jawaban vs kunci
    soalDengan(p.asesmen).then(soal => {
      const jw = p.jawaban.split('');
      $('#ans', m).innerHTML = `<div class="ans-grid">${soal.map((s, i) => {
        const j = jw[i] || '-'; const ok = j === s.kunci;
        return `<div class="ans ${ok ? 'ok' : 'no'}"><span class="tiny">No ${i + 1}</span><b>${esc(j)}</b><span class="tiny">kunci ${esc(s.kunci)}</span></div>`;
      }).join('')}</div>`;
    }).catch(e => { $('#ans', m).innerHTML = `<div class="notice err">${esc(e.message)}</div>`; });

    // semua foto dimuat bersamaan, lalu foto siswa berikutnya disiapkan di belakang layar
    Promise.allSettled(p.foto.map(async (u, i) => {
      const slot = $(`[data-slot="${i}"]`, m);
      try {
        const url = await fotoUrl(p.id, idFoto(u));
        if (!slot.isConnected) return;
        slot.innerHTML = `<img src="${url}" alt="Foto ${i + 1}" decoding="async" referrerpolicy="no-referrer">`;
        $('img', slot).onclick = () => viewer(url, `${p.nama} · foto ${i + 1}`);
      } catch (e) {
        if (slot.isConnected) slot.innerHTML = `<div class="small muted" style="padding:16px">Gagal memuat. <a href="${esc(u)}" target="_blank" rel="noopener">Buka di Drive</a></div>`;
      }
    })).then(() => {
      // siapkan foto 3 siswa berikutnya dalam urutan
      const berikut = urutan.slice(idx + 1, idx + 4).map(x => A.data.pengumpulan.find(y => y.id === x));
      if (m.isConnected) siapkanFoto(berikut);
    });

    if (bisaVerif) {
      // Keputusan langsung tampil tersimpan; pengiriman ke server lewat antrean di belakang layar.
      const aksi = (setuju) => {
        const catatan = $('#cat', m).value;
        if (!setuju && !catatan.trim()) { toast('Tulis alasan penolakan agar siswa tahu apa yang harus diperbaiki.', true); $('#cat', m).focus(); return; }
        antreVerif(p.id, setuju, catatan);
        [p, A.data.pengumpulan.find(x => x.id === p.id)].forEach(x => { if (x) { x.status = setuju ? 'DISETUJUI' : 'DITOLAK'; x.catatan = catatan; } });
        toast(setuju ? 'Disetujui.' : 'Ditolak. Siswa diminta unggah ulang foto.');
        tutup();
        render();
        const next = urutan[idx + 1];
        if (next && A.f.vStatus === 'MENUNGGU') {
          const sisa = A.data.pengumpulan.filter(x => x.status === 'MENUNGGU').map(x => x.id);
          if (sisa.includes(next)) detail(next, urutan.filter(x => sisa.includes(x)));
        }
      };
      $('#setuju', m).onclick = () => aksi(true);
      $('#tolak', m).onclick = () => aksi(false);
    }
  }

  // ------------------------------------------------------------
  // TAB REKAP
  // ------------------------------------------------------------
  /** Kelompok status untuk filter rekap. */
  const GRUP = {
    belum: { label: 'Belum mengerjakan', cek: r => ['REMIDI', 'DITUTUP'].includes(r.status) && !r.percobaan },
    coba: { label: 'Sudah mencoba, belum tuntas', cek: r => ['REMIDI', 'DITUTUP'].includes(r.status) && r.percobaan > 0 },
    draf: { label: 'Sedang mengunggah foto', cek: r => r.status === 'DRAF' },
    tolak: { label: 'Foto ditolak', cek: r => r.status === 'DITOLAK' },
    tunggu: { label: 'Menunggu dikoreksi', cek: r => r.status === 'MENUNGGU' },
    tuntas: { label: 'Tuntas', cek: r => ['TUNTAS', 'TUNTAS_REMIDI'].includes(r.status) }
  };

  /** Filter status Rekap boleh lebih dari satu (daftar kunci GRUP); kosong = semua status. */
  const cocokStat = (r, pilih) => !pilih || !pilih.length || pilih.some(k => GRUP[k].cek(r));
  const labelStat = pilih => (pilih || []).map(k => GRUP[k].label).join(' + ');

  const portal = location.href.replace(/admin\.html.*$/, '');
  /** Perlu diingatkan? (belum tuntas dan tidak sedang menunggu koreksi) */
  const perluIngat = r => !GRUP.tuntas.cek(r) && !GRUP.tunggu.cek(r);
  /** Keterangan satu remidi untuk pesan pengingat. */
  /** Batas waktu remidi untuk anak ini (perpanjangan khusus bila ada). */
  const batasIngat = r => {
    const a = (A.data.asesmen || []).find(x => x.id === r.asesmenId) || {};
    const bk = (A.data.bukaKhusus || []).find(b => b.asesmen === r.asesmenId && b.kelas === r.kelas && b.absen === r.absen);
    return (bk && bk.sampai) || a.tutup || '';
  };
  const ketIngat = r => {
    const batas = batasIngat(r);
    const tutup = r.status === 'DITUTUP';
    const ekor = tutup ? ' (waktunya sudah ditutup, balas pesan ini kalau ingin dibuka lagi)' : batas ? ` (batas ${tglJam(batas)})` : '';
    if (GRUP.belum.cek(r)) return { teks: `belum dikerjakan${ekor}`, tutup };
    if (GRUP.coba.cek(r)) return { teks: `nilai masih ${fmt(r.nilaiRemidi)}, belum mencapai ${A.data.kktp}, ayo coba lagi${ekor}`, tutup };
    if (GRUP.draf.cek(r)) return { teks: `foto pekerjaan belum selesai dikirim${ekor}`, tutup };
    if (GRUP.tolak.cek(r)) {
      const p = (A.data.pengumpulan || []).filter(x => x.asesmen === r.asesmenId && x.kelas === r.kelas && x.absen === r.absen && x.status === 'DITOLAK')
        .sort((a, b) => a.waktu < b.waktu ? 1 : -1)[0];
      const catatan = p ? String(p.catatan || '').replace(/\s+/g, ' ').trim() : '';
      const cat = catatan ? ` (catatan Bapak: "${catatan}")` : '';
      return { teks: `foto pekerjaanmu ditolak, tolong unggah ulang foto yang jelas${cat}${ekor}`, tutup };
    }
    if (GRUP.tunggu.cek(r)) return { teks: 'pekerjaanmu sudah Bapak terima dan sedang dikoreksi, tunggu ya', tutup: true };
    if (GRUP.tuntas.cek(r)) return { teks: 'sudah tuntas, selamat ya', tutup: true };
    return { teks: '', tutup };
  };
  /** Kode isian untuk pesan buatan guru (Pengaturan → Isi pesan pengingat WA). */
  const KODE_ISIAN = [
    ['isi', 'Isi pengingat standar: satu remidi → "Remidi *ASAS* kamu: …", beberapa remidi → "Kamu masih punya 3 remidi …" lalu daftarnya (lengkap dengan status, catatan Bapak, dan batas)', 'Kamu masih punya 2 remidi yang perlu diselesaikan:\n1. *Bilangan*: foto pekerjaanmu ditolak … (batas 12 Des 2026, 12.00 WIB)\n2. *Rasio*: belum dikerjakan (batas 12 Des 2026, 12.00 WIB)'],
    ['ajakan', 'Kalimat ajakan membuka portal. Otomatis kosong bila semua remidi di pesan itu sudah ditutup/tuntas', 'Buka https://…/portal-remidi/ lalu masuk dengan password SSO-mu.'],
    ['nama', 'Nama panggilan anak (atau nama lengkap bila panggilan kosong)', 'Alycia'],
    ['nama_lengkap', 'Nama lengkap anak', 'ALYCIA AURALYA PRISCILIA'],
    ['kelas', 'Kelas anak', 'VII A'],
    ['absen', 'Nomor absen', '1'],
    ['daftar', 'Daftar remidi + keadaannya (belum dikerjakan, nilai kurang, foto ditolak beserta catatan Bapak, dll.) lengkap dengan batas', '1. *ASAS*: belum dikerjakan (batas 12 Des 2026, 10.00 WIB)'],
    ['remidi', 'Nama remidinya saja, dipisah koma', 'ASAS, Rasio'],
    ['jumlah', 'Banyaknya remidi di pesan itu', '2'],
    ['batas', 'Batas waktu paling awal dari remidi di pesan itu', '12 Des 2026, 10.00 WIB'],
    ['link', 'Alamat portal remidi', 'https://…/portal-remidi/']
  ];
  /** Pesan standar (dipakai bila guru belum mengubahnya). Hasilnya sama dengan pesan pengingat versi sebelumnya. */
  const TEMPLATE_BAWAAN = 'Halo {nama}, ini Pak Puguh.\n{isi}\n\n{ajakan}';
  /** Isi kode {…} di pesan untuk satu anak. Kode yang tidak dikenal dibiarkan apa adanya. */
  const isiTemplate = (tpl, list, s) => {
    const r0 = list[0];
    const bts = list.map(batasIngat).filter(Boolean).sort()[0];
    const isi = list.length === 1
      ? `Remidi *${r0.asesmen}* kamu: ${ketIngat(r0).teks}.`
      : `${list.every(perluIngat) ? `Kamu masih punya ${list.length} remidi yang perlu diselesaikan:` : 'Ini kabar remidi kamu:'}\n`
        + list.map((r, i) => `${i + 1}. *${r.asesmen}*: ${ketIngat(r).teks}`).join('\n');
    const nilai = {
      isi, ajakan: list.some(r => !ketIngat(r).tutup) ? `Buka ${portal} lalu masuk dengan password SSO-mu.` : '',
      nama: (s && s.panggilan) || r0.nama, nama_lengkap: r0.nama, kelas: r0.kelas, absen: String(r0.absen),
      daftar: list.map((r, i) => `${i + 1}. *${r.asesmen}*: ${ketIngat(r).teks}`).join('\n'),
      remidi: list.map(r => r.asesmen).join(', '), jumlah: String(list.length),
      batas: bts ? tglJam(bts) : '-', link: portal
    };
    return tpl.replace(/\{([a-z_]+)\}/gi, (m, k) => Object.prototype.hasOwnProperty.call(nilai, k.toLowerCase()) ? nilai[k.toLowerCase()] : m)
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); // rapikan baris kosong bila {ajakan} kosong
  };
  /** Pesan pengingat untuk satu anak, berisi satu atau beberapa remidi. Memakai pesan buatan guru bila ada. */
  const pesanIngat = (list, s) => {
    const tpl = ((A.data && A.data.pengaturan) || {}).TEMPLATE_WA;
    return isiTemplate(tpl || TEMPLATE_BAWAAN, list, s);
  };
  /** Dialog: perbaiki nilai ulangan (nilai asli) satu siswa pada satu asesmen. */
  function dialogUbahNilai(r) {
    const a = A.data.asesmen.find(x => x.id === r.asesmenId);
    if (!a) return;
    const K = A.data.kktp;
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="unT">
      <h2 id="unT" style="margin-top:0">Ubah nilai ulangan</h2>
      <p class="small muted">${esc(r.kelas)} · ${r.absen}. <b>${esc(r.nama)}</b><br>${esc(a.jenjang + ' · ' + a.nama)} · nilai sekarang <b>${fmt(r.nilaiAsli)}</b></p>
      <form id="unF" novalidate>
        <div class="field"><label class="lbl" for="unN">Nilai baru (0–100)</label>
          <input class="input num" id="unN" inputmode="decimal" autocomplete="off" value="${fmt(r.nilaiAsli)}"></div>
        <p class="small" id="unKet" role="status" style="min-height:1.5em"></p>
        <div class="row" style="justify-content:flex-end;gap:10px">
          <button class="btn btn-ghost" type="button" data-close>Batal</button>
          <button class="btn btn-primary" id="unS">Simpan nilai</button>
        </div>
      </form></div>`;
    document.body.appendChild(m);
    const tutup = () => m.remove();
    $('[data-close]', m).onclick = tutup;
    const inp = $('#unN', m), ket = $('#unKet', m);
    const baca = () => {
      const t = inp.value.trim().replace(',', '.');
      const n = /^\d{1,3}(\.\d+)?$/.test(t) ? +t : NaN;
      return n >= 0 && n <= 100 ? n : null;
    };
    inp.oninput = () => {
      const n = baca();
      ket.textContent = n === null ? (inp.value.trim() ? 'Isi angka 0 sampai 100.' : '')
        : n >= K ? `Tuntas (KKTP ${K}), tidak perlu remidi.` : `Di bawah KKTP ${K}, siswa remidi.`;
      $('#unS', m).disabled = n === null || n === r.nilaiAsli;
    };
    inp.oninput();
    inp.focus(); inp.select();
    $('#unF', m).onsubmit = async e => {
      e.preventDefault();
      const n = baca();
      if (n === null || n === r.nilaiAsli) return;
      const btn = $('#unS', m);
      setBusy(btn, true, 'Menyimpan...');
      try {
        const h = await api('adminImporNilai', { jenjang: a.jenjang, asesmen: a.nama, baris: [{ kelas: r.kelas, absen: r.absen, nama: r.nama, nilai: n }] }, A.token);
        if (!h.berhasil) throw new Error('Nilai tidak tersimpan.');
        await muat(true); // status & nilai akhir dihitung ulang oleh server
        tutup();
        toast(`Nilai ${r.nama} menjadi ${fmt(n)}.`);
      } catch (er) { if (gagal(er)) tutup(); else setBusy(btn, false); }
    };
  }

  const KEY_INGAT = 'remidi_admin_ingat'; // { 'kelas|absen|asesmenId': milidetik } pengingat terakhir dari perangkat ini
  function tabRekap() {
    const f = A.f;
    // Nomor WA siswa (dari SSO) dimuat di belakang layar untuk tombol "Ingatkan".
    if (!A.wa && !A.waMuat && !A.waGagal) {
      A.waMuat = api('adminDaftarWA', {}, A.token)
        .then(d => { A.wa = d; A.waGagal = ''; if (A.tab === 'rekap') tabRekap(); })
        .catch(e => { A.waGagal = e.message || 'Gagal memuat'; if (A.tab === 'rekap') tabRekap(); })
        .finally(() => { A.waMuat = null; });
    }
    const waMap = {};
    (A.wa || []).forEach(s => { waMap[`${s.kelas}|${s.absen}`] = s; });
    const perKelas = A.data.rekap.filter(r => (!f.rKelas || r.kelas === f.rKelas) && (!f.rAses || r.asesmenId === f.rAses));
    // daftar siswa untuk filter per anak
    const daftarSiswa = [...new Map(perKelas.map(r => [`${r.kelas}|${r.absen}`, r])).values()]
      .sort((a, b) => a.kelas < b.kelas ? -1 : a.kelas > b.kelas ? 1 : a.absen - b.absen);
    if (f.rSiswa && !daftarSiswa.some(r => `${r.kelas}|${r.absen}` === f.rSiswa)) f.rSiswa = '';
    const dasar = perKelas.filter(r => !f.rSiswa || `${r.kelas}|${r.absen}` === f.rSiswa);
    const rows = dasar.filter(r => cocokStat(r, f.rStat));
    const n = k => dasar.filter(GRUP[k].cek).length;
    const kartu = (k, label, cls = '') => `<button type="button" class="stat stat-btn ${cls}" data-stat="${k}" aria-pressed="${f.rStat.includes(k)}">
        <div class="v">${n(k)}</div><div class="l">${label}</div></button>`;
    const kunciIngat = r => `${r.kelas}|${r.absen}|${r.asesmenId}`;
    /** Semua remidi anak ini, apa pun statusnya (tidak terpengaruh filter asesmen/status). */
    const remidiAnak = r => A.data.rekap.filter(x => x.kelas === r.kelas && x.absen === r.absen);
    const catatIngat = list => {
      const log = store.get(KEY_INGAT, {}) || {};
      list.forEach(r => { log[kunciIngat(r)] = Date.now(); });
      store.set(KEY_INGAT, log);
    };
    /** Waktu pengingat → milidetik. Catatan lama di perangkat ini berbentuk "dd/MM HH.mm" (tanpa tahun). */
    const waktuIngat = v => {
      if (!v) return 0;
      if (typeof v === 'number') return v;
      const x = String(v).match(/^(\d\d)\/(\d\d) (\d\d)\.(\d\d)$/);
      if (x) {
        const d = new Date(new Date().getFullYear(), x[2] - 1, +x[1], +x[3], +x[4]);
        if (d.getTime() > Date.now() + 60000) d.setFullYear(d.getFullYear() - 1);
        return d.getTime();
      }
      return Date.parse(String(v).replace(' ', 'T') + '+07:00') || 0; // waktu dari Log WA (WIB)
    };
    /** "25 menit lalu", "3 jam 10 menit lalu", "50 jam lalu". */
    const lamaSejak = t => {
      const menit = Math.max(0, Math.floor((Date.now() - t) / 60000));
      if (menit < 1) return 'baru saja';
      if (menit < 60) return `${menit} menit lalu`;
      const jam = Math.floor(menit / 60);
      return `${jam} jam${jam < 24 && menit % 60 ? ` ${menit % 60} menit` : ''} lalu`;
    };
    const tombolIngat = (r, i) => {
      if (!A.wa) return A.waGagal ? '<span class="tiny" style="color:var(--danger)">Nomor gagal dimuat</span>' : '<span class="tiny muted">memuat nomor…</span>';
      const s = waMap[`${r.kelas}|${r.absen}`];
      if (!s) return '<span class="tiny muted">Tidak ada di SSO</span>';
      if (!s.wa62) return `<span class="tiny muted">Belum ada nomor</span> <button class="btn btn-ghost btn-sm" data-isi="${i}">Isi nomor</button>`;
      const sudah = (store.get(KEY_INGAT, {}) || {})[kunciIngat(r)];
      const banyak = remidiAnak(r).length;
      const perlu = perluIngat(r);
      const label = perlu ? (sudah ? 'Ingatkan lagi' : 'Ingatkan') : (sudah ? 'Kirim pesan lagi' : 'Kirim pesan');
      return `<button class="btn ${sudah || !perlu ? 'btn-ghost' : 'btn-primary'} btn-sm" data-ingat="${i}" title="${esc(s.wa)}">${label}</button>`
        + (banyak > 1 ? ` <button class="btn btn-accent btn-sm" data-gabung="${i}" title="Satu pesan untuk beberapa remidi anak ini">Gabung (${banyak})</button>` : '')
        + (s.verif ? '' : '<div class="tiny muted">nomor belum terverifikasi</div>')
        + (sudah ? `<div class="tiny muted">diingatkan ${esc(lamaSejak(waktuIngat(sudah)))}</div>` : '');
    };
    /** Dialog: pilih remidi mana saja yang dimasukkan ke satu pesan. */
    const dialogGabung = r => {
      const s = waMap[`${r.kelas}|${r.absen}`];
      const list = remidiAnak(r);
      const log = store.get(KEY_INGAT, {}) || {};
      const m = document.createElement('div');
      m.className = 'modal';
      m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="gbT">
        <h2 id="gbT" style="margin-top:0">Ingatkan ${esc(s.panggilan || r.nama)}</h2>
        <p class="small muted">${esc(r.kelas)} · No. ${r.absen} · ${esc(r.nama)} · WA ${esc(s.wa)}</p>
        <div class="field"><div class="lbl">Remidi yang diingatkan</div>
          ${list.map((x, i) => `<label class="row" style="gap:10px;align-items:flex-start;margin:8px 0;cursor:pointer">
            <input type="checkbox" data-pilih="${i}" ${perluIngat(x) || list.every(y => !perluIngat(y)) ? 'checked' : ''} style="margin-top:4px">
            <span><b>${esc(x.asesmen)}</b> <span class="small muted">· ${esc(ketIngat(x).teks)}</span>${log[kunciIngat(x)] ? `<span class="tiny muted"> · diingatkan ${esc(lamaSejak(waktuIngat(log[kunciIngat(x)])))}</span>` : ''}</span>
          </label>`).join('')}
        </div>
        <div class="field"><div class="lbl">Pratinjau pesan</div>
          <pre class="small" id="gbPrev" style="white-space:pre-wrap;margin:0;padding:12px 14px;border-radius:12px;background:var(--bg);box-shadow:var(--inset-sm);font-family:inherit"></pre></div>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary grow" id="gbKirim">Buka WhatsApp</button>
          <button class="btn btn-ghost" data-close>Batal</button>
        </div>
      </div>`;
      document.body.appendChild(m);
      const tutup = () => m.remove();
      $('[data-close]', m).onclick = tutup;
      m.addEventListener('click', e => { if (e.target === m) tutup(); });
      const pilihan = () => $$('[data-pilih]', m).filter(c => c.checked).map(c => list[+c.dataset.pilih]);
      const segar = () => {
        const pl = pilihan();
        $('#gbPrev', m).textContent = pl.length ? pesanIngat(pl, s) : 'Pilih minimal satu remidi.';
        $('#gbKirim', m).disabled = !pl.length;
        $('#gbKirim', m).textContent = pl.length > 1 ? `Buka WhatsApp (${pl.length} remidi)` : 'Buka WhatsApp';
      };
      $$('[data-pilih]', m).forEach(c => c.onchange = segar);
      segar();
      $('#gbKirim', m).onclick = () => {
        const pl = pilihan();
        window.open(`https://wa.me/${s.wa62}?text=${encodeURIComponent(pesanIngat(pl, s))}`, '_blank', 'noopener');
        catatIngat(pl);
        tutup();
        tabRekap();
      };
    };
    /** Dialog: kirim pengingat otomatis ke banyak siswa lewat Fonnte (dari nomor WA guru). */
    const dialogMassal = () => {
      const m = document.createElement('div');
      m.className = 'modal';
      m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="fmT" style="max-width:760px">
        <h2 id="fmT" style="margin-top:0">Kirim pengingat otomatis</h2>
        <p class="small muted" style="margin-top:-6px">Pesan dikirim dari nomor WhatsApp Bapak lewat Fonnte, satu per satu dengan jeda 10–20 detik.</p>
        <div id="fmIsi"><p class="muted small">Memeriksa sambungan Fonnte…</p></div>
      </div>`;
      document.body.appendChild(m);
      const tutup = () => { m.remove(); tabRekap(); };
      m.addEventListener('click', e => { if (e.target === m && !kirimJalan) tutup(); });
      let st = null, kirimJalan = false, cakupan = f.rAses || '', pratinjau = '';
      const pilihSiswa = {}; // 'kelas|absen' -> false bila dicentang lepas
      const asesTersedia = asesKelas(f.rKelas);
      /** Pengingat terakhir untuk seorang anak: dari Log WA (Fonnte) atau dari perangkat ini, mana yang terbaru. */
      const terakhirAnak = k => {
        const log = store.get(KEY_INGAT, {}) || {};
        const lokal = Object.keys(log).filter(x => x.startsWith(k + '|')).map(x => waktuIngat(log[x]));
        return Math.max(0, waktuIngat(st && st.terakhir && st.terakhir[k]), ...lokal);
      };
      /** Daftar calon: per siswa, remidi yang masuk cakupan (mengikuti filter kelas, status, dan siswa di Rekap). */
      const calon = () => {
        const cek = f.rStat.length ? r => cocokStat(r, f.rStat) : perluIngat;
        const per = new Map();
        A.data.rekap.filter(r => (!f.rKelas || r.kelas === f.rKelas) && (!f.rSiswa || `${r.kelas}|${r.absen}` === f.rSiswa)
          && (!cakupan || r.asesmenId === cakupan) && cek(r))
          .forEach(r => { const k = `${r.kelas}|${r.absen}`; if (!per.has(k)) per.set(k, []); per.get(k).push(r); });
        return [...per.entries()].map(([k, list]) => {
          const s = waMap[k];
          let alasan = '';
          if (!s) alasan = 'tidak ada di SSO';
          else if (!s.wa62) alasan = 'belum ada nomor';
          else if (!s.verif) alasan = 'nomor belum terverifikasi';
          return { k, list, s, alasan, r: list[0], terakhir: terakhirAnak(k) };
        }).sort((a, b) => a.r.kelas < b.r.kelas ? -1 : a.r.kelas > b.r.kelas ? 1 : a.r.absen - b.r.absen);
      };
      const segar = () => {
        const isi = $('#fmIsi', m);
        if (!st) return;
        if (st.galat) {
          isi.innerHTML = `<div class="notice err small">${esc(st.galat)}</div>
            <div class="row" style="margin-top:14px"><button class="btn btn-ghost" data-close>Tutup</button></div>`;
          $('[data-close]', m).onclick = tutup;
          return;
        }
        const daftar = calon();
        const bisa = daftar.filter(c => !c.alasan);
        const dipilih = bisa.filter(c => pilihSiswa[c.k] !== false);
        if (!pratinjau || !dipilih.some(c => c.k === pratinjau)) pratinjau = dipilih[0] ? dipilih[0].k : '';
        const lihat = dipilih.find(c => c.k === pratinjau);
        const lebih = dipilih.length > st.maks;
        isi.innerHTML = `
          ${st.aktif ? '' : `<div class="notice err small" style="margin-bottom:12px">Token Fonnte belum dipasang. Isi dulu di tab <b>Pengaturan</b> → kartu WhatsApp otomatis (Fonnte).</div>`}
          <div class="field"><div class="lbl">Remidi yang diingatkan</div>
            <select class="input" id="fmCak">
              <option value="">Semua remidi yang belum selesai (satu pesan gabungan per anak)</option>
              ${asesTersedia.map(a => `<option value="${a.id}" ${cakupan === a.id ? 'selected' : ''}>Hanya ${esc(a.jenjang + ' · ' + a.nama)}</option>`).join('')}
            </select>
            <div class="tiny muted" style="margin-top:6px">Mengikuti filter Rekap: ${esc(f.rKelas || 'semua kelas')}${f.rStat.length ? ' · ' + esc(labelStat(f.rStat)) : ' · yang belum selesai'}${f.rSiswa ? ' · satu siswa' : ''}.</div>
          </div>
          <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap;margin:4px 0 8px">
            <b>${dipilih.length} siswa dipilih</b><span class="small muted">dari ${bisa.length} yang bisa dikirimi</span>
            <div class="spacer grow"></div>
            <button class="link-btn small" id="fmSemua">Pilih semua</button>
            <button class="link-btn small" id="fmKosong">Kosongkan</button>
          </div>
          <div class="table-wrap" style="max-height:300px;overflow:auto"><table class="tbl">
            <thead><tr><th></th><th>Siswa</th><th>Remidi</th><th>Keterangan</th></tr></thead>
            <tbody>${daftar.length ? daftar.map(c => `<tr${c.k === pratinjau ? ' style="background:var(--bg)"' : ''}>
              <td><input type="checkbox" data-fm="${esc(c.k)}" ${c.alasan ? 'disabled' : pilihSiswa[c.k] !== false ? 'checked' : ''} aria-label="Pilih ${esc(c.r.nama)}"></td>
              <td><button class="link-btn small" data-fmlihat="${esc(c.k)}" ${c.alasan ? 'disabled' : ''}>${esc(c.r.kelas)} · ${c.r.absen}. ${esc(c.r.nama)}</button></td>
              <td class="small">${c.list.map(r => esc(r.asesmen)).join(', ')}</td>
              <td class="tiny ${c.alasan ? 'muted' : ''}">${c.alasan ? 'dilewati: ' + esc(c.alasan) : esc(c.s.wa)}${c.terakhir ? `<div><b>diingatkan ${esc(lamaSejak(c.terakhir))}</b></div>` : ''}</td></tr>`).join('')
              : '<tr><td colspan="4" class="muted" style="text-align:center;padding:18px">Tidak ada siswa yang perlu diingatkan untuk pilihan ini.</td></tr>'}</tbody></table></div>
          <div class="field" style="margin-top:14px"><div class="lbl">Pratinjau pesan${lihat ? ` untuk ${esc(lihat.s.panggilan || lihat.r.nama)}` : ''} <span class="tiny muted">(klik nama siswa untuk melihat pesannya)</span></div>
            <pre class="small" style="white-space:pre-wrap;margin:0;padding:12px 14px;border-radius:12px;background:var(--bg);box-shadow:var(--inset-sm);font-family:inherit">${lihat ? esc(pesanIngat(lihat.list, lihat.s)) : 'Belum ada siswa dipilih.'}</pre></div>
          ${lebih ? `<div class="notice err small" style="margin-top:12px">Paling banyak ${st.maks} siswa sekali kirim supaya nomor Bapak aman. Kurangi pilihan, lalu kirim sisanya setelah yang pertama selesai.</div>` : ''}
          <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:14px">
            <button class="btn btn-primary grow" id="fmKirim" ${!st.aktif || !dipilih.length || lebih ? 'disabled' : ''}>Kirim ke ${dipilih.length} siswa</button>
            <button class="btn btn-ghost" data-close>Batal</button>
          </div>`;
        $('[data-close]', m).onclick = tutup;
        $('#fmCak', m).onchange = e => { cakupan = e.target.value; segar(); };
        $('#fmSemua', m).onclick = () => { bisa.forEach(c => { pilihSiswa[c.k] = true; }); segar(); };
        $('#fmKosong', m).onclick = () => { bisa.forEach(c => { pilihSiswa[c.k] = false; }); segar(); };
        $$('[data-fm]', m).forEach(c => c.onchange = () => { pilihSiswa[c.dataset.fm] = c.checked; segar(); });
        $$('[data-fmlihat]', m).forEach(b => b.onclick = () => { pratinjau = b.dataset.fmlihat; segar(); });
        $('#fmKirim', m).onclick = async () => {
          const menit = Math.max(1, Math.ceil(dipilih.length * 15 / 60));
          const pernah = dipilih.filter(c => c.terakhir);
          const ulang = pernah.length ? `\n\n${pernah.length} siswa sudah pernah diingatkan, yang paling baru ${lamaSejak(Math.max(...pernah.map(c => c.terakhir)))}.` : '';
          if (!confirm(`Kirim ${dipilih.length} pesan WhatsApp dari nomor Bapak lewat Fonnte?\nPesan terkirim bertahap, kira-kira ${menit} menit sampai selesai.${ulang}`)) return;
          kirimJalan = true;
          const b = $('#fmKirim', m); b.disabled = true; b.textContent = 'Mengirim ke Fonnte…';
          try {
            const r = await api('adminKirimWA', { pesan: dipilih.map(c => ({ kelas: c.r.kelas, absen: c.r.absen, pesan: pesanIngat(c.list, c.s), remidi: c.list.map(x => x.asesmen).join(', ') })) }, A.token);
            const ok = new Set(r.terkirim.map(x => `${x.kelas}|${x.absen}`));
            catatIngat(dipilih.filter(c => ok.has(c.k)).flatMap(c => c.list));
            isi.innerHTML = `
              ${r.gagal ? `<div class="notice err small">Fonnte menolak pengiriman: ${esc(r.gagal)}. Tidak ada pesan yang terkirim. Periksa apakah HP Bapak tersambung di dasbor Fonnte.</div>`
                : `<div class="notice ok small"><b>${r.terkirim.length} pesan masuk antrean Fonnte.</b> Semua terkirim dalam kira-kira ${r.perkiraanMenit || menit} menit. Halaman ini boleh ditutup.</div>`}
              ${r.dilewati.length ? `<div class="small" style="margin-top:12px"><b>${r.dilewati.length} dilewati:</b><ul style="margin:6px 0 0 18px">${r.dilewati.map(x => `<li>${esc(x.kelas)} · ${x.absen}. ${esc(x.nama)}: ${esc(x.alasan)}</li>`).join('')}</ul></div>` : ''}
              <p class="tiny muted" style="margin-top:12px">Catatan pengiriman ada di tab "Log WA" spreadsheet.</p>
              <div class="row" style="margin-top:14px"><button class="btn btn-primary grow" data-close>Selesai</button></div>`;
            $('[data-close]', m).onclick = tutup;
          } catch (e) {
            if (gagal(e)) { m.remove(); return; }
            b.disabled = false; b.textContent = `Kirim ke ${dipilih.length} siswa`;
          } finally { kirimJalan = false; }
        };
      };
      api('adminStatusFonnte', {}, A.token)
        .then(d => { st = d; segar(); })
        .catch(e => {
          if (gagal(e)) { m.remove(); return; }
          st = { galat: /Aksi tidak dikenal/.test(e.message) ? 'Fitur ini butuh Code.gs versi terbaru. Tempel Code.gs yang baru di Apps Script lalu deploy versi baru.' : e.message };
          segar();
        });
    };
    $('#tabBody').innerHTML = `
      <div class="filters">
        <select class="input" id="rk" aria-label="Filter kelas">${optKelas(f.rKelas)}</select>
        <select class="input" id="ra" aria-label="Filter asesmen">${optAses(f.rAses, true, f.rKelas)}</select>
        <select class="input" id="rs" aria-label="Filter status">
          <option value="">Semua status</option>
          ${f.rStat.length > 1 ? `<option value="banyak" selected>${f.rStat.length} status dipilih</option>` : ''}
          ${Object.entries(GRUP).map(([k, g]) => `<option value="${k}" ${f.rStat.length === 1 && f.rStat[0] === k ? 'selected' : ''}>${g.label}</option>`).join('')}
        </select>
        <select class="input" id="rn" aria-label="Filter siswa">
          <option value="">Semua siswa</option>
          ${daftarSiswa.map(r => `<option value="${esc(r.kelas)}|${r.absen}" ${f.rSiswa === `${r.kelas}|${r.absen}` ? 'selected' : ''}>${f.rKelas ? '' : esc(r.kelas) + ' · '}${r.absen}. ${esc(r.nama)}</option>`).join('')}
        </select>
        <div class="spacer grow"></div>
        <button class="btn btn-accent btn-sm" id="fmBuka" ${A.wa ? '' : 'disabled'} title="Kirim pengingat ke banyak siswa sekaligus lewat Fonnte">Kirim otomatis</button>
        <button class="btn btn-ghost btn-sm" id="salinWa" ${rows.length ? '' : 'disabled'}>Salin daftar untuk WA</button>
        <button class="btn btn-primary btn-sm" id="xls">Ekspor Excel</button>
      </div>
      <div class="stats stats-6">
        ${kartu('belum', 'Belum mengerjakan', 'accent')}
        ${kartu('coba', 'Sudah mencoba, belum tuntas')}
        ${kartu('draf', 'Sedang mengunggah')}
        ${kartu('tolak', 'Foto ditolak')}
        ${kartu('tunggu', 'Menunggu dikoreksi')}
        ${kartu('tuntas', 'Tuntas')}
      </div>
      ${A.waGagal ? `<div class="notice err small" style="margin-bottom:12px">Nomor WhatsApp siswa gagal dimuat: ${esc(A.waGagal)} <button class="link-btn small" id="waUlang">Coba lagi</button></div>` : ''}
      <p class="small muted" style="margin:-6px 0 14px">${rows.length} dari ${dasar.length} siswa ditampilkan${f.rStat.length ? ` · <button class="link-btn small" id="rsAll">Tampilkan semua</button>` : ''}. Klik kotak angka untuk menyaring, boleh pilih beberapa sekaligus.</p>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Kelas</th><th>Abs</th><th>Nama</th><th>Ingatkan via WA</th><th>Asesmen</th><th>Nilai asli</th><th>Nilai remidi</th><th>Percobaan</th><th>Status</th><th>Nilai akhir</th></tr></thead>
        <tbody>${rows.length ? rows.map((r, i) => `<tr>
          <td>${esc(r.kelas)}</td><td class="num">${r.absen}</td><td>${esc(r.nama)}</td>
          <td style="white-space:nowrap">${tombolIngat(r, i)}</td><td>${esc(r.asesmen)}</td>
          <td class="num"><button type="button" class="nilai-ubah" data-ubah="${i}" title="Ubah nilai ulangan" aria-label="Ubah nilai ${esc(r.nama)}, ${esc(r.asesmen)}: ${fmt(r.nilaiAsli)}">${fmt(r.nilaiAsli)} <span aria-hidden="true">✎</span></button></td><td class="num">${fmt(r.nilaiRemidi)}</td><td class="num">${r.percobaan || '-'}</td>
          <td>${GRUP.belum.cek(r) ? '<span class="badge b-remidi">Belum mengerjakan</span>' : badge(r.status)}</td><td class="num"><b>${fmt(r.nilaiAkhir)}</b></td></tr>`).join('')
          : '<tr><td colspan="10" class="muted" style="text-align:center;padding:22px">Tidak ada siswa untuk filter ini.</td></tr>'}</tbody></table></div>`;
    const set = (k, v) => { f[k] = v; tabRekap(); };
    $('#rk').onchange = e => { f.rAses = cocokAses(f.rAses, e.target.value); set('rKelas', e.target.value); };
    $('#ra').onchange = e => set('rAses', e.target.value);
    $('#rs').onchange = e => { if (e.target.value !== 'banyak') set('rStat', e.target.value ? [e.target.value] : []); };
    $('#rn').onchange = e => set('rSiswa', e.target.value);
    $$('[data-ubah]').forEach(b => b.onclick = () => dialogUbahNilai(rows[+b.dataset.ubah]));
    if ($('#waUlang')) $('#waUlang').onclick = () => { A.waGagal = ''; tabRekap(); };
    $$('[data-ingat]').forEach(b => b.onclick = () => {
      const r = rows[+b.dataset.ingat], s = waMap[`${r.kelas}|${r.absen}`];
      window.open(`https://wa.me/${s.wa62}?text=${encodeURIComponent(pesanIngat([r], s))}`, '_blank', 'noopener');
      catatIngat([r]);
      tabRekap();
    });
    $$('[data-gabung]').forEach(b => b.onclick = () => dialogGabung(rows[+b.dataset.gabung]));
    $('#fmBuka').onclick = dialogMassal;
    $$('[data-isi]').forEach(b => b.onclick = () => {
      const r = rows[+b.dataset.isi], s = waMap[`${r.kelas}|${r.absen}`];
      if (s) dialogNomor(s, () => tabRekap());
    });
    $$('[data-stat]').forEach(b => b.onclick = () => {
      const k = b.dataset.stat;
      set('rStat', Object.keys(GRUP).filter(x => x === k ? !f.rStat.includes(k) : f.rStat.includes(x)));
    });
    if ($('#rsAll')) $('#rsAll').onclick = () => set('rStat', []);
    $('#xls').onclick = () => ekspor(rows, f);
    $('#salinWa').onclick = async () => {
      const teks = teksWa(rows, f);
      try { await navigator.clipboard.writeText(teks); toast(`Daftar ${rows.length} siswa tersalin. Tinggal tempel di WhatsApp.`); }
      catch (e) { window.prompt('Salin teks berikut:', teks); }
    };
  }

  /** Teks daftar siswa siap tempel di grup WhatsApp, dikelompokkan per asesmen dan kelas. */
  function teksWa(rows, f) {
    const judul = labelStat(f.rStat) || 'Daftar siswa';
    const out = [`*${judul}*`];
    const ases = [...new Set(rows.map(r => r.asesmen))];
    ases.forEach(a => {
      const ra = rows.filter(r => r.asesmen === a);
      out.push('', `*Remidi ${a}*`);
      [...new Set(ra.map(r => r.kelas))].sort().forEach(k => {
        out.push(`${k}:`);
        ra.filter(r => r.kelas === k).sort((x, y) => x.absen - y.absen)
          // bila beberapa status digabung, tulis status tiap anak agar tidak tertukar
          .forEach((r, i) => out.push(`${i + 1}. ${r.nama} (No. ${r.absen})${(f.rStat || []).length > 1 ? ' - ' + GRUP[f.rStat.find(s => GRUP[s].cek(r))].label.toLowerCase() : ''}`));
      });
    });
    const link = location.href.replace(/admin\.html.*$/, '');
    if ((f.rStat || []).length && f.rStat.every(k => ['belum', 'coba', 'draf', 'tolak'].includes(k))) out.push('', `Segera kerjakan di ${link}`);
    return out.join('\n');
  }

  /**
   * Ekspor rekap ke Excel yang rapi (pustaka xlsx-js-style):
   * - Ringkasan: jumlah siswa per status untuk tiap kelas & asesmen.
   * - Satu sheet per kelas: judul, header bertingkat per asesmen, warna status, nilai di bawah KKTP merah.
   * - Link Foto: tautan foto pekerjaan yang bisa diklik.
   */
  function ekspor(rows, f = {}) {
    if (!window.XLSX) { toast('Pustaka Excel belum termuat. Periksa koneksi.', true); return; }
    if (!rows.length) { toast('Tidak ada data untuk diekspor.', true); return; }
    const K = A.data.kktp;
    const semester = String(A.data.pengaturan.SEMESTER || '');
    const kini = new Date();
    const tglUnduh = kini.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const jamUnduh = kini.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
    const aFilter = f.rAses ? (A.data.asesmen.find(a => a.id === f.rAses) || {}) : null;
    const ketFilter = [
      f.rKelas || 'Semua kelas',
      aFilter ? `${aFilter.jenjang} ${aFilter.nama}` : 'Semua asesmen',
      labelStat(f.rStat) || 'Semua status'
    ];
    const enc = XLSX.utils.encode_cell;

    // ---- gaya ----
    const W = {
      judul: '173EA5', head: '1E4FD8', head2: 'DCE5FB', head2T: '173EA5', garis: 'C9D3E6', zebra: 'F5F7FC',
      hijau: 'DFF3E6', hijauT: '17663A', merah: 'FDE4E2', merahT: 'B42318', kuning: 'FFF1CC', kuningT: '7A4F00',
      abu: 'ECEEF2', abuT: '4B5563', redup: '9AA3B2'
    };
    const tepi = { style: 'thin', color: { rgb: W.garis } };
    const kotak = { top: tepi, bottom: tepi, left: tepi, right: tepi };
    const gaya = ({ bold = false, warna = '1F2937', sz = 11, isi = '', rata = 'left', bungkus = false, italic = false, garis = true, garisBawah = false } = {}) => ({
      font: { name: 'Calibri', sz, bold, italic, underline: garisBawah, color: { rgb: warna } },
      alignment: { vertical: 'center', horizontal: rata, wrapText: bungkus },
      ...(garis ? { border: kotak } : {}),
      ...(isi ? { fill: { patternType: 'solid', fgColor: { rgb: isi } } } : {})
    });
    const sel = (v, s, extra = {}) => ({ v, t: typeof v === 'number' ? 'n' : 's', s, ...extra });
    const angka = n => (n === null || n === undefined || n === '') ? '' : Math.round(n * 100) / 100;

    const labelStatus = r => GRUP.belum.cek(r) ? (r.status === 'DITUTUP' ? 'Belum mengerjakan (ditutup)' : 'Belum mengerjakan') : (LABEL[r.status] || r.status);
    const warnaStatus = r => {
      if (['TUNTAS', 'TUNTAS_REMIDI', 'DISETUJUI'].includes(r.status)) return [W.hijau, W.hijauT];
      if (['MENUNGGU', 'DRAF'].includes(r.status)) return [W.kuning, W.kuningT];
      if (GRUP.belum.cek(r)) return [W.abu, W.abuT];
      return [W.merah, W.merahT];
    };

    // Judul + subjudul di atas tabel (digabung selebar tabel)
    function kepala(ws, merges, judul, lebar) {
      ws[enc({ r: 0, c: 0 })] = sel(judul, gaya({ bold: true, sz: 15, warna: W.judul, garis: false }));
      ws[enc({ r: 1, c: 0 })] = sel(`Filter: ${ketFilter.join(' · ')}   |   Semester ${semester}  ·  KKTP ${K}  ·  Diunduh ${tglUnduh} pukul ${jamUnduh}`, gaya({ italic: true, sz: 10, warna: W.abuT, garis: false }));
      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lebar - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: lebar - 1 } });
    }

    const wb = XLSX.utils.book_new();
    const kelasList = [...new Set(rows.map(r => r.kelas))].sort();

    // ---------- Sheet Ringkasan ----------
    {
      const ws = {}, merges = [];
      const kol = ['Kelas', 'Asesmen', 'Jumlah siswa', ...Object.values(GRUP).map(g => g.label)];
      kepala(ws, merges, 'Ringkasan Remidi Matematika', kol.length);
      kol.forEach((h, c) => { ws[enc({ r: 3, c })] = sel(h, gaya({ bold: true, warna: 'FFFFFF', isi: W.head, rata: 'center', bungkus: true })); });
      let r = 4;
      kelasList.forEach(k => {
        const rk = rows.filter(x => x.kelas === k);
        [...new Set(rk.map(x => x.asesmen))].forEach(a => {
          const ra = rk.filter(x => x.asesmen === a);
          const z = (r % 2) ? '' : W.zebra;
          ws[enc({ r, c: 0 })] = sel(k, gaya({ isi: z, bold: true }));
          ws[enc({ r, c: 1 })] = sel(a, gaya({ isi: z }));
          ws[enc({ r, c: 2 })] = sel(ra.length, gaya({ isi: z, rata: 'center', bold: true }));
          Object.entries(GRUP).forEach(([key, g], i) => {
            const n = ra.filter(g.cek).length;
            const warna = !n ? W.redup : key === 'tuntas' ? W.hijauT : key === 'tunggu' ? W.kuningT : key === 'belum' ? W.merahT : '1F2937';
            ws[enc({ r, c: 3 + i })] = sel(n, gaya({ isi: z, rata: 'center', warna, bold: !!n }));
          });
          r++;
        });
      });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 1, c: kol.length - 1 } });
      ws['!merges'] = merges;
      ws['!cols'] = [{ wch: 10 }, { wch: 22 }, { wch: 10 }, ...Object.keys(GRUP).map(() => ({ wch: 14 }))];
      ws['!rows'] = [{ hpt: 24 }, { hpt: 16 }, { hpt: 8 }, { hpt: 34 }];
      XLSX.utils.book_append_sheet(wb, ws, 'Ringkasan');
    }

    // ---------- Satu sheet per kelas ----------
    const SUB = ['Nilai Asli', 'Nilai Remidi', 'Percobaan', 'Status', 'Nilai Akhir'];
    const LEBAR_SUB = [9, 10, 10, 24, 10];
    kelasList.forEach(k => {
      const ws = {}, merges = [];
      const rk = rows.filter(r => r.kelas === k);
      const asesList = [...new Set(rk.map(r => r.asesmen))];
      const lebar = 2 + asesList.length * SUB.length;
      kepala(ws, merges, `Rekap Remidi Matematika · Kelas ${k}`, lebar);

      // header bertingkat: baris 3 = nama asesmen, baris 4 = rincian
      const hd = gaya({ bold: true, warna: 'FFFFFF', isi: W.head, rata: 'center', bungkus: true });
      const hd2 = gaya({ bold: true, warna: W.head2T, isi: W.head2, rata: 'center', bungkus: true });
      [['No', 0], ['Nama Siswa', 1]].forEach(([t, c]) => {
        ws[enc({ r: 3, c })] = sel(t, hd); ws[enc({ r: 4, c })] = sel('', hd);
        merges.push({ s: { r: 3, c }, e: { r: 4, c } });
      });
      asesList.forEach((a, i) => {
        const c0 = 2 + i * SUB.length;
        SUB.forEach((t, j) => {
          ws[enc({ r: 3, c: c0 + j })] = sel(j ? '' : a, hd);
          ws[enc({ r: 4, c: c0 + j })] = sel(t, hd2);
        });
        merges.push({ s: { r: 3, c: c0 }, e: { r: 3, c: c0 + SUB.length - 1 } });
      });

      const siswa = [...new Map(rk.map(r => [r.absen, r.nama])).entries()].sort((a, b) => a[0] - b[0]);
      siswa.forEach(([absen, nama], idx) => {
        const r = 5 + idx, z = idx % 2 ? W.zebra : '';
        ws[enc({ r, c: 0 })] = sel(absen, gaya({ isi: z, rata: 'center' }));
        ws[enc({ r, c: 1 })] = sel(nama, gaya({ isi: z }));
        asesList.forEach((a, i) => {
          const c0 = 2 + i * SUB.length;
          const d = rk.find(x => x.absen === absen && x.asesmen === a);
          if (!d) {
            SUB.forEach((_, j) => { ws[enc({ r, c: c0 + j })] = sel('–', gaya({ isi: z, rata: 'center', warna: W.redup })); });
            return;
          }
          const [isiSt, warnaSt] = warnaStatus(d);
          const merahJika = n => (n !== '' && n < K) ? W.merahT : '1F2937';
          const na = angka(d.nilaiAsli), nr = angka(d.nilaiRemidi), nk = angka(d.nilaiAkhir);
          ws[enc({ r, c: c0 })] = sel(na, gaya({ isi: z, rata: 'center', warna: merahJika(na) }));
          ws[enc({ r, c: c0 + 1 })] = nr === '' ? sel('–', gaya({ isi: z, rata: 'center', warna: W.redup })) : sel(nr, gaya({ isi: z, rata: 'center', warna: merahJika(nr) }));
          ws[enc({ r, c: c0 + 2 })] = d.percobaan ? sel(d.percobaan, gaya({ isi: z, rata: 'center' })) : sel('–', gaya({ isi: z, rata: 'center', warna: W.redup }));
          ws[enc({ r, c: c0 + 3 })] = sel(labelStatus(d), gaya({ isi: isiSt, warna: warnaSt, bold: true, rata: 'center' }));
          ws[enc({ r, c: c0 + 4 })] = sel(nk, gaya({ isi: z, rata: 'center', bold: true, warna: nk < K ? W.merahT : W.hijauT }));
        });
      });

      const akhir = 4 + siswa.length;
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: akhir, c: lebar - 1 } });
      ws['!merges'] = merges;
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 4, c: 0 }, e: { r: akhir, c: lebar - 1 } }) };
      ws['!cols'] = [{ wch: 5 }, { wch: 34 }, ...asesList.flatMap(() => LEBAR_SUB.map(w => ({ wch: w })))];
      ws['!rows'] = [{ hpt: 24 }, { hpt: 16 }, { hpt: 8 }, { hpt: 22 }, { hpt: 30 }, ...siswa.map(() => ({ hpt: 19 }))];
      XLSX.utils.book_append_sheet(wb, ws, k.slice(0, 31));
    });

    // ---------- Link foto (bisa diklik) ----------
    const berFoto = rows.filter(r => (r.foto || []).length)
      .sort((a, b) => a.kelas.localeCompare(b.kelas) || a.absen - b.absen || a.asesmen.localeCompare(b.asesmen));
    if (berFoto.length) {
      const ws = {}, merges = [];
      const maxF = Math.max(...berFoto.map(r => r.foto.length));
      const kol = ['Kelas', 'No', 'Nama Siswa', 'Asesmen', 'Status', ...Array.from({ length: maxF }, (_, i) => `Foto ${i + 1}`)];
      kepala(ws, merges, 'Link Foto Pekerjaan Remidi', kol.length);
      kol.forEach((h, c) => { ws[enc({ r: 3, c })] = sel(h, gaya({ bold: true, warna: 'FFFFFF', isi: W.head, rata: 'center' })); });
      berFoto.forEach((d, idx) => {
        const r = 4 + idx, z = idx % 2 ? W.zebra : '';
        const [isiSt, warnaSt] = warnaStatus(d);
        ws[enc({ r, c: 0 })] = sel(d.kelas, gaya({ isi: z }));
        ws[enc({ r, c: 1 })] = sel(d.absen, gaya({ isi: z, rata: 'center' }));
        ws[enc({ r, c: 2 })] = sel(d.nama, gaya({ isi: z }));
        ws[enc({ r, c: 3 })] = sel(d.asesmen, gaya({ isi: z }));
        ws[enc({ r, c: 4 })] = sel(labelStatus(d), gaya({ isi: isiSt, warna: warnaSt, bold: true, rata: 'center' }));
        for (let i = 0; i < maxF; i++) {
          const u = d.foto[i];
          ws[enc({ r, c: 5 + i })] = u
            ? sel(`Buka foto ${i + 1}`, gaya({ isi: z, warna: '1E4FD8', garisBawah: true, rata: 'center' }), { l: { Target: u, Tooltip: u } })
            : sel('', gaya({ isi: z }));
        }
      });
      const akhir = 3 + berFoto.length;
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: akhir, c: kol.length - 1 } });
      ws['!merges'] = merges;
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 3, c: 0 }, e: { r: akhir, c: kol.length - 1 } }) };
      ws['!cols'] = [{ wch: 9 }, { wch: 5 }, { wch: 34 }, { wch: 20 }, { wch: 24 }, ...Array.from({ length: maxF }, () => ({ wch: 13 }))];
      ws['!rows'] = [{ hpt: 24 }, { hpt: 16 }, { hpt: 8 }, { hpt: 24 }, ...berFoto.map(() => ({ hpt: 19 }))];
      XLSX.utils.book_append_sheet(wb, ws, 'Link Foto');
    }

    // Nama file memuat filter + jam unduh, supaya tiap ekspor punya nama berbeda.
    const aman = t => String(t).replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
    XLSX.writeFile(wb, aman(`Rekap Remidi - ${[ketFilter[0], ketFilter[1], (f.rStat || []).length > 2 ? `${f.rStat.length} status` : ketFilter[2]].join(' - ')} - ${A.data.hariIni} ${jamUnduh}`) + '.xlsx');
  }

  // ------------------------------------------------------------
  // TAB SOAL & JADWAL
  // ------------------------------------------------------------
  // Nama siswa diambil dari data rekap (Nilai VII/VIII) untuk pilihan Buka khusus.
  const nk = s => String(s || '').trim().toUpperCase();
  const namaSiswa = (kelas, absen) => {
    const r = A.data.rekap.find(x => nk(x.kelas) === nk(kelas) && +x.absen === +absen);
    return r ? r.nama : '';
  };
  function pilihanSiswa(asesId, kelas) {
    let list = A.data.rekap.filter(r => nk(r.kelas) === nk(kelas) && r.asesmenId === asesId);
    if (!list.length) list = A.data.rekap.filter(r => nk(r.kelas) === nk(kelas));
    const seen = new Set();
    list = list.filter(r => !seen.has(+r.absen) && seen.add(+r.absen)).sort((a, b) => a.absen - b.absen);
    if (!list.length) return '<option value="">Tidak ada siswa</option>';
    return '<option value="">Pilih siswa</option>' + list.map(r => {
      const st = r.asesmenId === asesId && r.status ? ` · ${LABEL[r.status] || r.status}` : '';
      return `<option value="${r.absen}">${r.absen}. ${esc(r.nama)}${esc(st)}</option>`;
    }).join('');
  }

  function tabSoal() {
    const d = A.data;
    const jen = [...new Set(d.asesmen.map(a => a.jenjang))];
    $('#tabBody').innerHTML = `
      ${jen.map(j => `
        <h2 class="mt">Kelas ${esc(j)}</h2>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Asesmen</th><th>Jumlah soal</th><th>Batas akhir (tanggal &amp; jam WIB)</th><th></th></tr></thead>
          <tbody>${d.asesmen.filter(a => a.jenjang === j).map(a => `<tr>
            <td><b>${esc(a.nama)}</b><div class="tiny">${esc(a.id)}</div></td>
            <td class="num">${d.jumlahSoal[a.id] || 0}</td>
            <td><input type="datetime-local" class="input" style="max-width:230px;padding:7px 10px" data-tgl="${a.id}" value="${esc((a.tutup || '').replace(' ', 'T'))}" aria-label="Batas akhir ${esc(a.nama)}">
              ${a.tutup && a.tutup <= (d.sekarang || d.hariIni) ? '<div class="tiny" style="color:var(--danger)">Sudah lewat</div>' : ''}</td>
            <td style="text-align:right"><button class="btn btn-ghost btn-sm" data-edit="${a.id}">Kelola soal</button></td></tr>`).join('')}
          </tbody></table></div>`).join('')}
      <div class="row mt"><button class="btn btn-primary" id="simpanTgl">Simpan batas akhir</button>
        <span class="small muted">Isi tanggal dan jam (WIB). Siswa melihat hitung mundur sampai batas ini. Kosongkan jika remidi dibuka tanpa batas.</span></div>

      <h2 class="mt-l">Buka khusus</h2>
      <p class="small muted" style="margin-top:-6px">Untuk siswa tertentu yang perlu mengerjakan setelah tanggal tutup.</p>
      <div class="card">
        <div class="filters" style="margin:0">
          <select class="input" id="bkA">${optAses('', false)}</select>
          <select class="input" id="bkK">${A.data.kelas.filter(k => !A.data.asesmen[0] || jenjangKelas(k) === A.data.asesmen[0].jenjang).map(k => `<option>${esc(k)}</option>`).join('')}</select>
          <select class="input" id="bkN" aria-label="Siswa" style="min-width:260px"></select>
          <input class="input" id="bkS" type="datetime-local" title="Sampai tanggal dan jam (kosong = tanpa batas)" aria-label="Sampai tanggal dan jam" style="max-width:230px">
          <input class="input" id="bkC" placeholder="Catatan (opsional)">
          <button class="btn btn-accent btn-sm" id="bkAdd">Tambah</button>
        </div>
      </div>
      ${d.bukaKhusus.length ? `<div class="table-wrap mt"><table class="tbl">
        <thead><tr><th>Asesmen</th><th>Kelas</th><th>Siswa</th><th>Sampai</th><th>Catatan</th><th></th></tr></thead>
        <tbody>${d.bukaKhusus.map(b => `<tr><td>${esc(asesNama(b.asesmen))}</td><td>${esc(b.kelas)}</td><td>${b.absen}. ${esc(namaSiswa(b.kelas, b.absen))}</td>
          <td>${b.sampai ? tglJam(b.sampai) : 'Tanpa batas'}</td><td>${esc(b.catatan)}</td>
          <td style="text-align:right"><button class="btn btn-danger btn-sm" data-hapus="${b.row}">Hapus</button></td></tr>`).join('')}</tbody></table></div>` : ''}`;

    $('#simpanTgl').onclick = async (e) => {
      const tanggal = {};
      $$('[data-tgl]').forEach(i => tanggal[i.dataset.tgl] = i.value);
      setBusy(e.currentTarget, true, 'Menyimpan...');
      try { await api('adminSimpanTanggal', { tanggal }, A.token); toast('Batas akhir tersimpan.'); await muat(true); }
      catch (er) { gagal(er); setBusy(e.currentTarget, false); }
    };
    $$('[data-edit]').forEach(b => b.onclick = () => editorSoal(b.dataset.edit));
    const isiSiswa = () => { $('#bkN').innerHTML = pilihanSiswa($('#bkA').value, $('#bkK').value); };
    $('#bkA').onchange = () => {
      const a = A.data.asesmen.find(x => x.id === $('#bkA').value);
      $('#bkK').innerHTML = A.data.kelas.filter(k => !a || jenjangKelas(k) === a.jenjang).map(k => `<option>${esc(k)}</option>`).join('');
      isiSiswa();
    };
    $('#bkK').onchange = isiSiswa;
    isiSiswa();
    $('#bkAdd').onclick = async (e) => {
      const data = { asesmen: $('#bkA').value, kelas: $('#bkK').value, absen: $('#bkN').value, sampai: $('#bkS').value, catatan: $('#bkC').value };
      if (!data.absen) { toast('Pilih siswa dulu.', true); return; }
      setBusy(e.currentTarget, true);
      try { await api('adminBukaKhusus', data, A.token); toast('Akses khusus ditambahkan.'); await muat(true); }
      catch (er) { gagal(er); setBusy(e.currentTarget, false); }
    };
    $$('[data-hapus]').forEach(b => b.onclick = async () => {
      const bk = d.bukaKhusus.find(x => String(x.row) === b.dataset.hapus);
      if (!await confirmBox({ title: 'Hapus akses khusus?', body: `${esc(bk.kelas)} no. ${bk.absen} untuk ${esc(asesNama(bk.asesmen))}.`, ok: 'Hapus', okClass: 'btn-danger' })) return;
      try { await api('adminHapusBukaKhusus', bk, A.token); toast('Dihapus.'); await muat(true); } catch (er) { gagal(er); }
    });
  }

  // ---------- editor soal ----------
  async function editorSoal(asesId) {
    const body = $('#tabBody');
    body.innerHTML = loading('Memuat soal...');
    let soal;
    try { soal = JSON.parse(JSON.stringify(await soalDengan(asesId))); }
    catch (e) { gagal(e); return; }
    if (!soal.length) soal.push(baru());
    let kotor = false;
    let mode = A.f.edMode || 'dua';

    function baru() { return { soal: '', gambar: '', gambarData: '', opsi: { A: '', B: '', C: '', D: '' }, kunci: '' }; }

    function gambar() {
      body.innerHTML = `
        <div class="row between">
          <div><button class="link-btn small" id="back">← Kembali ke daftar asesmen</button>
            <h2 class="mt" style="margin-bottom:2px">Soal ${esc(asesNama(asesId))}</h2>
            <div class="small muted">${soal.length} soal · pilihan ganda A–D</div></div>
          <button class="btn btn-primary" id="save">Simpan semua soal</button>
        </div>
        <div class="notice mt small">
          Rumus ditulis dengan LaTeX di antara tanda dolar, misalnya <code class="kbd">$\\dfrac{3}{4}$</code>, <code class="kbd">$x^2 + 5x - 6 = 0$</code>,
          <code class="kbd">$\\sqrt{144}$</code>. Pakai <code class="kbd">$$ ... $$</code> untuk rumus di baris sendiri.
        </div>
        <div class="seg mt" role="tablist" aria-label="Mode tampilan editor">
          <button class="seg-btn" role="tab" data-mode="dua" aria-selected="${mode === 'dua'}">Mentah + tampilan</button>
          <button class="seg-btn" role="tab" data-mode="lihat" aria-selected="${mode === 'lihat'}">Tampilan saja</button>
        </div>
        <div id="qList" class="mt ${mode === 'lihat' ? 'only-view' : ''}"></div>
        <button class="btn btn-ghost btn-block mt" id="add">+ Tambah soal</button>`;
      const list = $('#qList');
      list.innerHTML = soal.map((s, i) => `
        <div class="editor-q" data-i="${i}">
          <div class="head">
            <b class="grow">Soal ${i + 1}</b>
            <button class="btn btn-ghost btn-sm" data-up ${i === 0 ? 'disabled' : ''} title="Naikkan" aria-label="Naikkan soal">↑</button>
            <button class="btn btn-ghost btn-sm" data-down ${i === soal.length - 1 ? 'disabled' : ''} title="Turunkan" aria-label="Turunkan soal">↓</button>
            <button class="btn btn-danger btn-sm" data-del>Hapus</button>
          </div>
          <div class="ed-grid">
            <div class="ed-raw">
              <div class="ed-label">LaTeX mentah</div>
              <textarea class="input code" data-f="soal" rows="4" placeholder="Tulis soal di sini..." aria-label="Teks soal ${i + 1}">${esc(s.soal)}</textarea>
              <div class="row mt">
                <label class="btn btn-ghost btn-sm">${s.gambarData ? 'Ganti gambar' : '+ Tambah gambar'}<input type="file" accept="image/*" data-img hidden></label>
                ${s.gambarData ? '<button class="btn btn-danger btn-sm" data-imgdel>Hapus gambar</button>' : ''}
              </div>
              <div class="small muted mt">Pilihan jawaban (klik huruf untuk menandai kunci):</div>
              <div class="ed-opts mt">
                ${['A', 'B', 'C', 'D'].map(k => `<div class="opt-in">
                  <button type="button" class="k ${s.kunci === k ? 'on' : ''}" data-key="${k}" title="Jadikan kunci" aria-label="Jadikan ${k} kunci">${k}</button>
                  <input class="input code" data-o="${k}" value="${esc(s.opsi[k])}" placeholder="Pilihan ${k}" aria-label="Pilihan ${k} soal ${i + 1}"></div>`).join('')}
              </div>
            </div>
            <div class="ed-view">
              <div class="ed-label">Tampilan siswa</div>
              <div class="q ed-q" data-view></div>
            </div>
          </div>
        </div>`).join('');

      const preview = (card, i) => {
        const s = soal[i], v = $('[data-view]', card);
        v.innerHTML = `
          <div class="q-no">Soal ${i + 1}</div>
          <div class="q-text">${s.soal.trim() ? esc(s.soal) : '<span class="muted">(soal masih kosong)</span>'}</div>
          ${s.gambarData ? `<div class="q-img-btn"><img class="q-img" src="${s.gambarData}" alt="Gambar soal ${i + 1}" loading="lazy" decoding="async"></div>` : ''}
          <div class="opts">${['A', 'B', 'C', 'D'].map(k => `
            <div class="opt ${s.kunci === k ? 'is-key' : ''}"><span class="key">${k}</span>
              <span class="val">${s.opsi[k].trim() ? esc(s.opsi[k]) : '<span class="muted">(kosong)</span>'}</span>
              ${s.kunci === k ? '<span class="key-tag">Kunci</span>' : ''}</div>`).join('')}
          </div>
          ${s.kunci ? '' : '<p class="small key-miss">Kunci belum dipilih.</p>'}`;
        math(v);
      };

      $$('.seg-btn').forEach(b => b.onclick = () => {
        mode = A.f.edMode = b.dataset.mode;
        $$('.seg-btn').forEach(x => x.setAttribute('aria-selected', String(x === b)));
        list.classList.toggle('only-view', mode === 'lihat');
      });

      $$('.editor-q', list).forEach(card => {
        const i = +card.dataset.i, s = soal[i];
        preview(card, i);
        let t;
        const later = () => { kotor = true; clearTimeout(t); t = setTimeout(() => preview(card, i), 350); };
        $('[data-f="soal"]', card).oninput = e => { s.soal = e.target.value; later(); };
        $$('[data-o]', card).forEach(inp => inp.oninput = e => { s.opsi[inp.dataset.o] = e.target.value; later(); });
        $$('[data-key]', card).forEach(b => b.onclick = () => {
          s.kunci = b.dataset.key; kotor = true;
          $$('[data-key]', card).forEach(x => x.classList.toggle('on', x === b));
          preview(card, i);
        });
        $('[data-up]', card).onclick = () => { [soal[i - 1], soal[i]] = [soal[i], soal[i - 1]]; kotor = true; gambar(); };
        $('[data-down]', card).onclick = () => { [soal[i + 1], soal[i]] = [soal[i], soal[i + 1]]; kotor = true; gambar(); };
        $('[data-del]', card).onclick = async () => {
          if (!await confirmBox({ title: `Hapus soal ${i + 1}?`, body: 'Soal ini akan dihapus dari daftar (baru tersimpan setelah menekan Simpan).', ok: 'Hapus', okClass: 'btn-danger' })) return;
          soal.splice(i, 1); kotor = true; gambar();
        };
        $('[data-img]', card).onchange = async e => {
          const file = e.target.files[0]; if (!file) return;
          const lbl = e.target.closest('label');
          lbl.classList.add('disabled'); lbl.firstChild.textContent = 'Mengunggah...';
          try {
            const { base64, mime, dataUrl } = await kecilkan(file, 1400);
            const r = await api('adminUnggahGambar', { nama: file.name, mime, base64 }, A.token);
            s.gambar = r.fileId; s.gambarData = dataUrl; kotor = true; gambar();
          } catch (er) { gagal(er); lbl.firstChild.textContent = 'Coba lagi'; }
        };
        const del = $('[data-imgdel]', card);
        if (del) del.onclick = () => { s.gambar = ''; s.gambarData = ''; kotor = true; gambar(); };
      });

      $('#add').onclick = () => { soal.push(baru()); kotor = true; gambar(); setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 50); };
      $('#back').onclick = async () => {
        if (kotor && !await confirmBox({ title: 'Perubahan belum disimpan', body: 'Tinggalkan editor tanpa menyimpan?', ok: 'Tinggalkan', okClass: 'btn-danger' })) return;
        tabSoal();
      };
      $('#save').onclick = async (e) => {
        const btn = e.currentTarget;
        setBusy(btn, true, 'Menyimpan...');
        try {
          const kirim = soal.map(s => ({ soal: s.soal, gambar: s.gambar, opsi: s.opsi, kunci: s.kunci }));
          const r = await api('adminSimpanSoal', { asesmen: asesId, soal: kirim }, A.token);
          A.soalCache[asesId] = soal.map((s, i) => ({ ...s, no: i + 1 }));
          A.data.jumlahSoal[asesId] = r.jumlah;
          kotor = false;
          toast(`${r.jumlah} soal tersimpan.`);
        } catch (er) { gagal(er); }
        setBusy(btn, false);
      };
    }
    gambar();
  }

  /** Perkecil gambar soal agar cepat dimuat siswa (maks lebar `max` px). */
  function kecilkan(file, max) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const skala = Math.min(1, max / img.width);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * skala); c.height = Math.round(img.height * skala);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const png = /png|gif/.test(file.type);
        const mime = png ? 'image/png' : 'image/jpeg';
        const dataUrl = c.toDataURL(mime, 0.9);
        URL.revokeObjectURL(img.src);
        resolve({ dataUrl, mime, base64: dataUrl.split(',')[1] });
      };
      img.onerror = () => reject(new Error('Gambar tidak bisa dibaca.'));
      img.src = URL.createObjectURL(file);
    });
  }

  // ------------------------------------------------------------
  // TAB NILAI: tabel isian per kelas (cara utama) + tempel dari Excel (banyak kelas sekaligus)
  // ------------------------------------------------------------
  const drafNilai = {}; // { 'VII A|VII-ASAS': { absen: teks } } isian yang belum disimpan
  const adaDrafNilai = () => Object.values(drafNilai).some(d => Object.keys(d).length);
  window.addEventListener('beforeunload', e => { if (adaDrafNilai()) { e.preventDefault(); e.returnValue = ''; } });
  /** "77,5" → 77.5; null bila bukan angka 0–100. */
  const angkaNilai = teks => {
    const t = String(teks).trim().replace(',', '.');
    const n = /^\d{1,3}(\.\d+)?$/.test(t) ? +t : NaN;
    return n >= 0 && n <= 100 ? n : null;
  };

  function tabNilai() {
    const f = A.f;
    if (!A.data.kelas.includes(f.nKelas)) f.nKelas = A.data.kelas[0] || '';
    f.nAses = cocokAses(f.nAses, f.nKelas) || (asesKelas(f.nKelas)[0] || {}).id || '';
    $('#tabBody').innerHTML = `
      <div class="filters">
        <select class="input" id="tk" aria-label="Kelas">${A.data.kelas.map(k => `<option ${f.nKelas === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
        <select class="input" id="ta" aria-label="Asesmen">${optAses(f.nAses, false, f.nKelas)}</select>
      </div>
      <div id="tIsi">${loading('Memuat daftar siswa...')}</div>
      <details class="card mt" id="nLama" ${f.nLamaBuka ? 'open' : ''}>
        <summary><b>Tempel banyak kelas sekaligus dari Excel</b></summary>
        <div class="field" style="margin-top:12px"><label class="lbl" for="na">Asesmen</label>
          <select class="input" id="na" style="max-width:360px">${optAses(f.nAses, false)}</select></div>
        <div class="field"><label class="lbl" for="nt">Tempel data dari Excel</label>
          <textarea class="input" id="nt" rows="8" placeholder="VII A&#9;1&#9;ALYCIA AURALYA PRISCILIA&#9;80&#10;VII A&#9;2&#9;AQILA SYIFA ARYANI&#9;65"></textarea>
          <div class="tiny" style="margin-top:6px">Salin kolom <b>Kelas, No. Absen, Nama, Nilai</b> (kolom Nama boleh tidak ikut).</div>
        </div>
        <div id="nPrev"></div>
        <button class="btn btn-primary" id="nGo" disabled>Impor nilai</button>
      </details>
      <div class="notice mt small">Nilai juga bisa diisi langsung di tab <b>Nilai VII</b> atau <b>Nilai VIII</b> pada
        <a href="${esc(A.data.spreadsheetUrl)}" target="_blank" rel="noopener">spreadsheet</a>. Asesmen baru tampil ke siswa setelah nilainya terisi.</div>`;
    $('#tk').onchange = e => { f.nKelas = e.target.value; tabNilai(); };
    $('#ta').onchange = e => { f.nAses = e.target.value; tabNilai(); };
    $('#nLama').ontoggle = e => { f.nLamaBuka = e.target.open; };
    pasangTempelNilai();
    if (A.wa) return tabelNilai();
    api('adminDaftarWA', {}, A.token)
      .then(d => { A.wa = d; if (A.tab === 'nilai') tabelNilai(); })
      .catch(e => { if (!gagal(e) && A.tab === 'nilai') $('#tIsi').innerHTML = `<div class="notice err">${esc(e.message)}</div>`; });
  }

  function tabelNilai() {
    const f = A.f, K = A.data.kktp, kotak = $('#tIsi');
    const a = A.data.asesmen.find(x => x.id === f.nAses);
    if (!kotak) return;
    const siswa = (A.wa || []).filter(s => s.kelas === f.nKelas).sort((x, y) => x.absen - y.absen);
    if (!a || !siswa.length) { kotak.innerHTML = `<div class="card soft muted">${a ? 'Tidak ada siswa di kelas ini.' : 'Belum ada asesmen untuk kelas ini.'}</div>`; return; }
    const lama = {};
    A.data.rekap.forEach(r => { if (r.kelas === f.nKelas && r.asesmenId === a.id) lama[r.absen] = r.nilaiAsli; });
    const kunci = `${f.nKelas}|${a.id}`, draf = drafNilai[kunci] || (drafNilai[kunci] = {});
    const teksLama = n => lama[n] === undefined || lama[n] === null ? '' : fmt(lama[n]);
    kotak.innerHTML = `
      <p class="small muted">Ketik nilai lalu tekan <b>Enter</b> untuk pindah ke siswa berikutnya. Kolom nilai dari Excel bisa ditempel di kotak siswa pertama, lalu terisi ke bawah.</p>
      <div class="table-wrap"><table class="tbl tbl-nilai">
        <thead><tr><th>Abs</th><th>Nama</th><th>Nilai</th><th>Keterangan</th></tr></thead>
        <tbody>${siswa.map(s => `<tr>
          <td class="num">${s.absen}</td><td>${esc(s.nama)}</td>
          <td><input class="input num isi-nilai" data-n="${s.absen}" inputmode="decimal" autocomplete="off" enterkeyhint="next" aria-label="Nilai ${esc(s.nama)}" value="${esc(draf[s.absen] !== undefined ? draf[s.absen] : teksLama(s.absen))}"></td>
          <td class="small ket-nilai"></td></tr>`).join('')}</tbody></table></div>
      <div class="bar-nilai">
        <span class="small" id="tRingkas" role="status"></span>
        <button class="btn btn-ghost btn-sm" id="tBatal">Batalkan isian</button>
        <button class="btn btn-primary" id="tSimpan">Simpan nilai</button>
      </div>`;
    const isian = $$('.isi-nilai', kotak);
    let siap = [];
    const periksa = () => {
      siap = [];
      let terisi = 0, remidi = 0, salah = 0;
      isian.forEach(el => {
        const absen = +el.dataset.n, teks = el.value.trim(), ket = el.closest('tr').querySelector('.ket-nilai');
        const n = teks === '' ? null : angkaNilai(teks);
        const berubah = teks !== teksLama(absen);
        if (berubah) draf[absen] = el.value; else delete draf[absen];
        let html = '';
        if (teks !== '' && n === null) { salah++; html = '<span style="color:var(--danger)">Isi angka 0–100</span>'; }
        else if (n !== null) {
          terisi++;
          if (n < K) remidi++;
          html = n < K ? '<span class="badge b-remidi">Remidi</span>' : '<span class="badge b-ok">Tuntas</span>';
          if (berubah && n !== lama[absen]) {
            siap.push({ kelas: f.nKelas, absen, nama: siswa.find(s => s.absen === absen).nama, nilai: n });
            html += ` <span class="badge b-tunggu">${teksLama(absen) ? 'diubah dari ' + teksLama(absen) : 'baru'}</span>`;
          }
        } else if (berubah) html = `<span class="muted">Dikosongkan: nilai ${teksLama(absen)} tetap tersimpan</span>`;
        el.setAttribute('aria-invalid', teks !== '' && n === null);
        el.classList.toggle('kurang', n !== null && n < K);
        ket.innerHTML = html;
      });
      $('#tRingkas').innerHTML = `<b>${terisi}</b> dari ${siswa.length} terisi · <b>${remidi}</b> di bawah KKTP ${K}${salah ? ` · <span style="color:var(--danger)"><b>${salah}</b> salah isi</span>` : ''}`;
      $('#tSimpan').disabled = !siap.length || !!salah;
      $('#tSimpan').textContent = siap.length ? `Simpan ${siap.length} nilai` : 'Simpan nilai';
      $('#tBatal').hidden = !Object.keys(draf).length;
    };
    const ke = i => { if (isian[i]) { isian[i].focus(); isian[i].select(); } };
    isian.forEach((el, i) => {
      el.oninput = periksa;
      el.onfocus = () => el.select();
      el.onkeydown = e => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); if (isian[i + 1]) ke(i + 1); else { el.blur(); $('#tSimpan').focus(); } }
        else if (e.key === 'ArrowUp') { e.preventDefault(); ke(i - 1); }
      };
      el.onpaste = e => {
        const teks = (e.clipboardData || window.clipboardData).getData('text').replace(/\r/g, '').replace(/\n+$/, '');
        if (!/[\n\t]/.test(teks)) return; // satu angka: tempel biasa
        e.preventDefault();
        if (teks.includes('\t')) { toast('Salin kolom nilai saja (satu kolom). Untuk banyak kolom, pakai menu di bawah.', true); return; }
        const baris = teks.split('\n');
        baris.forEach((v, j) => { if (isian[i + j] && v.trim() !== '') isian[i + j].value = v.trim(); });
        periksa();
        const lebih = i + baris.length - isian.length;
        toast(lebih > 0 ? `${lebih} baris terakhir tidak terpakai: jumlahnya melebihi siswa. Periksa lagi urutannya.` : `${baris.length} baris ditempel. Periksa dulu, lalu Simpan.`, lebih > 0);
      };
    });
    periksa();
    $('#tBatal').onclick = () => { delete drafNilai[kunci]; tabelNilai(); };
    $('#tSimpan').onclick = async e => {
      const btn = e.currentTarget, kirim = siap.slice();
      if (!kirim.length) return;
      if (!await confirmBox({ title: 'Simpan nilai?', body: `${kirim.length} nilai <b>${esc(a.jenjang + ' · ' + a.nama)}</b> kelas ${esc(f.nKelas)} akan disimpan.`, ok: 'Simpan' })) return;
      setBusy(btn, true, 'Menyimpan...');
      try {
        const r = await api('adminImporNilai', { jenjang: a.jenjang, asesmen: a.nama, baris: kirim }, A.token);
        if (r.gagal) { toast(`${r.berhasil} tersimpan, ${r.gagal} gagal. Isian tidak dihapus, coba lagi.`, true); setBusy(btn, false); return; }
        delete drafNilai[kunci];
        await muat(true);
        toast(`${r.berhasil} nilai tersimpan.`);
      } catch (er) { gagal(er); setBusy(btn, false); }
    };
  }

  function pasangTempelNilai() {
    let parsed = [];
    const parse = () => {
      const a = A.data.asesmen.find(x => x.id === $('#na').value);
      parsed = $('#nt').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
        let c = l.split('\t'); if (c.length < 3) c = l.split(';');
        c = c.map(x => x.trim());
        let kelas = c[0].toUpperCase().replace(/\s+/g, ' ');
        const m = kelas.replace(/\s/g, '').match(/^(VIII|VII|IX|7|8|9)([A-Z])$/);
        if (m) kelas = ({ 7: 'VII', 8: 'VIII', 9: 'IX' }[m[1]] || m[1]) + ' ' + m[2];
        return { kelas, absen: parseInt(c[1], 10), nama: c.length > 3 ? c[2] : '', nilai: c[c.length - 1] };
      });
      const valid = parsed.filter(p => p.kelas && !isNaN(p.absen) && !isNaN(parseFloat(String(p.nilai).replace(',', '.'))) && a && p.kelas.split(' ')[0] === a.jenjang);
      $('#nPrev').innerHTML = parsed.length ? `<div class="notice ${valid.length === parsed.length ? 'ok' : 'warn'} small" style="margin-bottom:12px">
        ${valid.length} dari ${parsed.length} baris siap diimpor ke <b>${esc(a ? a.jenjang + ' · ' + a.nama : '')}</b>.
        ${valid.length < parsed.length ? 'Baris lain dilewati (format salah atau kelas tidak sesuai jenjang).' : ''}</div>` : '';
      $('#nGo').disabled = !valid.length;
      parsed = valid;
    };
    $('#nt').oninput = parse; $('#na').onchange = parse;
    $('#nGo').onclick = async (e) => {
      const btn = e.currentTarget;
      const a = A.data.asesmen.find(x => x.id === $('#na').value);
      if (!await confirmBox({ title: 'Impor nilai?', body: `${parsed.length} nilai akan ditulis ke kolom <b>${esc(a.nama)}</b> di sheet Nilai ${esc(a.jenjang)}. Nilai lama pada siswa yang sama akan ditimpa.`, ok: 'Impor' })) return;
      setBusy(btn, true, 'Mengimpor...');
      try {
        const r = await api('adminImporNilai', { jenjang: a.jenjang, asesmen: a.nama, baris: parsed }, A.token);
        toast(`${r.berhasil} nilai diimpor${r.gagal ? ', ' + r.gagal + ' dilewati' : ''}.`);
        $('#nt').value = ''; parse();
        await muat(true);
      } catch (er) { gagal(er); }
      setBusy(btn, false);
    };
  }

  // ------------------------------------------------------------
  // TAB CEK PASSWORD
  // ------------------------------------------------------------
  async function tabPw() {
    const body = $('#tabBody');
    if (!A.pw) {
      body.innerHTML = loading('Memuat data SSO...');
      try { A.pw = await api('adminPassword', {}, A.token); } catch (e) { gagal(e); return; }
    }
    const linkSiswa = location.href.replace(/admin\.html.*$/, '');
    body.innerHTML = `
      <div class="filters">
        <select class="input" id="pk">${optKelas(A.f.pKelas || '')}</select>
        <input class="input grow" id="pq" placeholder="Cari nama atau no. absen..." value="${esc(A.f.pQ || '')}">
      </div>
      <div id="pList"></div>`;
    const draw = () => {
      const k = $('#pk').value, q = $('#pq').value.trim().toUpperCase();
      A.f.pKelas = k; A.f.pQ = q;
      const rows = A.pw.filter(s => (!k || s.kelas === k) && (!q || s.nama.toUpperCase().includes(q) || String(s.absen) === q));
      $('#pList').innerHTML = rows.length ? `<div class="table-wrap"><table class="tbl">
        <thead><tr><th>Kelas</th><th>Abs</th><th>Nama</th><th>Password</th><th></th></tr></thead>
        <tbody>${rows.slice(0, 200).map((s, i) => `<tr><td>${esc(s.kelas)}</td><td class="num">${s.absen}</td><td>${esc(s.nama)}</td>
          <td class="pw">${esc(s.password)}</td>
          <td style="text-align:right;white-space:nowrap"><button class="btn btn-ghost btn-sm" data-c="${i}" data-mode="pw">Salin password</button>
          <button class="btn btn-primary btn-sm" data-c="${i}" data-mode="msg">Salin pesan WA</button></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="card soft muted">Tidak ditemukan.</div>`;
      $$('[data-c]').forEach(b => b.onclick = async () => {
        const s = rows[+b.dataset.c];
        const teks = b.dataset.mode === 'pw' ? s.password :
          `Halo ${s.panggilan || s.nama}, ini password Portal Remidi kamu:\n\n${s.password}\n\nMasuk di ${linkSiswa}\nPilih kelas ${s.kelas}, nama ${s.nama}, lalu masukkan password di atas. Jangan dibagikan ke teman ya.`;
        try { await navigator.clipboard.writeText(teks); toast('Tersalin. Tinggal tempel di WhatsApp.'); }
        catch (e) { window.prompt('Salin teks berikut:', teks); }
      });
    };
    $('#pk').onchange = draw; $('#pq').oninput = draw;
    draw();
  }

  // ------------------------------------------------------------
  // TAB VERIFIKASI WA
  // Nomor ada di database SSO (kolom No_WA, WA_Terverifikasi). Guru mengirim kode 4 angka
  // lewat WhatsApp; siswa memasukkannya di beranda portal → otomatis terverifikasi.
  // ------------------------------------------------------------
  const KEY_WA_KIRIM = 'remidi_admin_wa_terkirim'; // { 'VII B|5': kode yang sudah dikirim dari perangkat ini }
  const waTo = (wa62, teks) => `https://wa.me/${wa62}?text=${encodeURIComponent(teks)}`;
  /** "7B" / "7 b" / "VII B" → "VII B" */
  const kelasDariTeks = t => {
    const s = String(t || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const m = s.match(/^([789])\s*([A-Z])$/);
    return m ? `${{ 7: 'VII', 8: 'VIII', 9: 'IX' }[m[1]]} ${m[2]}` : s.replace(/^(VIII|VII|IX)\s*([A-Z])$/, '$1 $2');
  };

  /** Nomor apa pun → "62…" atau '' bila tidak wajar (aturan sama dengan server). */
  const normWA = x => {
    let d = String(x == null ? '' : x).replace(/\D/g, '');
    if (d.startsWith('0')) d = '62' + d.slice(1);
    else if (d.startsWith('8')) d = '62' + d;
    return /^628\d{7,11}$/.test(d) && !/(\d)\1{5,}/.test(d.slice(3)) ? d : '';
  };
  const tampilWA = d => d ? '0' + d.slice(2) : '';
  const kunciNama = t => String(t || '').toUpperCase().replace(/['’`]/g, '').replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
  /** Kemiripan dua nama 0..1 (koefisien Dice atas pasangan huruf). */
  const miripNama = (a, b) => {
    const pas = t => { const x = t.replace(/ /g, ''), o = []; for (let i = 0; i < x.length - 1; i++) o.push(x.slice(i, i + 2)); return o; };
    const pa = pas(a), pb = pas(b);
    if (!pa.length || !pb.length) return 0;
    const sisa = [...pb]; let sama = 0;
    pa.forEach(g => { const j = sisa.indexOf(g); if (j >= 0) { sama++; sisa.splice(j, 1); } });
    return 2 * sama / (pa.length + pb.length);
  };
  const RX_KELAS = /^(VIII|VII|IX|[789])\s*-?\s*([A-Z])$/i;

  /**
   * Baca satu baris tempelan (dari Excel, Google Sheets, atau ketikan bebas) → { kelas, absen, nama, nomorAsli }.
   * Urutan kolom bebas: kolom nomor dikenali dari angkanya, kelas dari pola "VII B"/"7B", nama dari hurufnya.
   */
  const bacaBaris = line => {
    let sel = line.split('\t').map(x => x.trim()).filter(Boolean);
    const out = { kelas: '', absen: NaN, nama: '', namaList: [], nomorAsli: '', ilmiah: false };
    if (sel.length <= 1) {
      // tanpa tab: ambil nomor HP dari teks, sisanya kelas/absen/nama
      let t = line.trim();
      const hp = (t.match(/\+?\d[\d\s.()-]{7,}\d/g) || []).filter(x => x.replace(/\D/g, '').length >= 9).pop();
      if (hp) { out.nomorAsli = hp; t = t.replace(hp, ' '); }
      const mk = t.match(/^\s*(VIII|VII|IX|[789])\s*-?\s*([A-Z])(?![A-Z])/i);
      if (mk) { out.kelas = mk[0].trim(); t = t.slice(mk[0].length); }
      const ma = t.match(/^\s*(\d{1,2})[.)\s]/);
      if (ma) { out.absen = parseInt(ma[1], 10); t = t.slice(ma[0].length); }
      out.nama = t.replace(/[^A-Za-z' .-]/g, ' ').trim();
      if (out.nama) out.namaList = [out.nama];
    } else {
      sel.forEach(c => {
        const dig = c.replace(/\D/g, '');
        if (/\d\.?\d*E\+\d+/i.test(c)) { out.nomorAsli = c; out.ilmiah = true; }
        else if (!out.kelas && RX_KELAS.test(c)) out.kelas = c;
        else if (/^\d{1,2}(\.0+)?$/.test(c) && isNaN(out.absen)) out.absen = parseInt(c, 10);
        else if (dig.length >= 9 && dig.length >= c.replace(/[\s+().-]/g, '').length) { if (!out.nomorAsli) out.nomorAsli = c; }
        else if (/[A-Za-z]{2,}/.test(c) && !/^(nama|kelas|no|nomor)\b/i.test(c)) out.namaList.push(c);
      });
      out.nama = out.namaList[0] || '';
    }
    out.kelas = out.kelas ? kelasDariTeks(out.kelas.replace(/-/g, ' ')) : '';
    return out;
  };

  /** Cocokkan hasil bacaBaris dengan daftar siswa SSO. Nama diutamakan karena no. absen bisa berbeda. */
  const cocokSiswa = (b, kelasPilih) => {
    const kelas = b.kelas || kelasPilih;
    if (!kelas) return { err: 'Kelas belum diketahui. Pilih kelas di atas atau sertakan kolom kelas.' };
    if (!A.data.kelas.includes(kelas)) return { err: `Kelas ${kelas} tidak terdaftar di portal.` };
    const calon = A.wa.filter(s => s.kelas === kelas);
    // Coba setiap kolom berhuruf (nama lengkap, panggilan, atau kolom lain) → ambil yang paling cocok.
    const namaUji = (b.namaList || []).map(kunciNama).filter(t => t.length >= 3);
    if (namaUji.length) {
      for (const kn of namaUji) {
        const s = calon.find(x => kunciNama(x.nama) === kn);
        if (s) return { s };
      }
      let best = null;
      namaUji.forEach(kn => {
        const skor = calon.map(x => ({ x, v: miripNama(kn, kunciNama(x.nama)) })).sort((p, q) => q.v - p.v);
        if (skor[0] && skor[0].v >= 0.72 && (!skor[1] || skor[0].v - skor[1].v >= 0.08) && (!best || skor[0].v > best.v)) best = skor[0];
      });
      if (best) return { s: best.x, kira: true };
      // nama ada tapi tidak cocok: jangan menebak lewat no. absen (urutan absen bisa berbeda dengan SSO)
      return { err: `Nama "${b.nama}" tidak ditemukan di ${kelas}. Periksa ejaan atau kelasnya.` };
    }
    if (!isNaN(b.absen)) {
      const s = calon.find(x => x.absen === b.absen);
      return s ? { s, lewatAbsen: true } : { err: `No. absen ${b.absen} tidak ada di ${kelas}.` };
    }
    return { err: 'Tidak ada nama atau no. absen untuk dicocokkan.' };
  };

  /** Simpan nomor (langsung terverifikasi). baris: [{kelas, absen, nomor}] */
  async function simpanNomor(baris) {
    const r = await api('adminImporWA', { baris }, A.token);
    A.waUbah = Date.now();
    const t = new Date(), p2 = x => String(x).padStart(2, '0');
    const kini = `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())} ${p2(t.getHours())}:${p2(t.getMinutes())}`;
    const gagalBaris = new Set(r.gagal.map(g => g.baris - 1));
    baris.forEach((b, i) => {
      if (gagalBaris.has(i)) return;
      const s = A.wa.find(x => x.kelas === b.kelas && x.absen === b.absen);
      if (s) { s.wa62 = normWA(b.nomor); s.wa = tampilWA(s.wa62); s.verif = kini; s.kode = ''; }
    });
    return r;
  }

  /** Dialog isi/ubah nomor satu siswa. */
  function dialogNomor(s, selesai) {
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="dnT">
      <h2 id="dnT" style="margin-top:0">${s.wa ? 'Ubah' : 'Isi'} nomor WhatsApp</h2>
      <p class="small muted">${esc(s.kelas)} · No. ${s.absen} · <b>${esc(s.nama)}</b></p>
      <form id="dnF" novalidate>
        <div class="field"><label class="lbl" for="dnN">Nomor WhatsApp</label>
          <input class="input num" id="dnN" type="tel" inputmode="tel" placeholder="081234567890" value="${esc(s.wa || '')}">
          <div class="tiny muted" id="dnK" style="margin-top:6px">Boleh ditulis 0812…, +62 812…, atau dengan tanda hubung. Nomor ini langsung dianggap terverifikasi.</div></div>
        <div class="row" style="gap:10px">
          <button class="btn btn-primary grow" id="dnS" type="submit">Simpan</button>
          <button class="btn btn-ghost" type="button" data-close>Batal</button>
        </div>
      </form>
    </div>`;
    document.body.appendChild(m);
    const tutup = () => m.remove();
    $('[data-close]', m).onclick = tutup;
    m.addEventListener('click', e => { if (e.target === m) tutup(); });
    const inp = $('#dnN', m), ket = $('#dnK', m);
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    inp.oninput = () => {
      const d = normWA(inp.value);
      ket.style.color = '';
      ket.textContent = !inp.value.trim() ? 'Boleh ditulis 0812…, +62 812…, atau dengan tanda hubung. Nomor ini langsung dianggap terverifikasi.'
        : d ? `Akan disimpan sebagai ${tampilWA(d)}.` : 'Nomor belum benar (10–13 angka, diawali 08).';
    };
    $('#dnF', m).onsubmit = async e => {
      e.preventDefault();
      const d = normWA(inp.value);
      if (!d) { ket.textContent = 'Nomor belum benar (10–13 angka, diawali 08).'; ket.style.color = 'var(--danger)'; inp.focus(); return; }
      const btn = $('#dnS', m);
      setBusy(btn, true, 'Menyimpan...');
      try {
        const r = await simpanNomor([{ kelas: s.kelas, absen: s.absen, nomor: d }]);
        if (r.gagal.length) throw new Error(r.gagal[0].pesan);
        toast(`Nomor ${s.nama} tersimpan.`);
        tutup();
        selesai && selesai();
      } catch (er) { if (!gagal(er)) { ket.textContent = er.message; ket.style.color = 'var(--danger)'; } setBusy(btn, false); }
    };
  }

  async function tabWA() {
    const body = $('#tabBody');
    if (!A.wa) {
      body.innerHTML = loading('Memuat nomor WhatsApp dari database SSO...');
      try { A.wa = await api('adminDaftarWA', {}, A.token); } catch (e) { gagal(e); body.innerHTML = `<div class="notice err">${esc(e.message)}</div>`; return; }
    }
    const f = A.f;
    const portal = location.href.replace(/admin\.html.*$/, '');
    const terkirim = store.get(KEY_WA_KIRIM, {}) || {};
    const key = s => `${s.kelas}|${s.absen}`;
    const sudahKirim = s => !!s.kode && (s.oto || terkirim[key(s)] === s.kode);
    const grup = s => !s.wa ? 'kosong' : s.verif ? 'ok' : 'belum';
    const GRUP_WA = { kosong: 'Belum isi nomor', belum: 'Belum terverifikasi', ok: 'Terverifikasi' };
    const pesanKode = s => `Halo ${s.panggilan || s.nama}, ini Pak Puguh.\nKode verifikasi WhatsApp Portal Remidi kamu: *${s.kode}*\n\nBuka ${portal} lalu masukkan kode ini di beranda. Terima kasih.`;

    const dasar = A.wa.filter(s => !f.wKelas || s.kelas === f.wKelas);
    const rows = f.wStat ? dasar.filter(s => grup(s) === f.wStat) : dasar;
    const antre = rows.filter(s => grup(s) === 'belum' && s.kode && !sudahKirim(s));
    const n = g => dasar.filter(s => grup(s) === g).length;
    const kartu = (g, cls = '') => `<button type="button" class="stat stat-btn ${cls}" data-ws="${g}" aria-pressed="${f.wStat === g}">
        <div class="v">${n(g)}</div><div class="l">${GRUP_WA[g]}</div></button>`;
    const statusSel = s => {
      const g = grup(s);
      if (g === 'kosong') return '<span class="badge b-remidi">Belum isi nomor</span>';
      if (g === 'ok') return `<span class="badge b-ok">Terverifikasi</span><div class="tiny muted">${esc(tglJam(s.verif.slice(0, 16)) || s.verif)}</div>`;
      return sudahKirim(s) ? '<span class="badge b-tunggu">Kode terkirim</span>' : '<span class="badge b-tutup">Belum terverifikasi</span>';
    };
    const aksi = (s, i) => {
      const g = grup(s);
      const isi = `<button class="btn ${g === 'kosong' ? 'btn-primary' : 'btn-ghost'} btn-sm" data-wa="isi" data-i="${i}">${g === 'kosong' ? 'Isi nomor' : 'Ubah nomor'}</button>`;
      if (g === 'kosong') return isi;
      const ulang = `<button class="btn btn-ghost btn-sm" data-wa="ulang" data-i="${i}">Minta isi ulang</button>`;
      if (g === 'ok') return `<a class="btn btn-ghost btn-sm" href="${waTo(s.wa62, `Halo ${s.panggilan || s.nama}, `)}" target="_blank" rel="noopener">Chat</a> ${isi} ${ulang}`;
      return `<button class="btn ${sudahKirim(s) ? 'btn-ghost' : 'btn-primary'} btn-sm" data-wa="kirim" data-i="${i}">${sudahKirim(s) ? 'Kirim lagi' : 'Kirim kode'}</button>
        <button class="btn btn-ghost btn-sm" data-wa="valid" data-i="${i}" title="Nomor sudah Bapak/Ibu pastikan benar">Tandai valid</button> ${isi} ${ulang}`;
    };

    body.innerHTML = `
      <div class="filters">
        <select class="input" id="wk" aria-label="Filter kelas">${optKelas(f.wKelas || '')}</select>
        <div class="spacer grow"></div>
        <button class="btn btn-ghost btn-sm" id="wMuat">Muat ulang</button>
        <button class="btn btn-ghost btn-sm" id="wPeriksa" title="Cek nomor yang belum terverifikasi, lewat Fonnte">Periksa nomor di WA</button>
        <button class="btn btn-accent btn-sm" id="wNext" ${antre.length ? '' : 'disabled'}>Kirim kode berikutnya${antre.length ? ` (${antre.length})` : ''}</button>
      </div>
      <div class="stats stats-3">${kartu('kosong', 'accent')}${kartu('belum')}${kartu('ok')}</div>
      <p class="small muted" style="margin:-6px 0 14px">Tekan <b>Kirim kode</b>: WhatsApp terbuka dengan pesan berisi kode, tinggal tekan kirim. Siswa memasukkan kode itu di beranda portal, lalu statusnya otomatis menjadi <b>Terverifikasi</b>. Tombol <b>Kirim kode berikutnya</b> membuka siswa berikutnya yang belum dikirimi kode.</p>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Kelas</th><th>Abs</th><th>Nama</th><th>No. WhatsApp</th><th>Status</th><th>Kode</th><th></th></tr></thead>
        <tbody>${rows.length ? rows.map((s, i) => `<tr>
          <td>${esc(s.kelas)}</td><td class="num">${s.absen}</td><td>${esc(s.nama)}</td>
          <td class="num">${s.wa ? esc(s.wa) : '<span class="muted">–</span>'}${s.ganda && s.ganda.length ? `<div class="tiny" style="color:var(--danger)">Sama dengan ${esc(s.ganda.join(', '))}</div>` : ''}</td>
          <td>${statusSel(s)}</td>
          <td class="num"><b>${esc(s.kode || '')}</b></td>
          <td style="text-align:right;white-space:nowrap">${aksi(s, i)}</td></tr>`).join('')
          : '<tr><td colspan="7" class="muted" style="text-align:center;padding:22px">Tidak ada siswa untuk filter ini.</td></tr>'}</tbody></table></div>

      <details class="card mt" id="wImpor" ${f.wImporBuka ? 'open' : ''}>
        <summary><b>Tambah banyak nomor sekaligus (tempel dari Excel / ketik)</b></summary>
        <p class="small muted" style="margin-top:10px">Untuk satu-dua siswa, cukup tekan <b>Isi nomor</b> / <b>Ubah nomor</b> di tabel. Untuk banyak siswa:
          pilih kelasnya, lalu tempel baris yang berisi <b>nama siswa dan nomor WA</b> (urutan kolom bebas, kolom lain diabaikan). Bisa juga diketik, satu siswa per baris, misalnya <i>Aimar 089673029969</i>.
          Siswa dicocokkan dengan <b>nama</b>, jadi nomor absen yang berbeda tidak masalah. Periksa pratinjaunya, lalu simpan. Nomor yang disimpan langsung dianggap terverifikasi.</p>
        <div class="filters" style="margin:10px 0">
          <select class="input" id="wtk" aria-label="Kelas untuk data yang ditempel"><option value="">Kelas: ikut kolom data</option>${A.data.kelas.map(k => `<option ${(f.wtKelas ?? f.wKelas) === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
        </div>
        <textarea class="input" id="wt" rows="7" placeholder="AIMAR YUTAKA BIMA SUROSO&#9;089673029969&#10;Aisyah 0882-0068-72103&#10;VII C&#9;5&#9;ALIFIANDRA NAUFAL&#9;+62 856-4250-2273"></textarea>
        <div id="wPrev" class="mt"></div>
        <button class="btn btn-primary mt" id="wGo" disabled>Simpan nomor</button>
      </details>`;

    const set = (k, v) => { f[k] = v; tabWA(); };
    $('#wk').onchange = e => set('wKelas', e.target.value);
    $$('[data-ws]').forEach(b => b.onclick = () => set('wStat', f.wStat === b.dataset.ws ? '' : b.dataset.ws));
    $('#wMuat').onclick = async e => {
      const btn = e.currentTarget;
      setBusy(btn, true, 'Memperbarui...');
      try {
        A.wa = await api('adminDaftarWA', {}, A.token);
        if (A.tab === 'wa') tabWA();
        toast('Daftar nomor sudah diperbarui.');
      } catch (er) { gagal(er); setBusy(btn, false); }
    };

    $('#wPeriksa').onclick = async e => {
      const btn = e.currentTarget;
      setBusy(btn, true, 'Memeriksa...');
      try {
        const r = await api('adminPeriksaWA', {}, A.token);
        if (!r.tidak.length) toast(r.diperiksa ? `${r.diperiksa} nomor diperiksa, semuanya terdaftar di WhatsApp.` : 'Tidak ada nomor yang perlu diperiksa.');
        else if (await confirmBox({
          title: `${r.tidak.length} nomor tidak terdaftar di WhatsApp`,
          body: `${r.tidak.map(x => `${esc(x.kelas)}/${x.absen} ${esc(x.nama)} · ${esc(x.wa)}`).join('<br>')}<br><br>Nomor ini dihapus, lalu siswa diminta mengisi ulang saat membuka portal.`,
          ok: 'Hapus & minta isi ulang', okClass: 'btn-danger'
        })) {
          for (const x of r.tidak) await api('adminResetWA', { kelas: x.kelas, absen: x.absen }, A.token);
          A.waUbah = Date.now();
          A.waPerlu = (A.waPerlu || []).filter(y => !r.tidak.some(x => kunciPerlu(x) === kunciPerlu(y)));
          A.wa = await api('adminDaftarWA', {}, A.token);
          if (A.tab === 'wa') tabWA();
          perbaruiBadge();
          toast(`${r.tidak.length} siswa diminta mengisi ulang nomornya.`);
          return;
        }
      } catch (er) { gagal(er); }
      setBusy(btn, false);
    };

    const kirim = s => {
      window.open(waTo(s.wa62, pesanKode(s)), '_blank', 'noopener');
      terkirim[key(s)] = s.kode;
      store.set(KEY_WA_KIRIM, terkirim);
      tabWA();
      perbaruiBadge();
    };
    $('#wNext').onclick = () => { if (antre[0]) kirim(antre[0]); };
    $$('[data-wa]').forEach(b => b.onclick = async () => {
      const s = rows[+b.dataset.i];
      if (b.dataset.wa === 'kirim') return kirim(s);
      if (b.dataset.wa === 'isi') return dialogNomor(s, () => tabWA());
      if (b.dataset.wa === 'valid') {
        if (!await confirmBox({ title: 'Tandai nomor valid?', body: `${esc(s.nama)} · ${esc(s.wa)}<br>Gunakan jika Bapak/Ibu sudah memastikan nomor ini benar milik siswa.`, ok: 'Tandai valid' })) return;
        setBusy(b, true);
        try { await api('adminTandaiWA', { kelas: s.kelas, absen: s.absen }, A.token); A.waUbah = Date.now(); const t = new Date(), p2 = x => String(x).padStart(2, '0'); s.verif = `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())} ${p2(t.getHours())}:${p2(t.getMinutes())}`; s.kode = ''; A.waPerlu = (A.waPerlu || []).filter(y => kunciPerlu(y) !== key(s)); toast('Ditandai terverifikasi.'); tabWA(); perbaruiBadge(); }
        catch (e) { gagal(e); setBusy(b, false); }
      }
      if (b.dataset.wa === 'ulang') {
        if (!await confirmBox({ title: 'Minta siswa mengisi ulang?', body: `Nomor ${esc(s.wa)} milik ${esc(s.nama)} akan dihapus. Saat membuka portal, siswa diminta menulis nomornya lagi.`, ok: 'Hapus nomor', okClass: 'btn-danger' })) return;
        setBusy(b, true);
        try { await api('adminResetWA', { kelas: s.kelas, absen: s.absen }, A.token); A.waUbah = Date.now(); s.wa = ''; s.wa62 = ''; s.verif = ''; s.kode = ''; toast('Nomor dihapus. Siswa akan diminta mengisi ulang.'); tabWA(); }
        catch (e) { gagal(e); setBusy(b, false); }
      }
    });

    // ---- tambah banyak nomor sekaligus ----
    $('#wImpor').ontoggle = e => { f.wImporBuka = e.target.open; };
    let siap = [];
    const pratinjau = () => {
      const kelasPilih = $('#wtk').value;
      f.wtKelas = kelasPilih;
      const lines = $('#wt').value.split(/\r?\n/).filter(l => l.trim() && !/^\s*(nama|kelas|no\.?\s*absen|nomor absen)\b/i.test(l));
      const dipakai = new Map();
      const hasil = lines.map((l, i) => {
        const b = bacaBaris(l);
        const h = { no: i + 1, asli: l.replace(/\t/g, ' · ').slice(0, 70), b };
        if (b.ilmiah) return { ...h, err: 'Nomor terbaca sebagai angka Excel (misal 8,8E+11). Ubah kolom nomor di Excel menjadi Teks lalu salin lagi.' };
        if (!b.nomorAsli) return { ...h, err: 'Nomor WA tidak ditemukan di baris ini.' };
        const d = normWA(b.nomorAsli);
        if (!d) return { ...h, err: `Nomor "${b.nomorAsli}" tidak wajar (harus 10–13 angka, diawali 08).` };
        const c = cocokSiswa(b, kelasPilih);
        if (c.err) return { ...h, err: c.err, d };
        const k = `${c.s.kelas}|${c.s.absen}`;
        if (dipakai.has(k)) return { ...h, err: `Siswa yang sama dengan baris ${dipakai.get(k)}.`, d, s: c.s };
        dipakai.set(k, i + 1);
        return { ...h, d, s: c.s, kira: c.kira, lewatAbsen: c.lewatAbsen };
      });
      siap = hasil.filter(h => !h.err && h.s.wa62 !== h.d);
      const sama = hasil.filter(h => !h.err && h.s.wa62 === h.d).length;
      const salah = hasil.filter(h => h.err).length;
      $('#wPrev').innerHTML = !hasil.length ? '' : `
        <p class="small"><b>${siap.length}</b> nomor siap disimpan${sama ? ` · ${sama} sudah sama, dilewati` : ''}${salah ? ` · <span style="color:var(--danger)"><b>${salah}</b> baris bermasalah</span>` : ''}.</p>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>#</th><th>Data ditempel</th><th>Dicocokkan dengan</th><th>Nomor</th><th>Keterangan</th></tr></thead>
          <tbody>${hasil.map(h => `<tr>
            <td class="num">${h.no}</td><td class="small">${esc(h.asli)}</td>
            <td>${h.s ? `${esc(h.s.kelas)} · ${h.s.absen}. ${esc(h.s.nama)}` : '<span class="muted">–</span>'}</td>
            <td class="num">${h.d ? esc(tampilWA(h.d)) : '<span class="muted">–</span>'}</td>
            <td class="small">${h.err ? `<span style="color:var(--danger)">${esc(h.err)}</span>`
              : h.s.wa62 === h.d ? '<span class="muted">Sudah tersimpan</span>'
              : [h.kira ? '<span class="badge b-tunggu">nama mirip, cek lagi</span>' : '', h.lewatAbsen ? '<span class="badge b-tunggu">dicocokkan lewat no. absen</span>' : '',
                 h.s.wa62 ? `mengganti ${esc(h.s.wa)}` : '<span class="wa-ok">baru</span>'].filter(Boolean).join(' ')}</td></tr>`).join('')}</tbody></table></div>`;
      $('#wGo').disabled = !siap.length;
      $('#wGo').textContent = siap.length ? `Simpan ${siap.length} nomor` : 'Simpan nomor';
    };
    $('#wt').oninput = pratinjau;
    $('#wtk').onchange = pratinjau;
    $('#wGo').onclick = async (e) => {
      const btn = e.currentTarget;
      setBusy(btn, true, 'Menyimpan...');
      try {
        const r = await simpanNomor(siap.map(h => ({ kelas: h.s.kelas, absen: h.s.absen, nomor: h.d })));
        if (r.gagal.length) {
          toast(`${r.berhasil} nomor tersimpan, ${r.gagal.length} gagal.`, true);
          $('#wPrev').insertAdjacentHTML('afterbegin', `<div class="notice err small" style="margin-bottom:10px">${r.gagal.map(g => { const h = siap[g.baris - 1]; return `${esc(h ? h.s.nama : 'Baris ' + g.baris)}: ${esc(g.pesan)}`; }).join('<br>')}</div>`);
          setBusy(btn, false);
          return;
        }
        toast(`${r.berhasil} nomor tersimpan dan terverifikasi.`);
        $('#wt').value = '';
        tabWA();
      } catch (er) { gagal(er); setBusy(btn, false); }
    };
  }

  // ------------------------------------------------------------
  // TAB PENGATURAN
  // ------------------------------------------------------------
  function tabSet() {
    const p = A.data.pengaturan;
    $('#tabBody').innerHTML = `
      <div class="set-grid">
      <div class="set-col">
      <div class="card">
        <h2>Pengaturan aplikasi</h2>
        <form id="fs">
          <div class="field"><label class="lbl">Nama aplikasi</label><input class="input" name="NAMA_APLIKASI" value="${esc(p.NAMA_APLIKASI)}"></div>
          <div class="field"><label class="lbl">Semester aktif</label><input class="input" name="SEMESTER" value="${esc(p.SEMESTER)}">
            <div class="tiny">Saat semester baru: ganti teks ini (misal 2026/2027 Genap), lalu impor nilai baru. Data pengumpulan semester lama tetap tersimpan.</div></div>
          <div class="field"><label class="lbl">KKTP</label><input class="input" name="KKTP" type="number" min="0" max="100" value="${esc(p.KKTP)}"></div>
          <div class="field"><label class="lbl">Nomor WA guru (format 62...)</label><input class="input" name="WA_GURU" value="${esc(p.WA_GURU)}"></div>
          <div class="field"><label class="lbl">Daftar kelas (pisahkan dengan koma)</label><input class="input" name="KELAS" value="${esc(p.KELAS)}"></div>
          <button class="btn btn-primary" id="bs">Simpan pengaturan</button>
        </form>
      </div>
      <div class="card">
        <h2>Pengiriman koreksi</h2>
        <div class="field"><label class="lbl" for="jeda">Kirim otomatis setiap (detik)</label>
          <input class="input" id="jeda" type="number" min="3" max="60" value="${Math.round(jedaKirim() / 1000)}" style="max-width:140px">
          <div class="tiny">Keputusan Setuju/Tolak disimpan di perangkat ini dulu, lalu dikirim bersamaan setiap beberapa detik. Pengaturan ini berlaku untuk perangkat ini saja.</div></div>
        <button class="btn btn-ghost" id="bj" type="button">Simpan jeda</button>
      </div>
      <div class="card">
        <h2>Ganti sandi admin</h2>
        <form id="fp">
          <div class="field"><label class="lbl">Sandi lama</label><input class="input" type="password" name="lama" required autocomplete="current-password"></div>
          <div class="field"><label class="lbl">Sandi baru (min. 6 karakter)</label><input class="input" type="password" name="baru" required minlength="6" autocomplete="new-password"></div>
          <button class="btn btn-ghost" id="bp">Ganti sandi</button>
        </form>
      </div>
      </div>
      <div class="set-col">
      <div class="card">
        <h2>Isi pesan pengingat WA</h2>
        <p class="small muted" style="margin-top:-4px">Dipakai untuk semua pengingat di tab Rekap: tombol <b>Ingatkan</b>, <b>Gabung</b>, dan <b>Kirim otomatis</b>.</p>
        <div id="tpStatus" class="small" style="margin-bottom:10px"></div>
        <div class="field"><label class="lbl" for="tpT">Isi pesan</label>
          <textarea class="input" id="tpT" rows="7" maxlength="2000"></textarea>
          <div class="tiny muted" style="margin-top:6px">Kotak ini sudah berisi pesan standar. Tambahkan kalimat Bapak di mana saja, misalnya di baris paling bawah. Kode dalam kurung kurawal akan diganti otomatis untuk tiap anak. Klik kode di bawah untuk menyisipkannya di posisi kursor.</div>
          <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${KODE_ISIAN.map(([k]) => `<button type="button" class="btn btn-ghost btn-sm" data-kode="${k}">{${k}}</button>`).join('')}</div>
        </div>
        <div class="field"><div class="lbl">Pratinjau <span class="tiny muted" id="tpSiapa"></span></div>
          <pre class="small" id="tpPrev" style="white-space:pre-wrap;margin:0;padding:12px 14px;border-radius:12px;background:var(--bg);box-shadow:var(--inset-sm);font-family:inherit"></pre></div>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary" type="button" id="tpS">Simpan pesan</button>
          <button class="btn btn-ghost" type="button" id="tpB">Kembalikan ke pesan standar</button>
        </div>
        <details style="margin-top:16px">
          <summary class="small" style="cursor:pointer"><b>Panduan kode isian</b></summary>
          <p class="small muted">Tulis kode persis seperti di tabel, lengkap dengan kurung kurawal. Saat dikirim, kode diganti data masing-masing anak.</p>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Kode</th><th>Diganti dengan</th><th>Contoh hasil</th></tr></thead>
            <tbody>${KODE_ISIAN.map(([k, ket, cth]) => `<tr><td><code>{${k}}</code></td><td class="small">${esc(ket)}</td><td class="small" style="white-space:pre-wrap">${esc(cth)}</td></tr>`).join('')}</tbody>
          </table></div>
          <p class="small muted" style="margin-top:10px"><b>Tips:</b> {isi} dan {daftar} sudah memuat batas tiap remidi, jadi {batas} tidak wajib. Pakai {isi} untuk kalimat standar, atau {daftar} bila ingin menulis kalimat pembukanya sendiri. Huruf tebal di WhatsApp: *teks*. Miring: _teks_. Tekan Enter untuk baris baru.</p>
          <p class="small muted"><b>Contoh pesan:</b></p>
          <pre class="small" style="white-space:pre-wrap;margin:0;padding:10px 12px;border-radius:10px;background:var(--bg);box-shadow:var(--inset-sm);font-family:inherit">Selamat pagi {nama}, ini Pak Puguh.
Kamu masih punya {jumlah} remidi:
{daftar}

Kerjakan sebelum {batas} di {link}
Semangat ya!</pre>
          <button type="button" class="link-btn small" id="tpContoh" style="margin-top:8px">Pakai contoh ini</button>
          <p class="small muted" style="margin-top:12px"><b>Pesan standar</b> (isi awal kotak):</p>
          <pre class="small" style="white-space:pre-wrap;margin:0;padding:10px 12px;border-radius:10px;background:var(--bg);box-shadow:var(--inset-sm);font-family:inherit">${esc(TEMPLATE_BAWAAN)}</pre>
        </details>
      </div>
      <div class="card">
        <h2>WhatsApp otomatis (Fonnte)</h2>
        <p class="small muted" style="margin-top:-4px">Dipakai tombol <b>Kirim otomatis</b> di tab Rekap dan untuk kode verifikasi otomatis. Token diambil dari dasbor fonnte.com → menu Device. Token disimpan tersembunyi di server, tidak di spreadsheet.</p>
        <div id="fnStatus" class="small muted" style="margin-bottom:12px">Memeriksa…</div>
        <form id="fnF" autocomplete="off">
          <div class="field"><label class="lbl" for="fnT">Token Fonnte</label>
            <input class="input" id="fnT" type="password" autocomplete="off" spellcheck="false" placeholder="Tempel token dari Fonnte"></div>
          <div class="row" style="gap:10px;flex-wrap:wrap">
            <button class="btn btn-primary" id="fnS">Simpan token</button>
            <button class="btn btn-ghost" type="button" id="fnTes" disabled>Kirim pesan uji ke WA guru</button>
            <button class="btn btn-ghost" type="button" id="fnH" disabled>Hapus token</button>
          </div>
        </form>
        <label class="row" style="gap:10px;align-items:flex-start;margin-top:16px;cursor:pointer">
          <input type="checkbox" id="fnKode" disabled style="width:20px;height:20px;flex:none">
          <span><b>Kirim kode verifikasi otomatis</b><br>
            <span class="small muted">Saat siswa menyimpan nomor, kode langsung dikirim dari nomor Bapak. Nomor yang tidak terdaftar di WhatsApp ditolak. Maks. 3 kali per siswa per hari.</span></span>
        </label>
        <div class="tiny muted" id="fnKodeInfo" style="margin-top:6px"></div>
      </div>
      </div>
      </div>
      <p class="small muted mt">Link untuk siswa: <a href="${esc(location.href.replace(/admin\.html.*$/, ''))}" target="_blank" rel="noopener">${esc(location.href.replace(/admin\.html.*$/, ''))}</a></p>`;
    // ---- isi pesan pengingat ----
    const tpSimpanan = () => (A.data.pengaturan || {}).TEMPLATE_WA || '';
    const tpRapi = t => t.replace(/\r\n/g, '\n').trim();
    const tpBawaan = t => tpRapi(t) === TEMPLATE_BAWAAN;
    // contoh anak untuk pratinjau: yang punya remidi belum selesai, kalau tidak ada siapa saja
    const tpContohAnak = (() => {
      const r = A.data.rekap.find(perluIngat) || A.data.rekap[0];
      if (!r) return null;
      const list = A.data.rekap.filter(x => x.kelas === r.kelas && x.absen === r.absen && perluIngat(x));
      const s = (A.wa || []).find(x => x.kelas === r.kelas && x.absen === r.absen);
      return { list: list.length ? list : [r], s: s || { panggilan: '' } };
    })();
    const tpSegar = () => {
      const t = $('#tpT').value;
      const ubah = tpRapi(t) !== (tpSimpanan() || TEMPLATE_BAWAAN);
      $('#tpStatus').innerHTML = (tpSimpanan() ? '<span class="badge b-ok">Pesan buatan Bapak</span>' : '<span class="badge">Pesan standar</span>')
        + (ubah ? ' <span class="tiny" style="color:var(--danger)">ada perubahan yang belum disimpan</span>' : '');
      if (!tpContohAnak) { $('#tpPrev').textContent = 'Belum ada data rekap untuk pratinjau.'; return; }
      const { list, s } = tpContohAnak;
      $('#tpSiapa').textContent = `(contoh: ${list[0].kelas} · ${list[0].absen}. ${list[0].nama})`;
      const lama = A.data.pengaturan.TEMPLATE_WA;
      A.data.pengaturan.TEMPLATE_WA = tpBawaan(t) ? '' : tpRapi(t);
      $('#tpPrev').textContent = pesanIngat(list, s);
      A.data.pengaturan.TEMPLATE_WA = lama;
      const tanpaDaftar = tpRapi(t) && !/\{(isi|daftar|remidi)\}/i.test(t);
      $('#tpSiapa').textContent += tanpaDaftar ? ' · Perhatian: pesan belum memuat {isi}, {daftar}, atau {remidi}, anak tidak tahu remidi mana.' : '';
    };
    $('#tpT').value = tpSimpanan() || TEMPLATE_BAWAAN;
    $('#tpT').oninput = tpSegar;
    $$('[data-kode]').forEach(b => b.onclick = () => {
      const ta = $('#tpT'), kode = `{${b.dataset.kode}}`;
      const a = ta.selectionStart ?? ta.value.length, z = ta.selectionEnd ?? ta.value.length;
      ta.value = ta.value.slice(0, a) + kode + ta.value.slice(z);
      ta.focus(); ta.selectionStart = ta.selectionEnd = a + kode.length;
      tpSegar();
    });
    $('#tpContoh').onclick = () => {
      $('#tpT').value = 'Selamat pagi {nama}, ini Pak Puguh.\nKamu masih punya {jumlah} remidi:\n{daftar}\n\nKerjakan sebelum {batas} di {link}\nSemangat ya!';
      tpSegar();
    };
    const tpKirim = async (teks, tombol, pesanOk) => {
      setBusy(tombol, true, 'Menyimpan...');
      try {
        const r = await api('adminSimpanTemplate', { teks }, A.token);
        A.data.pengaturan.TEMPLATE_WA = r.teks; $('#tpT').value = r.teks || TEMPLATE_BAWAAN; toast(pesanOk); tpSegar();
      } catch (er) {
        if (!gagal(er) && /Aksi tidak dikenal/.test(er.message)) toast('Butuh Code.gs versi terbaru. Tempel Code.gs baru lalu deploy versi baru.', true);
      }
      setBusy(tombol, false);
    };
    $('#tpS').onclick = () => {
      const t = $('#tpT').value;
      if (!tpRapi(t) || tpBawaan(t)) tpKirim('', $('#tpS'), 'Memakai pesan standar.');
      else tpKirim(t, $('#tpS'), 'Isi pesan tersimpan. Dipakai untuk semua pengingat.');
    };
    $('#tpB').onclick = () => { if (confirm('Kembalikan ke pesan standar? Perubahan Bapak akan dihapus.')) tpKirim('', $('#tpB'), 'Kembali memakai pesan standar.'); };
    tpSegar();
    const fnTampil = st => {
      if (!$('#fnStatus')) return;
      $('#fnStatus').innerHTML = st.aktif
        ? `<span class="badge b-ok">Terpasang</span> Token tersimpan aman di server (berakhiran <b>…${esc(st.ujung)}</b>) dan tetap ada walau aplikasi diperbarui. Kolom di bawah memang selalu tampil kosong demi keamanan.`
        : '<span class="badge b-remidi">Belum terpasang</span> Tempel token, lalu Simpan.';
      $('#fnTes').disabled = !st.aktif; $('#fnH').disabled = !st.aktif;
      // Token tidak pernah dikirim balik utuh: kolom dikosongkan, tapi ditandai jelas bahwa token sudah tersimpan.
      $('#fnT').placeholder = st.aktif ? `●●●●●●●● …${st.ujung}  (sudah tersimpan, tidak perlu diisi lagi)` : 'Tempel token dari Fonnte';
      $('label[for="fnT"]').textContent = st.aktif ? 'Ganti token Fonnte (opsional)' : 'Token Fonnte';
      $('#fnS').textContent = st.aktif ? 'Ganti token' : 'Simpan token';
      $('#fnKode').disabled = !st.aktif;
      if (!st.aktif) $('#fnKode').checked = false;
      else if ('kodeOtomatis' in st) $('#fnKode').checked = st.kodeOtomatis;
      if ('kodeHariIni' in st) $('#fnKodeInfo').textContent = `Kode terkirim otomatis hari ini: ${st.kodeHariIni} dari batas ${st.kodeMaks}.`;
    };
    $('#fnKode').onchange = async e => {
      const el = e.currentTarget, aktif = el.checked;
      el.disabled = true;
      try { await api('adminSimpanKodeOtomatis', { aktif }, A.token); toast(aktif ? 'Kode otomatis dinyalakan.' : 'Kode otomatis dimatikan.'); }
      catch (er) { el.checked = !aktif; gagal(er); }
      el.disabled = false;
    };
    api('adminStatusFonnte', {}, A.token).then(fnTampil).catch(er => {
      if (gagal(er) || !$('#fnStatus')) return;
      $('#fnStatus').innerHTML = `<span style="color:var(--danger)">${/Aksi tidak dikenal/.test(er.message) ? 'Butuh Code.gs versi terbaru. Tempel Code.gs baru di Apps Script lalu deploy versi baru.' : esc(er.message)}</span>`;
    });
    $('#fnF').onsubmit = async (e) => {
      e.preventDefault();
      const t = $('#fnT').value.trim();
      if (!t) { toast('Tempel token Fonnte dulu.', true); return; }
      setBusy($('#fnS'), true, 'Menyimpan...');
      try { fnTampil(await api('adminSimpanFonnte', { token: t }, A.token)); $('#fnT').value = ''; toast('Token Fonnte tersimpan. Coba kirim pesan uji.'); }
      catch (er) { gagal(er); }
      setBusy($('#fnS'), false);
    };
    $('#fnTes').onclick = async () => {
      setBusy($('#fnTes'), true, 'Mengirim...');
      try { const r = await api('adminTesFonnte', {}, A.token); toast(`Pesan uji dikirim ke ${r.tujuan}. Cek WhatsApp Bapak.`); }
      catch (er) { gagal(er); }
      setBusy($('#fnTes'), false);
    };
    $('#fnH').onclick = async () => {
      if (!confirm('Hapus token Fonnte? Kirim otomatis tidak bisa dipakai sampai token diisi lagi.')) return;
      try { fnTampil(await api('adminSimpanFonnte', { hapus: true }, A.token)); toast('Token Fonnte dihapus.'); }
      catch (er) { gagal(er); }
    };
    $('#bj').onclick = () => {
      const v = Math.min(60, Math.max(3, parseInt($('#jeda').value, 10) || 8));
      store.set('remidi_admin_jeda', v); $('#jeda').value = v;
      toast(`Koreksi dikirim otomatis setiap ${v} detik.`);
    };
    $('#fs').onsubmit = async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      setBusy($('#bs'), true, 'Menyimpan...');
      try { await api('adminSimpanPengaturan', data, A.token); toast('Pengaturan tersimpan.'); await muat(true); }
      catch (er) { gagal(er); setBusy($('#bs'), false); }
    };
    $('#fp').onsubmit = async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      setBusy($('#bp'), true, 'Menyimpan...');
      try { await api('adminGantiSandi', data, A.token); toast('Sandi admin diganti.'); e.target.reset(); }
      catch (er) { gagal(er); }
      setBusy($('#bp'), false);
    };
  }

  // ------------------------------------------------------------
  if (A.token) muat(); else showLogin();
})();
