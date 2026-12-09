/* Halaman siswa — Portal Remidi */
(function () {
  'use strict';
  const { $, $$, esc, store, api, toast, math, loading, setBusy, viewer, confirmBox, fileToBase64, ukuran, tglIndo } = window.U;
  const view = $('#view');
  const KEY_SESI = 'remidi_sesi';

  const S = {
    sesi: store.get(KEY_SESI),   // { token, siswa }
    info: null,
    beranda: null
  };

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

    view.innerHTML = `
      <div class="hero">
        <h1>Masuk ke Portal Remidi</h1>
        <p class="muted" style="margin:0">Pilih kelas dan namamu, lalu masukkan password SSO.</p>
      </div>
      <div class="card">
        <div class="field">
          <label class="lbl">1. Kelas</label>
          <div class="chips" id="kelasChips">
            ${S.info.kelas.map(k => `<button type="button" class="chip" data-k="${esc(k)}" aria-pressed="false">${esc(k)}</button>`).join('')}
          </div>
        </div>
        <div class="field" id="stepNama" hidden>
          <label class="lbl">2. Nama</label>
          <div id="namaBox"></div>
        </div>
        <form id="stepPw" hidden>
          <div class="field">
            <label class="lbl" for="pw">3. Password</label>
            <input id="pw" class="input" type="password" inputmode="numeric" autocomplete="current-password" placeholder="Password SSO" required>
          </div>
          <button class="btn btn-primary btn-block" id="btnMasuk" type="submit">Masuk</button>
          <div id="loginErr" class="notice err mt" hidden></div>
        </form>
      </div>
      <p class="small muted mt" style="text-align:center">
        Lupa password? <a id="lupaPw" href="#" target="_blank" rel="noopener">Hubungi guru lewat WhatsApp</a>
      </p>`;

    const updLupa = () => {
      const s = st.siswa;
      const msg = s
        ? `Halo Pak, saya ${s.nama}, kelas ${st.kelas} no. absen ${s.absen}. Saya lupa password Portal Remidi. Mohon bantuannya, terima kasih.`
        : `Halo Pak, saya lupa password Portal Remidi. Nama: ... Kelas: ... No. absen: ...`;
      $('#lupaPw').href = waLink(msg);
    };
    updLupa();

    $$('#kelasChips .chip').forEach(b => b.onclick = async () => {
      $$('#kelasChips .chip').forEach(x => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', 'true');
      st.kelas = b.dataset.k; st.siswa = null;
      $('#stepNama').hidden = false; $('#stepPw').hidden = true;
      $('#namaBox').innerHTML = loading('Memuat daftar nama...');
      try {
        st.daftar = await api('daftarSiswa', { kelas: st.kelas });
        if (st.kelas !== b.dataset.k) return;
        renderNama();
      } catch (e) { $('#namaBox').innerHTML = `<div class="notice err">${esc(e.message)}</div>`; }
      updLupa();
    });

    function renderNama() {
      if (st.siswa) {
        $('#namaBox').innerHTML = `<div class="selected-name"><div><b>${esc(st.siswa.nama)}</b><div class="small muted">No. absen ${st.siswa.absen}</div></div>
          <button type="button" class="link-btn small" id="gantiNama">Ganti</button></div>`;
        $('#gantiNama').onclick = () => { st.siswa = null; $('#stepPw').hidden = true; renderNama(); updLupa(); };
        return;
      }
      $('#namaBox').innerHTML = `<div class="namelist">${st.daftar.map(s =>
        `<button type="button" class="nameitem" data-a="${s.absen}"><span class="no">${s.absen}</span><span>${esc(s.nama)}</span></button>`).join('')}</div>`;
      $$('#namaBox .nameitem').forEach(b => b.onclick = () => {
        st.siswa = st.daftar.find(s => String(s.absen) === b.dataset.a);
        renderNama(); updLupa();
        $('#stepPw').hidden = false; $('#loginErr').hidden = true;
        $('#pw').value = ''; $('#pw').focus();
      });
    }

    $('#stepPw').onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = $('#btnMasuk');
      setBusy(btn, true, 'Memeriksa...');
      $('#loginErr').hidden = true;
      try {
        const r = await api('login', { kelas: st.kelas, absen: st.siswa.absen, password: $('#pw').value });
        S.sesi = r;
        store.set(KEY_SESI, r);
        showBeranda();
      } catch (e) {
        $('#loginErr').textContent = e.message;
        $('#loginErr').hidden = false;
      } finally { setBusy(btn, false); }
    };
  }

  // ------------------------------------------------------------
  // BERANDA
  // ------------------------------------------------------------
  const STATUS = {
    TUNTAS: { cls: 'is-ok', badge: 'b-ok', label: 'Tuntas' },
    TUNTAS_REMIDI: { cls: 'is-ok', badge: 'b-ok', label: 'Tuntas (remidi)' },
    REMIDI: { cls: 'is-remidi', badge: 'b-remidi', label: 'Remidi' },
    MENUNGGU: { cls: 'is-tunggu', badge: 'b-tunggu', label: 'Menunggu verifikasi' },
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
    const sapa = (S.sesi.siswa && S.sesi.siswa.panggilan) || d.siswa.nama.split(' ')[0];
    const remidi = d.asesmen.filter(a => ['REMIDI', 'DITOLAK', 'DRAF'].includes(a.status));
    const ringkas = !d.asesmen.length
      ? `<div class="notice">Belum ada nilai asesmen yang diumumkan.</div>`
      : remidi.length
        ? `<div class="notice warn">Kamu punya <b>${remidi.length}</b> asesmen yang perlu dikerjakan. Batas tuntas (KKTP): <b>${d.kktp}</b>.</div>`
        : `<div class="notice ok">Tidak ada remidi yang perlu kamu kerjakan sekarang.</div>`;

    view.innerHTML = `
      <div class="hero">
        <div class="small muted">${esc(d.siswa.kelas)} · No. ${d.siswa.absen} · ${esc(d.semester)}</div>
        <h1>Halo, ${esc(sapa)}</h1>
        <div class="small muted">${esc(d.siswa.nama)}</div>
      </div>
      ${ringkas}
      <div class="mt" id="listAses"></div>
      <details class="card soft mt-l">
        <summary style="cursor:pointer;font-weight:700">Cara mengerjakan remidi</summary>
        <ol class="small muted" style="margin:10px 0 0;padding-left:20px">
          <li>Tekan <b>Kerjakan</b> pada asesmen yang remidi.</li>
          <li>Kerjakan setiap soal di <b>buku tulis</b> dengan cara lengkap dan rapi. Tulis nama, kelas, dan nama asesmen di bagian atas.</li>
          <li>Pilih jawaban yang sesuai hasil hitunganmu di aplikasi.</li>
          <li>Foto pekerjaan di buku (boleh lebih dari satu foto), pastikan jelas dan terbaca, lalu kirim.</li>
          <li>Jika nilaimu sudah di atas KKTP, guru akan memeriksa fotomu. Jika belum, kamu boleh mencoba lagi.</li>
        </ol>
      </details>`;

    const list = $('#listAses');
    list.innerHTML = d.asesmen.map(a => {
      const s = STATUS[a.status] || STATUS.DITUTUP;
      let meta = `Nilai awal ${fmt(a.nilaiAsli)}`;
      if (a.percobaan) meta += ` · ${a.percobaan}x percobaan`;
      if (a.tutup && ['REMIDI', 'DITUTUP'].includes(a.status)) meta += ` · tutup ${tglIndo(a.tutup)}`;
      let act = '';
      if (a.status === 'REMIDI') act = `<button class="btn btn-accent" data-go="kerjakan" data-id="${a.id}">${a.percobaan ? 'Coba lagi' : 'Kerjakan'}</button>`;
      if (a.status === 'DITOLAK') act = `<button class="btn btn-primary" data-go="ulang" data-id="${a.id}">Unggah ulang foto</button>`;
      if (a.status === 'DRAF') act = `<button class="btn btn-primary" data-go="lanjut" data-id="${a.id}">Lanjutkan kirim foto</button>`;
      let extra = '';
      if (a.status === 'DITOLAK' && a.catatan) extra = `<div class="notice err small mt" style="padding:8px 10px">Catatan guru: ${esc(a.catatan)}</div>`;
      if (a.status === 'MENUNGGU') extra = `<div class="small muted" style="margin-top:4px">Nilaimu sudah di atas KKTP. Guru sedang memeriksa foto pekerjaanmu.</div>`;
      if (a.status === 'DITUTUP') extra = `<div class="small muted" style="margin-top:4px">Waktu remidi sudah ditutup. Hubungi guru jika perlu dibuka kembali.</div>`;
      return `<div class="ases ${s.cls}">
          <div class="icon">${esc(a.nama.slice(0, 2).toUpperCase())}</div>
          <div class="grow">
            <div class="row between"><span class="title">${esc(a.nama)}</span><span class="badge ${s.badge}">${s.label}</span></div>
            <div class="meta">${meta}</div>${extra}
          </div>
          ${act ? `<div class="act">${act}</div>` : ''}
        </div>`;
    }).join('');

    $$('[data-go]', list).forEach(b => b.onclick = () => {
      const a = d.asesmen.find(x => x.id === b.dataset.id);
      if (b.dataset.go === 'kerjakan') showKerjakan(a);
      else showUnggah({ mode: b.dataset.go, ases: a, id: a.idTerakhir, fotoAda: a.fotoTerunggah || 0 });
    });
  }

  function fmt(n) { return n === null || n === undefined ? '-' : String(Math.round(n * 100) / 100).replace('.', ','); }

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
      <button class="link-btn small" id="back">← Kembali ke beranda</button>
      <h1 class="mt">Remidi ${esc(d.asesmen.nama)}</h1>
      <div class="small muted">Percobaan ke-${d.percobaanKe} · ${total} soal${d.asesmen.tutup ? ' · tutup ' + tglIndo(d.asesmen.tutup) : ''}</div>
      <div class="notice warn mt">
        <b>Kerjakan dulu di buku tulis.</b> Tulis cara lengkapnya dengan rapi, lalu pilih jawabanmu di sini.
        Setelah semua soal dijawab, kamu akan diminta memfoto pekerjaan di buku.
      </div>
      <div class="stickybar mt">
        <div class="row between small"><span><b id="cnt">0</b> dari ${total} terjawab</span><span class="muted">Jawaban tersimpan otomatis</span></div>
        <div class="progress" style="margin-top:6px"><div id="bar"></div></div>
      </div>
      <div id="qs" class="mt"></div>
      <button class="btn btn-primary btn-block mt-l" id="lanjut">Lanjut ke unggah foto</button>`;

    $('#back').onclick = () => history.back();

    const qs = $('#qs');
    qs.innerHTML = d.soal.map((s, i) => `
      <div class="q" id="q${s.no}">
        <div class="q-no">Soal ${i + 1}</div>
        <div class="q-text">${esc(s.soal)}</div>
        ${s.gambarData ? `<img class="q-img" src="${s.gambarData}" alt="Gambar soal ${i + 1}" data-zoom>` : ''}
        <div class="opts">
          ${['A', 'B', 'C', 'D'].map(k => `
            <button type="button" class="opt" data-no="${s.no}" data-k="${k}" aria-pressed="${jw[s.no] === k}">
              <span class="key">${k}</span><span class="val">${esc(s.opsi[k])}</span>
            </button>`).join('')}
        </div>
      </div>`).join('');
    math(qs);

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
    $$('[data-zoom]', qs).forEach(img => img.onclick = () => viewer(img.src, 'Gambar soal'));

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
      <button class="link-btn small" id="back">← Kembali</button>
      <h1 class="mt">${judul}</h1>
      <div class="small muted">${esc(ctx.ases.nama)}</div>
      ${ctx.mode === 'ulang' && ctx.ases.catatan ? `<div class="notice err mt">Catatan guru: ${esc(ctx.ases.catatan)}</div>` : ''}
      ${ctx.mode === 'lanjut' && urutMulai ? `<div class="notice mt">${urutMulai} foto sudah terkirim sebelumnya. Tambahkan foto yang belum, lalu tekan Kirim.</div>` : ''}
      <div class="notice mt">
        <b>Sebelum memfoto:</b>
        <ul>
          <li>Foto di tempat yang terang, tidak ada bayangan menutupi tulisan.</li>
          <li>Satu halaman buku per foto, tegak lurus, tidak miring atau terpotong.</li>
          <li>Ketuk gambar kecil untuk memeriksa. Jika buram, hapus (×) lalu foto ulang.</li>
        </ul>
      </div>
      <label class="drop mt" for="fileIn">
        <strong>+ Pilih atau ambil foto</strong>
        <span class="small muted">Bisa pilih beberapa foto sekaligus</span>
      </label>
      <input id="fileIn" type="file" accept="image/*" multiple hidden>
      <div class="files" id="files"></div>
      <label class="check mt"><input type="checkbox" id="yakin"><span class="small">Saya sudah memeriksa setiap foto. Tulisan saya <b>jelas dan bisa dibaca</b>.</span></label>
      <div id="sendErr" class="notice err mt" hidden></div>
      <button class="btn btn-accent btn-block mt" id="kirim" disabled>Kirim</button>
      <p class="tiny" style="text-align:center;margin-top:8px">Foto dikirim dalam ukuran asli. Pastikan koneksi internet stabil.</p>`;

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
        <div class="file ${f.status === 'ok' ? 'done' : f.status === 'naik' ? 'uploading' : ''}">
          <img src="${f.url}" alt="Foto ${i + 1}" data-i="${i}">
          <div class="info">
            <div class="fname">${esc(f.file.name)}</div>
            <div class="small muted">${ukuran(f.file.size)} · ${
              f.status === 'ok' ? '<span style="color:var(--hijau);font-weight:600">Terkirim</span>'
              : f.status === 'naik' ? '<span style="color:var(--biru);font-weight:600">Mengirim...</span>'
              : f.status === 'gagal' ? '<span style="color:var(--merah);font-weight:600">Gagal, akan dicoba lagi</span>'
              : 'Ketuk gambar untuk memeriksa'}</div>
          </div>
          ${f.status === 'ok' || f.status === 'naik' ? '' : `<button class="x" type="button" title="Batalkan foto ini" aria-label="Batalkan foto ini" data-x="${i}">×</button>`}
        </div>`).join('');
      $$('img[data-i]', box).forEach(img => img.onclick = () => viewer(img.src, files[+img.dataset.i].file.name));
      $$('[data-x]', box).forEach(b => b.onclick = () => {
        const i = +b.dataset.x;
        URL.revokeObjectURL(files[i].url);
        files.splice(i, 1);
        render();
      });
      const adaBaru = files.some(f => f.status !== 'ok');
      $('#kirim').disabled = mengirim || !$('#yakin').checked || (!adaBaru && !urutMulai && !files.length);
    };

    $('#fileIn').onchange = (e) => {
      Array.from(e.target.files || []).forEach(file => {
        if (!/^image\//.test(file.type) && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)) { toast('File ' + file.name + ' bukan gambar.', true); return; }
        files.push({ file, url: URL.createObjectURL(file), status: 'siap' });
      });
      e.target.value = '';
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
            const b64 = await fileToBase64(f.file);
            urut++;
            await api('unggahFoto', { id: idKumpul, nama: f.file.name, mime: f.file.type || 'image/jpeg', base64: b64, urutan: urut }, S.sesi.token, 1);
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
        $('#sendErr').innerHTML = esc(e.message) + '<br><span class="small">Foto yang sudah terkirim tidak perlu dikirim ulang. Tekan <b>Coba kirim lagi</b>.</span>';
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
      <div class="card result ok">
        <div class="big-icon">✓</div>
        <h1>Selamat, kamu lulus!</h1>
        <p class="muted">Nilai remidi <b>${esc(a.nama)}</b> kamu sudah di atas KKTP.<br>
        Guru akan memeriksa foto pekerjaanmu. Statusnya bisa dilihat di beranda.</p>
        <button class="btn btn-primary mt" id="home">Kembali ke beranda</button>
      </div>` : `
      <div class="card result no">
        <div class="big-icon">!</div>
        <h1>Belum tuntas</h1>
        <p class="muted">Nilai remidi <b>${esc(a.nama)}</b> kamu belum mencapai KKTP (percobaan ke-${h.percobaan}).<br>
        Pelajari lagi materinya, periksa hitunganmu di buku, lalu coba lagi.</p>
        <button class="btn btn-accent mt" id="home">Kembali ke beranda</button>
      </div>`;
    $('#home').onclick = showBeranda;
  }

  // ------------------------------------------------------------
  // MULAI
  // ------------------------------------------------------------
  (async function init() {
    try { S.info = await api('info'); $('#appName').textContent = S.info.nama; document.title = S.info.nama; } catch (e) { }
    if (S.sesi && S.sesi.token) showBeranda(); else showLogin();
  })();
})();
