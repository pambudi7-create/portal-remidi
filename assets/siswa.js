/* Halaman siswa — Portal Remidi */
(function () {
  'use strict';
  const { $, $$, esc, store, api, toast, math, loading, setBusy, viewer, confirmBox, fileToBase64, ukuran, tglIndo, tglJam, batasMs, hitungMundur, kompresFoto } = window.U;
  const view = $('#view');
  const KEY_SESI = 'remidi_sesi';
  const svg = (p, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICON = {
    help: svg('<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>'),
    chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 20l1.1-4.6A8.4 8.4 0 0 1 3 11.5 8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5z"/>'),
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: svg('<path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M2 2l20 20"/>'),
    arrow: svg('<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>'),
    back: svg('<path d="M19 12H5"/><path d="M11 18l-6-6 6-6"/>'),
    check: svg('<path d="M20 6L9 17l-5-5"/>', 'ico ico-lg'),
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 'ico ico-lg'),
    retry: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 'ico ico-lg'),
    phone: svg('<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>', 'ico ico-lg'),
    camera: svg('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3.5"/>', 'ico ico-lg')
  };

  const S = {
    sesi: store.get(KEY_SESI),   // { token, siswa }
    info: null,
    beranda: null
  };

  // Sesi dari admin (tombol "Dashboard siswa"): #sesi=<base64 JSON>, langsung dihapus dari alamat.
  (function () {
    const m = location.hash.match(/^#sesi=(.+)$/);
    if (!m) return;
    try {
      const r = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
      if (r && r.token && r.siswa) { S.sesi = r; store.set(KEY_SESI, r); }
    } catch (e) { }
    history.replaceState(null, '', location.pathname + location.search);
  })();

  /** Penanda di atas halaman saat guru membuka dashboard atas nama siswa. */
  function guruBar() {
    const lama = $('#guruBar'); if (lama) lama.remove();
    if (!S.sesi || !S.sesi.guru) return;
    const el = document.createElement('div');
    el.id = 'guruBar'; el.className = 'guru-bar'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="guru-bar-inner"><span>Mode guru · melihat sebagai <b>${esc(S.sesi.siswa.nama)}</b> (${esc(S.sesi.siswa.kelas)}/${S.sesi.siswa.absen})</span>
      <button type="button" id="guruKeluar">Keluar</button></div>`;
    document.body.prepend(el);
    $('#guruKeluar').onclick = () => { store.del(KEY_SESI); S.sesi = null; guruBar(); showLogin(); };
  }

  // ------------------------------------------------------------
  // Navigasi sederhana (tombol kembali HP kembali ke beranda)
  // ------------------------------------------------------------
  window.addEventListener('popstate', () => { if (S.sesi) showBeranda(); });
  function push(name) { try { history.pushState({ v: name }, '', location.pathname + location.search); } catch (e) { } }

  $('#btnLogout').onclick = async () => {
    const ok = await confirmBox({ title: 'Keluar dari akun?', body: 'Kamu perlu memasukkan password lagi saat masuk berikutnya.', ok: 'Keluar' });
    if (!ok) return;
    store.del(KEY_SESI);
    S.sesi = null;
    guruBar();
    showLogin();
  };

  function sesiHabis(e) {
    if (String(e && e.message).indexOf('SESI_HABIS') >= 0) {
      store.del(KEY_SESI);
      S.sesi = null;
      toast('Sesi berakhir. Silakan masuk lagi.', true);
      showLogin();
      return true;
    }
    return false;
  }

  function waLink(pesan) {
    const wa = (S.info && S.info.wa) || (S.beranda && S.beranda.wa) || '';
    return 'https://wa.me/' + String(wa).replace(/\D/g, '') + '?text=' + encodeURIComponent(pesan);
  }

  // ------------------------------------------------------------
  // LOGIN
  // ------------------------------------------------------------
  async function showLogin() {
    $('#btnLogout').hidden = true;
    view.innerHTML = loading();
    try {
      S.info = S.info || await api('info');
      $('#appName').textContent = S.info.nama;
      document.title = S.info.nama;
    } catch (e) {
      view.innerHTML = `<div class="notice err">${esc(e.message)}</div>
        <button class="btn btn-primary mt" onclick="location.reload()">Coba lagi</button>`;
      return;
    }
    const st = { kelas: '', siswa: null, daftar: [] };
    const daftarCache = {};

    view.innerHTML = `
      <section class="login">
        <header class="page-head">
          <p class="eyebrow">Matematika · Semester ${esc(S.info.semester || '')}</p>
          <h1>Masuk</h1>
          <p class="lead">Pilih kelas dan namamu, lalu masukkan password SSO.</p>
        </header>
        <form id="fLogin" class="form" novalidate>
          <div class="field">
            <label class="lbl" for="selKelas">Kelas</label>
            <div class="select-wrap">
              <select id="selKelas" class="input" required>
                <option value="" selected disabled>Pilih kelas</option>
                ${S.info.kelas.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field">
            <label class="lbl" for="selNama">Nama</label>
            <div class="select-wrap">
              <select id="selNama" class="input" required disabled>
                <option value="" selected disabled>Pilih kelas dulu</option>
              </select>
            </div>
            <p class="hint" id="namaHint" aria-live="polite"></p>
          </div>
          <div class="field">
            <label class="lbl" for="pw">Password</label>
            <div class="input-group">
              <input id="pw" class="input" type="password" inputmode="numeric" autocomplete="current-password" required disabled>
              <button type="button" class="input-addon" id="togglePw" aria-label="Tampilkan password" aria-pressed="false" disabled>${ICON.eye}</button>
            </div>
          </div>
          <p id="loginErr" class="field-error" role="alert" hidden></p>
          <button class="btn btn-primary btn-block btn-lg" id="btnMasuk" type="submit" disabled>Masuk</button>
        </form>
        <aside class="help-card" aria-labelledby="helpTitle">
          <div class="help-ico" aria-hidden="true">${ICON.help}</div>
          <div class="help-body">
            <h2 class="help-title" id="helpTitle">Lupa password SSO atau tidak bisa masuk?</h2>
            <p class="help-text">Tanya Pak Puguh. Pilih kelas dan namamu dulu supaya pesannya otomatis terisi.</p>
          </div>
          <a id="lupaPw" class="btn btn-help" href="#" target="_blank" rel="noopener">${ICON.chat}Tanya Pak Puguh</a>
        </aside>
      </section>`;

    const selKelas = $('#selKelas'), selNama = $('#selNama'), pw = $('#pw'), btn = $('#btnMasuk');

    const updLupa = () => {
      const s = st.siswa;
      const msg = s
        ? `Halo Pak Puguh, saya ${s.nama}, kelas ${st.kelas} no. absen ${s.absen}. Saya lupa password SSO untuk masuk Portal Remidi. Mohon bantuannya, terima kasih.`
        : `Halo Pak Puguh, saya lupa password SSO untuk masuk Portal Remidi. Nama: ... Kelas: ... No. absen: ...`;
      $('#lupaPw').href = waLink(msg);
    };
    const updState = () => {
      pw.disabled = !st.siswa; $('#togglePw').disabled = !st.siswa;
      btn.disabled = !st.siswa || !pw.value.trim();
      updLupa();
    };
    updState();

    selKelas.onchange = async () => {
      const kelas = selKelas.value;
      st.kelas = kelas; st.siswa = null;
      $('#loginErr').hidden = true;
      selNama.disabled = true;
      selNama.innerHTML = `<option value="" selected disabled>Memuat daftar nama...</option>`;
      $('#namaHint').textContent = '';
      updState();
      try {
        const daftar = daftarCache[kelas] || await api('daftarSiswa', { kelas });
        daftarCache[kelas] = daftar;
        if (st.kelas !== kelas) return;
        st.daftar = daftar;
        selNama.innerHTML = `<option value="" selected disabled>Pilih namamu</option>` +
          daftar.map(s => `<option value="${s.absen}">${s.absen}. ${esc(s.nama)}</option>`).join('');
        selNama.disabled = false;
        $('#namaHint').textContent = `${daftar.length} siswa di kelas ${kelas}. Angka di depan nama adalah nomor absen.`;
        selNama.focus();
      } catch (e) {
        selNama.innerHTML = `<option value="" selected disabled>Gagal memuat</option>`;
        $('#loginErr').textContent = e.message; $('#loginErr').hidden = false;
      }
    };
    selNama.onchange = () => {
      st.siswa = st.daftar.find(s => String(s.absen) === selNama.value) || null;
      pw.value = ''; $('#loginErr').hidden = true;
      updState();
      if (st.siswa) pw.focus();
    };
    pw.oninput = updState;
    $('#togglePw').onclick = (e) => {
      const show = pw.type === 'password';
      pw.type = show ? 'text' : 'password';
      e.currentTarget.setAttribute('aria-pressed', String(show));
      e.currentTarget.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
      e.currentTarget.innerHTML = show ? ICON.eyeOff : ICON.eye;
    };

    $('#fLogin').onsubmit = async (ev) => {
      ev.preventDefault();
      if (!st.siswa || !pw.value.trim()) return;
      setBusy(btn, true, 'Memeriksa...');
      $('#loginErr').hidden = true;
      try {
        const r = await api('login', { kelas: st.kelas, absen: st.siswa.absen, password: $('#pw').value });
        S.sesi = r;
        store.set(KEY_SESI, r);
        guruBar();
        showBeranda();
      } catch (e) {
        $('#loginErr').textContent = /password salah/i.test(e.message)
          ? 'Password SSO salah. Kalau lupa, tekan tombol "Tanya Pak Puguh" di bawah.'
          : e.message;
        $('#loginErr').hidden = false;
        const hc = $('.help-card');
        if (hc) { hc.classList.remove('is-attn'); void hc.offsetWidth; hc.classList.add('is-attn'); }
      } finally { setBusy(btn, false); }
    };
  }

  // ------------------------------------------------------------
  // BERANDA
  // ------------------------------------------------------------
  const STATUS = {
    TUNTAS: { cls: 'is-ok', badge: 'b-ok', label: 'Lulus' },
    TUNTAS_REMIDI: { cls: 'is-ok', badge: 'b-ok', label: 'Lulus' },
    REMIDI: { cls: 'is-remidi', badge: 'b-remidi', label: 'Remidi' },
    MENUNGGU: { cls: 'is-tunggu', badge: 'b-tunggu', label: 'Menunggu dikoreksi' },
    DITOLAK: { cls: 'is-tolak', badge: 'b-tolak', label: 'Foto perlu diunggah ulang' },
    DRAF: { cls: 'is-tunggu', badge: 'b-tunggu', label: 'Belum selesai dikirim' },
    DITUTUP: { cls: '', badge: 'b-tutup', label: 'Ditutup' }
  };

  async function showBeranda() {
    $('#btnLogout').hidden = false;
    view.innerHTML = loading();
    let d;
    try {
      d = await api('beranda', {}, S.sesi.token);
      S.beranda = d;
    } catch (e) {
      if (sesiHabis(e)) return;
      view.innerHTML = `<div class="notice err">${esc(e.message)}</div><button class="btn btn-primary mt" id="retry">Coba lagi</button>`;
      $('#retry').onclick = showBeranda;
      return;
    }
    if (S.info) $('#appName').textContent = S.info.nama;
    // d.kontak hanya ada di backend versi baru; tanpa itu fitur WA dilewati.
    const kontak = d.kontak || { wa: '', verif: true };
    if (d.kontak && !kontak.wa && !S.sesi.guru) { showIsiWA('', kontak.otomatis); return; }
    const sapa = (S.sesi.siswa && S.sesi.siswa.panggilan) || d.siswa.nama.split(' ')[0];
    const PERLU = ['REMIDI', 'DITOLAK', 'DRAF'];
    const perlu = d.asesmen.filter(a => PERLU.includes(a.status));
    const lain = d.asesmen.filter(a => !PERLU.includes(a.status));
    const ringkas = !d.asesmen.length ? 'Belum ada nilai asesmen yang diumumkan.'
      : perlu.length ? `${perlu.length} asesmen perlu kamu kerjakan. Batas tuntas (KKTP) ${d.kktp}.`
      : 'Tidak ada remidi yang perlu kamu kerjakan sekarang.';

    const item = (a) => {
      const s = STATUS[a.status] || STATUS.DITUTUP;
      const meta = [];
      if (a.nilaiAsli !== undefined && a.nilaiAsli !== null) meta.push(`Nilai awal <b class="num">${fmt(a.nilaiAsli)}</b>`);
      if (a.percobaan) meta.push(`${a.percobaan}× percobaan`);
      if (a.tutup && a.status === 'DITUTUP') meta.push(`Ditutup ${tglJam(a.tutup)}`);
      let act = '';
      if (a.status === 'REMIDI') act = `<button class="btn btn-accent" data-go="kerjakan" data-id="${a.id}">${a.percobaan ? 'Coba lagi' : 'Kerjakan'}${ICON.arrow}</button>`;
      if (a.status === 'DITOLAK') act = `<button class="btn btn-primary" data-go="ulang" data-id="${a.id}">Unggah ulang foto</button>`;
      if (a.status === 'DRAF') act = `<button class="btn btn-primary" data-go="lanjut" data-id="${a.id}">Lanjutkan kirim foto</button>`;
      let note = '';
      if (a.status === 'DITOLAK' && a.catatan) note = `<p class="row-note is-err">Catatan guru: ${esc(a.catatan)}</p>`;
      if (a.status === 'TUNTAS' || a.status === 'TUNTAS_REMIDI') note = `<p class="row-note is-ok">Kamu tuntas (Lulus). Nilai akan dibagikan saat pembagian rapor.</p>`;
      if (a.status === 'MENUNGGU') note = `<p class="row-note">Pekerjaanmu sudah terkirim. Menunggu dikoreksi Pak Puguh.</p>`;
      if (a.status === 'DITUTUP') note = `<p class="row-note">Waktu remidi sudah ditutup. Kalau perlu dibuka kembali,
        <a href="${waLink(`Halo Pak Puguh, saya ${d.siswa.nama}, kelas ${d.siswa.kelas} no. absen ${d.siswa.absen}. Waktu remidi ${a.nama} sudah ditutup. Bolehkah dibuka kembali? Terima kasih.`)}" target="_blank" rel="noopener">tanya Pak Puguh</a>.</p>`;
      if (a.status === 'REMIDI' && a.tutup && !isNaN(batasMs(a.tutup))) note += `
        <div class="countdown" data-batas="${batasMs(a.tutup)}" role="timer" aria-live="off">
          <span class="cd-label">Sisa waktu</span><b class="cd-val num" data-sisa></b>
          <span class="cd-sub">Batas ${tglJam(a.tutup)}</span>
        </div>`;
      return `<li class="ases ${s.cls}">
          <div class="ases-main">
            <div class="ases-top"><h3 class="ases-title">${esc(a.nama)}</h3><span class="status ${s.badge}">${s.label}</span></div>
            ${meta.length ? `<p class="ases-meta">${meta.join('<span aria-hidden="true"> · </span>')}</p>` : ''}${note}
          </div>
          ${act ? `<div class="ases-act">${act}</div>` : ''}
        </li>`;
    };

    view.innerHTML = `
      <header class="page-head">
        <p class="eyebrow">${esc(d.siswa.kelas)} · No. ${d.siswa.absen} · ${esc(d.semester)}</p>
        <h1>Halo, ${esc(sapa)}</h1>
        <p class="lead">${ringkas}</p>
      </header>
      ${kartuWA(kontak)}
      ${perlu.length ? `<h2 class="section-title">Perlu dikerjakan</h2><ul class="ases-list" id="listPerlu">${perlu.map(item).join('')}</ul>` : ''}
      ${lain.length ? `<h2 class="section-title">${perlu.length ? 'Asesmen lainnya' : 'Asesmen'}</h2><ul class="ases-list">${lain.map(item).join('')}</ul>` : ''}
      <details class="howto">
        <summary>Cara mengerjakan remidi</summary>
        <ol class="steps">
          <li>Tekan <b>Kerjakan</b> pada asesmen yang remidi.</li>
          <li>Kerjakan setiap soal di <b>buku tulis</b> dengan cara lengkap dan rapi. Tulis nama, kelas, dan nama asesmen di bagian atas.</li>
          <li>Pilih jawaban yang sesuai hasil hitunganmu di aplikasi.</li>
          <li>Foto pekerjaan di buku (boleh lebih dari satu foto), pastikan jelas dan terbaca, lalu kirim.</li>
          <li>Jika nilaimu sudah di atas KKTP, guru akan mengoreksi fotomu. Jika belum, kamu boleh mencoba lagi.</li>
        </ol>
      </details>`;
    hitungMundur((d.waktuServer || Date.now()) - Date.now(), () => {
      // muat ulang sekali saja supaya status berubah menjadi Ditutup
      if (S.cdMuatUlang) return;
      S.cdMuatUlang = true;
      setTimeout(() => { showBeranda(); setTimeout(() => { S.cdMuatUlang = false; }, 60000); }, 1500);
    });
    const list = view;
    pasangWA(kontak);

    $$('[data-go]', list).forEach(b => b.onclick = () => {
      const a = d.asesmen.find(x => x.id === b.dataset.id);
      if (b.dataset.go === 'kerjakan') showKerjakan(a);
      else showUnggah({ mode: b.dataset.go, ases: a, id: a.idTerakhir, fotoAda: a.fotoTerunggah || 0 });
    });
  }

  function fmt(n) { return n === null || n === undefined ? '-' : String(Math.round(n * 100) / 100).replace('.', ','); }

  // ------------------------------------------------------------
  // NOMOR WHATSAPP (wajib diisi, lalu diverifikasi dengan kode dari guru)
  // ------------------------------------------------------------
  function kartuWA(k) {
    if (!k.wa) return '';
    if (k.verif) return `<p class="wa-line small muted">WhatsApp <b class="num">${esc(k.wa)}</b> <span class="wa-ok">✓ terverifikasi</span> · <a class="link-btn small" href="${waLink(`Halo Pak Puguh, saya ${S.sesi.siswa.nama}, kelas ${S.sesi.siswa.kelas} no. absen ${S.sesi.siswa.absen}. Nomor WhatsApp saya sudah ganti. Mohon dibuka agar saya bisa mengisi nomor baru. Terima kasih.`)}" target="_blank" rel="noopener">Nomor ganti? Hubungi Pak Puguh</a></p>`;
    return `<section class="card wa-card" aria-labelledby="waT">
        <h2 class="wa-title" id="waT">Verifikasi nomor WhatsApp</h2>
        <p class="small">${k.otomatis ? '<b>Kode 4 angka</b> dikirim otomatis' : 'Pak Puguh akan mengirim <b>kode 4 angka</b>'} ke WhatsApp <b class="num">${esc(k.wa)}</b>. Masukkan kodenya di sini.</p>
        <form class="wa-form" id="waForm" novalidate>
          <label class="sr-only" for="waKode">Kode verifikasi</label>
          <input class="input wa-kode num" id="waKode" inputmode="numeric" autocomplete="one-time-code" maxlength="4" placeholder="••••" pattern="[0-9]{4}">
          <button class="btn btn-primary" id="waCek" type="submit">Verifikasi</button>
        </form>
        <p class="small field-err" id="waErr" role="alert"></p>
        <p class="tiny muted">Belum menerima kode? Tidak apa-apa, kamu tetap bisa mengerjakan remidi. ${k.otomatis ? '<button type="button" class="link-btn tiny" id="waUlangKode">Kirim ulang kode</button> · ' : ''}Nomornya salah? <button type="button" class="link-btn tiny" id="waGanti">Ganti nomor</button></p>
      </section>`;
  }

  function pasangWA(k) {
    const g = $('#waGanti');
    if (g) g.onclick = () => showIsiWA(k.wa, k.otomatis);
    const u = $('#waUlangKode');
    if (u) u.onclick = async () => {
      u.disabled = true;
      try { pesanKirim(await api('simpanWA', { nomor: k.wa }, S.sesi.token)); }
      catch (er) { if (sesiHabis(er)) return; $('#waErr').textContent = er.message; }
      u.disabled = false;
    };
    const f = $('#waForm');
    if (!f) return;
    const inp = $('#waKode');
    inp.oninput = () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); $('#waErr').textContent = ''; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (inp.value.length !== 4) { $('#waErr').textContent = 'Kode terdiri dari 4 angka.'; inp.focus(); return; }
      const btn = $('#waCek');
      setBusy(btn, true, 'Memeriksa...');
      try {
        await api('verifWA', { kode: inp.value }, S.sesi.token);
        toast('Nomor WhatsApp terverifikasi. Terima kasih!');
        showBeranda();
      } catch (er) {
        if (sesiHabis(er)) return;
        $('#waErr').textContent = er.message;
        setBusy(btn, false);
      }
    };
  }

  /** Beri tahu siswa hasil pengiriman kode setelah nomor disimpan. */
  function pesanKirim(r) {
    const teks = {
      terkirim: 'Kode verifikasi sudah dikirim ke WhatsApp-mu.',
      tunggu: 'Kode baru saja dikirim. Tunggu 1 menit sebelum meminta lagi.',
      batas: 'Batas kirim kode hari ini sudah habis. Pak Puguh akan mengirimnya.',
      gagal: 'Nomor tersimpan. Kode akan dikirim Pak Puguh.'
    }[r && r.kirim];
    toast(teks || 'Nomor WhatsApp tersimpan.');
  }

  /** Layar isi nomor WhatsApp. Wajib saat nomor belum ada; `lama` terisi saat siswa mengganti nomor. */
  function showIsiWA(lama = '', otomatis = false) {
    $('#btnLogout').hidden = false;
    const ganti = !!lama;
    const nama = (S.sesi.siswa && (S.sesi.siswa.panggilan || S.sesi.siswa.nama.split(' ')[0])) || '';
    view.innerHTML = `
      ${ganti ? `<button class="back-link" id="back">${ICON.back}Beranda</button>` : ''}
      <section class="login wa-auth">
        <header class="page-head">
          <div class="wa-ico" aria-hidden="true">${ICON.phone}</div>
          <p class="eyebrow">${ganti ? 'Ganti nomor' : 'Satu langkah lagi'}</p>
          <h1>${ganti ? 'Nomor WhatsApp baru' : `Halo ${esc(nama)}, isi nomor WhatsApp-mu`}</h1>
          <p class="lead">Nomor ini dipakai Pak Puguh untuk mengingatkan remidi dan tugas. Tulis nomor WhatsApp <b>milikmu sendiri</b> yang aktif.</p>
        </header>
        <form class="form" id="waIsi" novalidate>
          <div class="field">
            <label class="lbl" for="waNo">Nomor WhatsApp</label>
            <input class="input num" id="waNo" type="tel" inputmode="tel" autocomplete="tel" placeholder="Contoh: 081234567890" value="${esc(lama)}" required>
            <div class="tiny muted" style="margin-top:6px">${otomatis ? 'Setelah ini kode verifikasi dikirim otomatis ke nomor tersebut.' : 'Setelah ini Pak Puguh akan mengirim kode verifikasi ke nomor tersebut.'}</div>
          </div>
          <p class="small field-err" id="waIsiErr" role="alert"></p>
          <button class="btn btn-primary btn-block btn-lg" id="waSimpan" type="submit">Simpan nomor${ICON.arrow}</button>
        </form>
      </section>`;
    if (ganti) $('#back').onclick = () => showBeranda();
    const inp = $('#waNo');
    inp.oninput = () => { $('#waIsiErr').textContent = ''; };
    setTimeout(() => inp.focus(), 50);
    $('#waIsi').onsubmit = async (e) => {
      e.preventDefault();
      const angka = inp.value.replace(/\D/g, '');
      if (angka.length < 10) { $('#waIsiErr').textContent = 'Nomor terlalu pendek. Tulis seperti 081234567890.'; inp.focus(); return; }
      const btn = $('#waSimpan');
      setBusy(btn, true, 'Menyimpan...');
      try {
        pesanKirim(await api('simpanWA', { nomor: inp.value }, S.sesi.token));
        showBeranda();
      } catch (er) {
        if (sesiHabis(er)) return;
        $('#waIsiErr').textContent = er.message;
        setBusy(btn, false);
      }
    };
  }

  // ------------------------------------------------------------
  // MENGERJAKAN SOAL
  // ------------------------------------------------------------
  function kunciJawaban(asesId) { return `remidi_jw_${S.sesi.siswa.kelas}_${S.sesi.siswa.absen}_${asesId}`; }

  async function showKerjakan(a) {
    push('kerjakan');
    window.scrollTo(0, 0);
    view.innerHTML = loading('Menyiapkan soal...');
    let d;
    try { d = await api('ambilSoal', { asesmen: a.id }, S.sesi.token); }
    catch (e) {
      if (sesiHabis(e)) return;
      view.innerHTML = `<div class="notice warn">${esc(e.message)}</div><button class="btn btn-ghost mt" id="back">Kembali</button>`;
      $('#back').onclick = showBeranda;
      return;
    }
    const kj = kunciJawaban(a.id);
    const jw = store.get(kj, {}) || {};
    const total = d.soal.length;

    view.innerHTML = `
      <button class="back-link" id="back">${ICON.back}Beranda</button>
      <header class="page-head">
        <p class="eyebrow">Percobaan ke-${d.percobaanKe} · ${total} soal${d.asesmen.tutup ? ' · batas ' + tglJam(d.asesmen.tutup) : ''}</p>
        <h1>Remidi ${esc(d.asesmen.nama)}</h1>
      </header>
      <div class="callout">
        <p><b>Kerjakan dulu di buku tulis.</b> Tulis cara lengkapnya dengan rapi, lalu pilih jawabanmu di sini.
        Setelah semua soal dijawab, kamu akan diminta memfoto pekerjaan di buku.</p>
      </div>
      <div class="stickybar">
        <div class="row between small"><span><b id="cnt" class="num">0</b> dari ${total} terjawab</span>${d.asesmen.tutup && !isNaN(batasMs(d.asesmen.tutup))
          ? `<span class="cd-mini" data-batas="${batasMs(d.asesmen.tutup)}" role="timer" aria-live="off"><span class="cd-pre">Sisa </span><b class="num" data-sisa></b></span>`
          : '<span class="muted">Tersimpan otomatis</span>'}</div>
        <div class="progress" role="progressbar" aria-label="Soal terjawab" aria-valuemin="0" aria-valuemax="${total}"><div id="bar"></div></div>
      </div>
      <ol id="qs" class="q-list"></ol>
      <button class="btn btn-primary btn-block btn-lg" id="lanjut">Lanjut ke unggah foto${ICON.arrow}</button>`;

    $('#back').onclick = () => history.back();

    const qs = $('#qs');
    qs.innerHTML = d.soal.map((s, i) => `
      <li class="q" id="q${s.no}">
        <p class="q-no">Soal ${i + 1}</p>
        <div class="q-text">${esc(s.soal)}</div>
        ${s.gambarData ? `<button type="button" class="q-img-btn" data-zoom aria-label="Perbesar gambar soal ${i + 1}"><img class="q-img" src="${s.gambarData}" alt="Gambar soal ${i + 1}" loading="lazy" decoding="async"></button>` : ''}
        <div class="opts" role="group" aria-label="Pilihan jawaban soal ${i + 1}">
          ${['A', 'B', 'C', 'D'].map(k => `
            <button type="button" class="opt" data-no="${s.no}" data-k="${k}" aria-pressed="${jw[s.no] === k}">
              <span class="key">${k}</span><span class="val">${esc(s.opsi[k])}</span>
            </button>`).join('')}
        </div>
      </li>`).join('');
    math(qs);
    hitungMundur((d.waktuServer || Date.now()) - Date.now(), () => toast('Waktu remidi sudah habis. Jawaban tidak bisa dikirim lagi.', true));

    const upd = () => {
      const n = d.soal.filter(s => jw[s.no]).length;
      $('#cnt').textContent = n;
      $('#bar').style.width = (n / total * 100) + '%';
    };
    upd();

    $$('.opt', qs).forEach(b => b.onclick = () => {
      const no = b.dataset.no;
      jw[no] = b.dataset.k;
      store.set(kj, jw);
      $$(`.opt[data-no="${no}"]`, qs).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      upd();
    });
    $$('[data-zoom]', qs).forEach(b => b.onclick = () => viewer($('img', b).src, 'Gambar soal'));

    $('#lanjut').onclick = async () => {
      const kosong = d.soal.map((s, i) => jw[s.no] ? null : i + 1).filter(Boolean);
      if (kosong.length) {
        const ok = await confirmBox({
          title: 'Masih ada soal kosong',
          body: `Soal nomor <b>${kosong.join(', ')}</b> belum dijawab. Soal kosong dihitung salah. Tetap lanjut?`,
          ok: 'Tetap lanjut', cancel: 'Jawab dulu'
        });
        if (!ok) { const el = $('#q' + d.soal[kosong[0] - 1].no); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      }
      showUnggah({ mode: 'baru', ases: a, jawaban: jw, kunciSimpan: kj });
    };
  }

  // ------------------------------------------------------------
  // UNGGAH FOTO
  // mode: 'baru' (setelah mengerjakan), 'ulang' (foto ditolak), 'lanjut' (pengiriman terputus)
  // ------------------------------------------------------------
  function showUnggah(ctx) {
    push('unggah');
    window.scrollTo(0, 0);
    const files = []; // { file, url, status: 'siap'|'naik'|'ok'|'gagal' }
    let idKumpul = ctx.id || null;
    let urutMulai = ctx.fotoAda || 0;
    let mengirim = false;

    const judul = ctx.mode === 'ulang' ? 'Unggah ulang foto' : ctx.mode === 'lanjut' ? 'Lanjutkan kirim foto' : 'Unggah foto pekerjaan';
    view.innerHTML = `
      <button class="back-link" id="back">${ICON.back}Kembali</button>
      <header class="page-head">
        <p class="eyebrow">${esc(ctx.ases.nama)}</p>
        <h1>${judul}</h1>
      </header>
      ${ctx.mode === 'ulang' && ctx.ases.catatan ? `<div class="callout is-err"><p><b>Catatan guru:</b> ${esc(ctx.ases.catatan)}</p></div>` : ''}
      ${ctx.mode === 'lanjut' && urutMulai ? `<div class="callout is-info"><p>${urutMulai} foto sudah terkirim sebelumnya. Tambahkan foto yang belum, lalu tekan Kirim.</p></div>` : ''}
      ${ctx.mode !== 'baru' ? `
      <details class="card lihat-soal" id="lihatSoal">
        <summary><span>Lihat soal lagi</span><span class="tiny muted">untuk menulis ulang cara pengerjaan di buku</span></summary>
        <div id="lihatIsi">${loading('Memuat soal...')}</div>
      </details>` : ''}
      <div class="callout is-info">
        <p><b>Sebelum memfoto</b></p>
        <ul>
          <li>Foto di tempat yang terang, tanpa bayangan menutupi tulisan.</li>
          <li>Satu halaman buku per foto, tegak lurus, tidak miring atau terpotong.</li>
          <li>Ketuk gambar kecil untuk memeriksa. Jika buram, hapus (×) lalu foto ulang.</li>
        </ul>
      </div>
      <label class="drop" for="fileIn">
        ${ICON.camera}
        <span class="drop-title">Pilih atau ambil foto</span>
        <span class="drop-sub">Bisa pilih beberapa foto sekaligus</span>
      </label>
      <input id="fileIn" type="file" accept="image/*" multiple class="sr-only">
      <ul class="files" id="files"></ul>
      <label class="check"><input type="checkbox" id="yakin"><span>Saya sudah memeriksa setiap foto. Tulisan saya <b>jelas dan bisa dibaca</b>.</span></label>
      <p id="sendErr" class="field-error" role="alert" hidden></p>
      <button class="btn btn-accent btn-block btn-lg" id="kirim" disabled>Kirim</button>
      <p class="hint center">Foto otomatis diperkecil sebelum dikirim. Pastikan koneksi internet stabil.</p>`;

    $('#back').onclick = async () => {
      if (mengirim) return;
      if (files.length) {
        const ok = await confirmBox({ title: 'Tinggalkan halaman?', body: 'Foto yang sudah dipilih tetapi belum dikirim akan hilang.', ok: 'Tinggalkan' });
        if (!ok) return;
      }
      files.forEach(f => URL.revokeObjectURL(f.url));
      // Belum ada data terkirim → kembali ke soal (jawaban tetap tersimpan); selain itu ke beranda.
      if (ctx.mode === 'baru' && !idKumpul) showKerjakan(ctx.ases); else showBeranda();
    };

    const render = () => {
      const box = $('#files');
      box.innerHTML = files.map((f, i) => `
        <li class="file ${f.status === 'ok' ? 'done' : f.status === 'naik' ? 'uploading' : f.status === 'gagal' ? 'failed' : ''}">
          <button type="button" class="thumb" data-i="${i}" aria-label="Periksa foto ${i + 1}"><img src="${f.url}" alt="" loading="lazy" decoding="async"></button>
          <div class="info">
            <p class="fname">Foto ${i + 1}<span class="fsize"> · ${ukuran(f.file.size)}</span></p>
            <p class="fstate">${
              f.status === 'ok' ? 'Terkirim'
              : f.status === 'naik' ? 'Mengirim...'
              : f.status === 'gagal' ? 'Gagal, akan dicoba lagi'
              : 'Ketuk gambar untuk memeriksa'}</p>
          </div>
          ${f.status === 'ok' || f.status === 'naik' ? '' : `<button class="x" type="button" aria-label="Batalkan foto ${i + 1}" data-x="${i}">${svg('<path d="M18 6L6 18"/><path d="M6 6l12 12"/>')}</button>`}
        </li>`).join('');
      $$('[data-i]', box).forEach(b => b.onclick = () => viewer(files[+b.dataset.i].url, `Foto ${+b.dataset.i + 1}`));
      $$('[data-x]', box).forEach(b => b.onclick = () => {
        const i = +b.dataset.x;
        URL.revokeObjectURL(files[i].url);
        files.splice(i, 1);
        render();
      });
      const adaBaru = files.some(f => f.status !== 'ok');
      $('#kirim').disabled = mengirim || !$('#yakin').checked || (!adaBaru && !urutMulai && !files.length);
    };

    const lihat = $('#lihatSoal');
    if (lihat) lihat.addEventListener('toggle', async () => {
      if (!lihat.open || lihat.dataset.ok) return;
      const isi = $('#lihatIsi');
      try {
        const d = await api('ambilSoal', { asesmen: ctx.ases.id, lihat: 1 }, S.sesi.token);
        const jw = String(d.jawaban || '').split('');
        isi.innerHTML = `
          <p class="small muted">Jawaban pilihan ganda kamu sudah tersimpan dan tidak perlu diubah. Tulis ulang cara pengerjaannya di buku, lalu foto halaman itu.</p>
          <ol class="q-list">${d.soal.map((s, i) => `
            <li class="q">
              <p class="q-no">Soal ${i + 1}</p>
              <div class="q-text">${esc(s.soal)}</div>
              ${s.gambarData ? `<button type="button" class="q-img-btn" data-zoom aria-label="Perbesar gambar soal ${i + 1}"><img class="q-img" src="${s.gambarData}" alt="Gambar soal ${i + 1}" loading="lazy" decoding="async"></button>` : ''}
              <div class="opts">${['A', 'B', 'C', 'D'].map(k => `
                <div class="opt is-static" aria-pressed="${jw[i] === k}"><span class="key">${k}</span><span class="val">${esc(s.opsi[k])}</span>${jw[i] === k ? '<span class="tiny opt-mine">Jawabanmu</span>' : ''}</div>`).join('')}
              </div>
            </li>`).join('')}</ol>`;
        math(isi);
        $$('[data-zoom]', isi).forEach(b => b.onclick = () => viewer($('img', b).src, 'Gambar soal'));
        lihat.dataset.ok = '1';
      } catch (e) {
        if (sesiHabis(e)) return;
        isi.innerHTML = `<div class="notice warn">${esc(e.message)}</div>`;
      }
    });
    $('#fileIn').onchange = async (e) => {
      const pilihan = Array.from(e.target.files || []);
      e.target.value = '';
      for (const file of pilihan) {
        if (!/^image\//.test(file.type) && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)) { toast('File ' + file.name + ' bukan gambar.', true); continue; }
        let salinan;
        try {
          // Salin isi foto ke memori saat itu juga. Di sebagian HP Android, file dari galeri/kamera
          // tidak bisa dibaca lagi beberapa saat kemudian ("Gagal membaca file").
          const buf = await file.arrayBuffer();
          salinan = new File([buf], file.name || 'foto.jpg', { type: file.type || 'image/jpeg' });
        } catch (er) {
          toast('Foto tidak bisa dibuka. Foto langsung dengan kamera, atau pilih dari Galeri (bukan dari Google Foto/Drive).', true);
          continue;
        }
        const f = { file: salinan, url: URL.createObjectURL(salinan), status: 'siap' };
        f.siap = kompresFoto(salinan).catch(() => null); // perkecil sejak dipilih
        files.push(f);
      }
      render();
    };
    $('#yakin').onchange = render;
    render();

    $('#kirim').onclick = async () => {
      if (!files.length && !urutMulai) { toast('Pilih minimal 1 foto.', true); return; }
      const btn = $('#kirim');
      mengirim = true;
      $('#sendErr').hidden = true;
      setBusy(btn, true, 'Mengirim...');
      try {
        // 1) buat / siapkan data pengumpulan
        if (!idKumpul && ctx.mode === 'baru') {
          const r = await api('kirimJawaban', { asesmen: ctx.ases.id, jawaban: ctx.jawaban }, S.sesi.token, 1);
          idKumpul = r.id;
          ctx.mode = 'lanjut';
          if (ctx.kunciSimpan) store.del(ctx.kunciSimpan);
        } else if (ctx.mode === 'ulang') {
          await api('mulaiUnggahUlang', { id: idKumpul }, S.sesi.token);
          ctx.mode = 'lanjut';
          urutMulai = 0;
        }
        // 2) unggah foto satu per satu
        let urut = urutMulai;
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          if (f.status === 'ok') continue;
          f.status = 'naik'; render();
          btn.innerHTML = `<span class="spinner"></span><span>Mengirim foto ${i + 1} dari ${files.length}...</span>`;
          try {
            btn.innerHTML = `<span class="spinner"></span><span>Menyiapkan foto ${i + 1} dari ${files.length}...</span>`;
            const k = (await f.siap) || await kompresFoto(f.file);
            btn.innerHTML = `<span class="spinner"></span><span>Mengirim foto ${i + 1} dari ${files.length}...</span>`;
            const nama = k.kompres ? f.file.name.replace(/\.[^.]+$/, '') + '.jpg' : f.file.name;
            urut++;
            await api('unggahFoto', { id: idKumpul, nama, mime: k.mime, base64: k.base64, urutan: urut }, S.sesi.token, 1);
            f.status = 'ok';
            urutMulai = urut;
          } catch (e) {
            f.status = 'gagal'; urut--;
            throw e;
          } finally { render(); }
        }
        // 3) selesaikan
        const hasil = await api('selesai', { id: idKumpul }, S.sesi.token);
        files.forEach(f => URL.revokeObjectURL(f.url));
        mengirim = false;
        showHasil(ctx.ases, hasil);
      } catch (e) {
        mengirim = false;
        setBusy(btn, false);
        btn.textContent = 'Coba kirim lagi';
        if (sesiHabis(e)) return;
        $('#sendErr').innerHTML = esc(e.message) + ' Foto yang sudah terkirim tidak perlu dikirim ulang. Tekan <b>Coba kirim lagi</b>.';
        $('#sendErr').hidden = false;
        render();
      }
    };
  }

  // ------------------------------------------------------------
  // HASIL
  // ------------------------------------------------------------
  function showHasil(a, h) {
    window.scrollTo(0, 0);
    view.innerHTML = h.lulus ? `
      <section class="result wait" aria-live="polite">
        <div class="result-icon">${ICON.clock}</div>
        <p class="eyebrow">${esc(a.nama)}</p>
        <h1>Pekerjaanmu sudah terkirim</h1>
        <p class="lead">Menunggu dikoreksi Pak Puguh. Statusnya bisa dilihat di beranda.</p>
        <button class="btn btn-primary btn-lg" id="home">Kembali ke beranda</button>
      </section>` : `
      <section class="result no" aria-live="polite">
        <div class="result-icon">${ICON.retry}</div>
        <p class="eyebrow">${esc(a.nama)} · percobaan ke-${h.percobaan}</p>
        <h1>Belum tuntas</h1>
        <p class="lead">Nilaimu belum mencapai KKTP. Pelajari lagi materinya, periksa hitunganmu di buku, lalu coba lagi.</p>
        <button class="btn btn-accent btn-lg" id="home">Kembali ke beranda</button>
      </section>`;
    $('#home').onclick = showBeranda;
    $('#home').focus();
  }

  // ------------------------------------------------------------
  // MULAI
  // ------------------------------------------------------------
  (async function init() {
    try { S.info = await api('info'); $('#appName').textContent = S.info.nama; document.title = S.info.nama; } catch (e) { }
    guruBar();
    if (S.sesi && S.sesi.token) showBeranda(); else showLogin();
  })();
})();
