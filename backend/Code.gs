/**
 * PORTAL REMIDI MATEMATIKA — Backend REST API (Google Apps Script)
 * ------------------------------------------------------------------
 * Script ini ditempel di spreadsheet "Database Remidi"
 * (Ekstensi → Apps Script), lalu di-deploy sebagai Aplikasi Web:
 *   - Jalankan sebagai : Saya (pemilik)
 *   - Akses            : Siapa saja
 *
 * Tidak ada sandi / rahasia yang ditulis di file ini.
 * - Sandi admin disimpan sebagai hash di sheet Pengaturan.
 * - Kunci penanda token dibuat otomatis di Script Properties.
 */

// ================================================================
// KONSTANTA
// ================================================================
var SH = {
  set: 'Pengaturan',
  ases: 'Asesmen',
  soal: 'Soal',
  kumpul: 'Pengumpulan',
  buka: 'Buka Khusus',
  rekap: 'Rekap'
};
var KOL = { // kolom sheet Pengumpulan (1-based)
  id: 1, waktu: 2, semester: 3, asesmen: 4, kelas: 5, absen: 6, nama: 7,
  percobaan: 8, jawaban: 9, benar: 10, jumlah: 11, nilai: 12, status: 13,
  foto: 14, folder: 15, catatan: 16, verif: 17
};
var JUMLAH_KOL_KUMPUL = 17;
var TZ = 'Asia/Jakarta';
var UMUR_TOKEN_SISWA = 180 * 24 * 3600 * 1000; // 180 hari
var UMUR_TOKEN_ADMIN = 12 * 3600 * 1000;       // 12 jam

// ================================================================
// ENTRY POINT
// ================================================================
function doGet(e) {
  return out_({ success: true, message: 'Portal Remidi API aktif', waktu: new Date().toISOString() });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var fn = ROUTES[body.action];
    if (!fn) return out_({ success: false, message: 'Aksi tidak dikenal: ' + body.action });
    var data = fn(body.data || {}, body.token || '');
    return out_({ success: true, data: data });
  } catch (err) {
    return out_({ success: false, message: String(err && err.message ? err.message : err) });
  }
}

var ROUTES = {
  // ---- publik ----
  info: apiInfo,
  daftarSiswa: apiDaftarSiswa,
  login: apiLogin,
  // ---- siswa ----
  beranda: apiBeranda,
  ambilSoal: apiAmbilSoal,
  kirimJawaban: apiKirimJawaban,
  unggahFoto: apiUnggahFoto,
  mulaiUnggahUlang: apiMulaiUnggahUlang,
  selesai: apiSelesai,
  simpanWA: apiSimpanWA,
  verifWA: apiVerifWA,
  // ---- admin ----
  adminLogin: apiAdminLogin,
  adminData: apiAdminData,
  adminFoto: apiAdminFoto,
  adminVerifikasi: apiAdminVerifikasi,
  adminVerifikasiBatch: apiAdminVerifikasiBatch,
  adminSimpanTanggal: apiAdminSimpanTanggal,
  adminSoal: apiAdminSoal,
  adminSimpanSoal: apiAdminSimpanSoal,
  adminUnggahGambar: apiAdminUnggahGambar,
  adminImporNilai: apiAdminImporNilai,
  adminPassword: apiAdminPassword,
  adminBukaKhusus: apiAdminBukaKhusus,
  adminHapusBukaKhusus: apiAdminHapusBukaKhusus,
  adminSimpanPengaturan: apiAdminSimpanPengaturan,
  adminGantiSandi: apiAdminGantiSandi,
  adminMasukSiswa: apiAdminMasukSiswa,
  adminDaftarWA: apiAdminDaftarWA,
  adminTandaiWA: apiAdminTandaiWA,
  adminResetWA: apiAdminResetWA,
  adminImporWA: apiAdminImporWA,
  adminCekWABaru: apiAdminCekWABaru,
  adminStatusFonnte: apiAdminStatusFonnte,
  adminKirimWA: apiAdminKirimWA,
  adminSimpanFonnte: apiAdminSimpanFonnte,
  adminTesFonnte: apiAdminTesFonnte,
  adminSimpanTemplate: apiAdminSimpanTemplate,
  adminPeriksaWA: apiAdminPeriksaWA,
  adminSimpanKodeOtomatis: apiAdminSimpanKodeOtomatis
};

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ================================================================
// UTILITAS DASAR
// ================================================================
function ss_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var s = SpreadsheetApp.getActiveSpreadsheet();
  props.setProperty('SPREADSHEET_ID', s.getId());
  return s;
}
function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Sheet "' + name + '" tidak ditemukan.');
  return sh;
}
function rows_(name) {
  var sh = sheet_(name);
  var v = sh.getDataRange().getValues();
  return v.slice(1);
}
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function sekarang_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
/**
 * Batas waktu → 'yyyy-MM-dd HH:mm' (WIB).
 * Tanggal tanpa jam (data lama) dianggap berlaku sampai pukul 23:59 hari itu.
 */
function batas_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    var d = Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm');
    return /00:00$/.test(d) ? d.slice(0, 10) + ' 23:59' : d;
  }
  var t = String(v).trim().replace('T', ' ');
  var m = t.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2})[:.](\d{2}))?/);
  if (!m) return t;
  return m[1] + ' ' + (m[2] ? ('0' + m[2]).slice(-2) + ':' + m[3] : '23:59');
}
function tgl_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v).trim();
}
function num_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  var n = parseFloat(String(v).replace(',', '.'));
  return isNaN(n) ? null : n;
}
function bulat_(n) { return Math.round(n * 100) / 100; }
function norm_(s) { return String(s || '').trim().toUpperCase(); }
/** "VII A" → "7A" (format kelas di database SSO) */
function kelasSSO_(k) {
  var m = norm_(k).match(/^(VIII|VII|IX)\s*([A-Z])$/);
  if (!m) return norm_(k).replace(/\s+/g, '');
  var angka = { VII: '7', VIII: '8', IX: '9' }[m[1]];
  return angka + m[2];
}
function jenjang_(kelas) { return norm_(kelas).split(' ')[0]; }
function lock_(fn) {
  var l = LockService.getScriptLock();
  l.waitLock(25000);
  try { return fn(); } finally { l.releaseLock(); }
}

// ================================================================
// PENGATURAN
// ================================================================
function cfg_() {
  var c = CacheService.getScriptCache();
  var hit = c.get('cfg');
  if (hit) return JSON.parse(hit);
  var o = {};
  rows_(SH.set).forEach(function (r) { if (r[0]) o[String(r[0]).trim()] = String(r[1]).trim(); });
  o.KKTP_NUM = num_(o.KKTP) || 78;
  o.KELAS_LIST = String(o.KELAS || '').split(',').map(function (s) { return s.trim(); }).filter(String);
  c.put('cfg', JSON.stringify(o), 300);
  return o;
}
function setCfg_(key, val) {
  var sh = sheet_(SH.set);
  var v = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][0]).trim() === key) {
      sh.getRange(i + 1, 2).setNumberFormat('@').setValue(val);
      CacheService.getScriptCache().remove('cfg');
      return;
    }
  }
  sh.appendRow([key, val, '']);
  CacheService.getScriptCache().remove('cfg');
}

// ================================================================
// TOKEN (HMAC)
// ================================================================
function secret_() {
  var p = PropertiesService.getScriptProperties();
  var s = p.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('TOKEN_SECRET', s); }
  return s;
}
function b64u_(bytesOrStr) {
  return Utilities.base64EncodeWebSafe(bytesOrStr).replace(/=+$/, '');
}
function buatToken_(payload) {
  var body = b64u_(Utilities.newBlob(JSON.stringify(payload)).getBytes());
  var sig = b64u_(Utilities.computeHmacSha256Signature(body, secret_()));
  return body + '.' + sig;
}
function bacaToken_(tok) {
  if (!tok || tok.indexOf('.') < 0) throw new Error('SESI_HABIS');
  var parts = tok.split('.');
  var sig = b64u_(Utilities.computeHmacSha256Signature(parts[0], secret_()));
  if (sig !== parts[1]) throw new Error('SESI_HABIS');
  var pad = parts[0] + '==='.slice((parts[0].length + 3) % 4);
  var p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString());
  if (!p.exp || p.exp < Date.now()) throw new Error('SESI_HABIS');
  return p;
}
function siswa_(tok) {
  var p = bacaToken_(tok);
  if (p.r !== 's') throw new Error('SESI_HABIS');
  return p;
}
function admin_(tok) {
  var p = bacaToken_(tok);
  if (p.r !== 'a') throw new Error('SESI_HABIS');
  return p;
}
function sha256_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join('');
}
/** Batasi percobaan login gagal: maks `maks` kali per 15 menit per kunci. */
function cekBatas_(key, maks) {
  var c = CacheService.getScriptCache();
  var n = parseInt(c.get('gagal_' + key) || '0', 10);
  if (n >= maks) throw new Error('Terlalu banyak percobaan. Coba lagi 15 menit lagi.');
}
function catatGagal_(key) {
  var c = CacheService.getScriptCache();
  var n = parseInt(c.get('gagal_' + key) || '0', 10);
  c.put('gagal_' + key, String(n + 1), 900);
}

// ================================================================
// DATA SSO (dibaca; khusus kolom No_WA & WA_Terverifikasi juga ditulis, lihat bagian NOMOR WHATSAPP)
// ================================================================
function sso_() {
  var c = cfg_();
  var sh = SpreadsheetApp.openById(c.SSO_SPREADSHEET_ID).getSheetByName(c.SSO_SHEET || 'Siswa');
  var v = sh.getDataRange().getDisplayValues();
  var h = v[0].map(function (x) { return String(x).trim().toLowerCase(); });
  var iK = h.indexOf('kelas'), iA = h.indexOf('no_absen'), iN = h.indexOf('nama_siswa'),
      iP = h.indexOf('password'), iG = h.indexOf('nama panggilan'),
      iW = h.indexOf('no_wa'), iV = h.indexOf('wa_terverifikasi');
  return v.slice(1).map(function (r) {
    return {
      kelasSSO: norm_(r[iK]), absen: parseInt(r[iA], 10), nama: String(r[iN]).trim(),
      password: String(r[iP]).trim(), panggilan: iG >= 0 ? String(r[iG]).trim() : '',
      wa: iW >= 0 ? bacaWA_(r[iW]) : '', waVerif: iV >= 0 ? String(r[iV]).trim() : ''
    };
  }).filter(function (s) { return s.nama && !isNaN(s.absen); });
}

// ================================================================
// ASESMEN, NILAI, PENGUMPULAN
// ================================================================
function asesmen_() {
  return rows_(SH.ases).filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]).trim(), jenjang: norm_(r[1]), nama: String(r[2]).trim(),
             urutan: num_(r[3]) || 0, tutup: batas_(r[4]), ket: String(r[5] || '') };
  }).sort(function (a, b) { return a.urutan - b.urutan; });
}
function sheetNilai_(jenjang) { return 'Nilai ' + jenjang; }

/** Semua nilai asli: { 'VII A|5': { nama, nilai: {ASAS: 60, ...} } } */
function nilai_(jenjang) {
  var sh = ss_().getSheetByName(sheetNilai_(jenjang));
  var o = {};
  if (!sh) return o;
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x).trim(); });
  v.slice(1).forEach(function (r) {
    if (!r[0] || r[1] === '') return;
    var key = norm_(r[0]) + '|' + parseInt(r[1], 10);
    var n = {};
    for (var i = 3; i < h.length; i++) { if (h[i]) n[h[i]] = num_(r[i]); }
    o[key] = { kelas: norm_(r[0]), absen: parseInt(r[1], 10), nama: String(r[2]).trim(), nilai: n };
  });
  return o;
}

function kumpulSemua_() {
  var sh = sheet_(SH.kumpul);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var v = sh.getRange(2, 1, last - 1, JUMLAH_KOL_KUMPUL).getValues();
  return v.map(function (r, i) { return kumpulObj_(r, i + 2); }).filter(function (k) { return k.id; });
}
function kumpulObj_(r, rowNum) {
  return {
    row: rowNum, id: String(r[0]), waktu: r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'yyyy-MM-dd HH:mm') : String(r[1]),
    semester: String(r[2]), asesmen: String(r[3]), kelas: norm_(r[4]), absen: parseInt(r[5], 10),
    nama: String(r[6]), percobaan: parseInt(r[7], 10) || 1, jawaban: String(r[8] || ''),
    benar: num_(r[9]), jumlah: num_(r[10]), nilai: num_(r[11]), status: String(r[12] || ''),
    foto: String(r[13] || '').split('\n').filter(String), folder: String(r[14] || ''),
    catatan: String(r[15] || ''), verif: r[16] instanceof Date ? Utilities.formatDate(r[16], TZ, 'yyyy-MM-dd HH:mm') : String(r[16] || '')
  };
}
function cariKumpul_(id) {
  var sh = sheet_(SH.kumpul);
  var f = sh.getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext();
  if (!f) throw new Error('Data pengumpulan tidak ditemukan.');
  var r = sh.getRange(f.getRow(), 1, 1, JUMLAH_KOL_KUMPUL).getValues()[0];
  return kumpulObj_(r, f.getRow());
}

function bukaKhusus_() {
  return rows_(SH.buka).map(function (r, i) {
    return { row: i + 2, asesmen: String(r[0]).trim(), kelas: norm_(r[1]), absen: parseInt(r[2], 10),
             sampai: batas_(r[3]), catatan: String(r[4] || '') };
  }).filter(function (b) { return b.asesmen; });
}

function terbuka_(ases, kelas, absen, buka) {
  var t = sekarang_();
  // Tertutup tepat pada menit batas (sama dengan hitung mundur di layar siswa).
  if (!ases.tutup || t < ases.tutup) return true;
  return buka.some(function (b) {
    return b.asesmen === ases.id && b.kelas === kelas && b.absen === absen && (!b.sampai || t < b.sampai);
  });
}

/**
 * Hitung status satu siswa untuk satu asesmen.
 * Kode status: TUNTAS, TUNTAS_REMIDI, MENUNGGU, DITOLAK, DRAF, REMIDI, DITUTUP
 */
function statusSiswa_(ases, kelas, absen, nilaiAsli, subs, K, buka, hariIni) {
  var list = subs.filter(function (s) { return s.asesmen === ases.id && s.kelas === kelas && s.absen === absen; })
                 .sort(function (a, b) { return a.percobaan - b.percobaan; });
  var selesai = list.filter(function (s) { return s.status !== 'DRAF'; });
  var disetujui = list.filter(function (s) { return s.status === 'DISETUJUI'; })[0];
  var last = list[list.length - 1];
  var res = { kode: '', percobaan: selesai.length, terakhir: last || null, disetujui: disetujui || null };
  if (nilaiAsli !== null && nilaiAsli >= K) res.kode = 'TUNTAS';
  else if (disetujui) res.kode = 'TUNTAS_REMIDI';
  else if (last && last.status === 'MENUNGGU') res.kode = 'MENUNGGU';
  else if (last && last.status === 'DITOLAK') res.kode = 'DITOLAK';
  else if (last && last.status === 'DRAF') res.kode = 'DRAF';
  else res.kode = terbuka_(ases, kelas, absen, buka) ? 'REMIDI' : 'DITUTUP';
  return res;
}

// ================================================================
// FOLDER DRIVE
// ================================================================
function subFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function folderFoto_(ases, kelas) {
  var key = 'fold_' + cfg_().SEMESTER + '_' + ases.id + '_' + kelas;
  var c = CacheService.getScriptCache();
  var hit = c.get(key);
  if (hit) { try { return DriveApp.getFolderById(hit); } catch (e) { } }
  return lock_(function () {
    var root = DriveApp.getFolderById(cfg_().FOLDER_ID);
    var f = subFolder_(root, String(cfg_().SEMESTER).replace(/\//g, '-'));
    f = subFolder_(f, ases.jenjang + ' - ' + ases.nama);
    f = subFolder_(f, kelas);
    c.put(key, f.getId(), 21600);
    return f;
  });
}
function folderGambarSoal_() {
  var root = DriveApp.getFolderById(cfg_().FOLDER_ID);
  return subFolder_(root, '_Gambar Soal');
}
function idDariUrl_(u) {
  var m = String(u).match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

// ================================================================
// API PUBLIK
// ================================================================
function apiInfo() {
  var c = cfg_();
  return { nama: c.NAMA_APLIKASI || 'Portal Remidi', kelas: c.KELAS_LIST, wa: c.WA_GURU, kktp: c.KKTP_NUM, semester: c.SEMESTER };
}

function apiDaftarSiswa(d) {
  var kelas = norm_(d.kelas);
  if (cfg_().KELAS_LIST.map(norm_).indexOf(kelas) < 0) throw new Error('Kelas tidak terdaftar.');
  var k = kelasSSO_(kelas);
  return sso_().filter(function (s) { return s.kelasSSO === k; })
    .map(function (s) { return { absen: s.absen, nama: s.nama }; })
    .sort(function (a, b) { return a.absen - b.absen; });
}

function apiLogin(d) {
  var kelas = norm_(d.kelas), absen = parseInt(d.absen, 10), pw = String(d.password || '').trim();
  if (cfg_().KELAS_LIST.map(norm_).indexOf(kelas) < 0) throw new Error('Kelas tidak terdaftar.');
  var key = kelas + '|' + absen;
  cekBatas_(key, 10);
  var k = kelasSSO_(kelas);
  var s = sso_().filter(function (x) { return x.kelasSSO === k && x.absen === absen; })[0];
  if (!s) throw new Error('Siswa tidak ditemukan.');
  if (!pw || s.password !== pw) { catatGagal_(key); throw new Error('Password salah.'); }
  var token = buatToken_({ r: 's', k: kelas, a: absen, n: s.nama, exp: Date.now() + UMUR_TOKEN_SISWA });
  return { token: token, siswa: { kelas: kelas, absen: absen, nama: s.nama, panggilan: s.panggilan } };
}

// ================================================================
// API SISWA
// ================================================================
function apiBeranda(d, tok) {
  var me = siswa_(tok);
  var c = cfg_(), K = c.KKTP_NUM, hariIni = today_();
  var jen = jenjang_(me.k);
  var nil = nilai_(jen)[me.k + '|' + me.a];
  var subs = kumpulSemua_().filter(function (s) { return s.semester === c.SEMESTER && s.kelas === me.k && s.absen === me.a; });
  var buka = bukaKhusus_();
  var list = [];
  asesmen_().filter(function (a) { return a.jenjang === jen; }).forEach(function (a) {
    var asli = nil ? nil.nilai[a.nama] : null;
    if (asli === null || asli === undefined) return; // nilai belum diisi → disembunyikan
    var st = statusSiswa_(a, me.k, me.a, asli, subs, K, buka, hariIni);
    var item = {
      id: a.id, nama: a.nama, tutup: a.tutup, status: st.kode,
      percobaan: st.percobaan
    };
    // Nilai asli hanya dikirim untuk siswa yang masih remidi; siswa tuntas/lulus tidak melihat nilainya.
    if (asli < K && st.kode !== 'TUNTAS_REMIDI') item.nilaiAsli = bulat_(asli);
    if (st.terakhir) {
      item.idTerakhir = st.terakhir.id;
      item.catatan = st.terakhir.status === 'DITOLAK' ? st.terakhir.catatan : '';
      item.fotoTerunggah = st.terakhir.status === 'DRAF' ? st.terakhir.foto.length : 0;
    }
    list.push(item);
  });
  var kontak = { wa: '', verif: false };
  try { var sw = waSiswa_(me.k, me.a); kontak = { wa: tampilWA_(sw.wa), verif: !!(sw.wa && sw.waVerif) }; } catch (e) { }
  kontak.otomatis = !!kodeOtomatis_();
  return { siswa: { kelas: me.k, absen: me.a, nama: me.n }, kktp: K, semester: c.SEMESTER, asesmen: list, wa: c.WA_GURU, kontak: kontak, waktuServer: Date.now() };
}

function cekBolehKerjakan_(me, asesId) {
  var c = cfg_();
  var a = asesmen_().filter(function (x) { return x.id === asesId; })[0];
  if (!a || a.jenjang !== jenjang_(me.k)) throw new Error('Asesmen tidak ditemukan.');
  var nil = nilai_(a.jenjang)[me.k + '|' + me.a];
  var asli = nil ? nil.nilai[a.nama] : null;
  if (asli === null || asli === undefined) throw new Error('Nilai asesmen ini belum ada.');
  var subs = kumpulSemua_().filter(function (s) { return s.semester === c.SEMESTER && s.kelas === me.k && s.absen === me.a; });
  var st = statusSiswa_(a, me.k, me.a, asli, subs, c.KKTP_NUM, bukaKhusus_(), today_());
  return { ases: a, status: st, subs: subs };
}

function soalAsesmen_(asesId, denganKunci) {
  var cacheKey = 'soal_' + asesId + (denganKunci ? '_k' : '');
  var c = CacheService.getScriptCache();
  var hit = c.get(cacheKey);
  if (hit) return JSON.parse(hit);
  var list = rows_(SH.soal).filter(function (r) { return String(r[0]).trim() === asesId; }).map(function (r) {
    var o = { no: num_(r[1]) || 0, soal: String(r[2] || ''), gambar: String(r[3] || '').trim(),
              opsi: { A: String(r[4] || ''), B: String(r[5] || ''), C: String(r[6] || ''), D: String(r[7] || '') } };
    if (denganKunci) o.kunci = norm_(r[8]);
    return o;
  }).sort(function (a, b) { return a.no - b.no; });
  list.forEach(function (s) {
    if (s.gambar) {
      try {
        var blob = DriveApp.getFileById(idDariUrl_(s.gambar) || s.gambar).getBlob();
        s.gambarData = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
      } catch (e) { s.gambarData = ''; }
    }
  });
  var str = JSON.stringify(list);
  if (str.length < 95000) c.put(cacheKey, str, 600);
  return list;
}

function apiAmbilSoal(d, tok) {
  var me = siswa_(tok);
  var x = cekBolehKerjakan_(me, d.asesmen);
  // Lihat soal saja (tanpa kunci) saat foto ditolak / pengiriman belum selesai, agar siswa bisa menulis ulang pekerjaannya.
  if (d.lihat && ['DITOLAK', 'DRAF', 'MENUNGGU'].indexOf(x.status.kode) >= 0) {
    var soalLihat = soalAsesmen_(d.asesmen, false);
    if (!soalLihat.length) throw new Error('Soal untuk asesmen ini belum tersedia.');
    var t = x.status.terakhir;
    return { asesmen: { id: x.ases.id, nama: x.ases.nama }, soal: soalLihat, jawaban: t ? String(t.jawaban || '') : '', lihat: true };
  }
  if (x.status.kode !== 'REMIDI') throw new Error('Asesmen ini tidak sedang bisa dikerjakan.');
  var soal = soalAsesmen_(d.asesmen, false);
  if (!soal.length) throw new Error('Soal remidi untuk asesmen ini belum tersedia. Tunggu info dari guru ya.');
  return { asesmen: { id: x.ases.id, nama: x.ases.nama, tutup: x.ases.tutup }, percobaanKe: x.status.percobaan + 1, soal: soal, waktuServer: Date.now() };
}

function apiKirimJawaban(d, tok) {
  var me = siswa_(tok);
  var x = cekBolehKerjakan_(me, d.asesmen);
  if (x.status.kode !== 'REMIDI') throw new Error('Asesmen ini tidak sedang bisa dikerjakan.');
  var soal = soalAsesmen_(d.asesmen, true);
  if (!soal.length) throw new Error('Soal belum tersedia.');
  var jw = d.jawaban || {};
  var benar = 0, str = soal.map(function (s) {
    var j = norm_(jw[s.no] || '');
    if (j && j === s.kunci) benar++;
    return j || '-';
  }).join('');
  var nilai = bulat_(benar / soal.length * 100);
  var c = cfg_();
  return lock_(function () {
    var sh = sheet_(SH.kumpul);
    var id = 'R' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 900 + 100);
    var ke = x.status.percobaan + 1;
    var row = sh.getLastRow() + 1;
    sh.getRange(row, KOL.jawaban).setNumberFormat('@');
    sh.getRange(row, 1, 1, JUMLAH_KOL_KUMPUL).setValues([[id, now_(), c.SEMESTER, x.ases.id, me.k, me.a, me.n, ke, str, benar, soal.length, nilai, 'DRAF', '', '', '', '']]);
    return { id: id, percobaan: ke };
  });
}

function milikSiswa_(me, id) {
  var k = cariKumpul_(id);
  if (k.kelas !== me.k || k.absen !== me.a) throw new Error('Data ini bukan milikmu.');
  return k;
}

function apiUnggahFoto(d, tok) {
  var me = siswa_(tok);
  var k = milikSiswa_(me, d.id);
  if (k.status !== 'DRAF') throw new Error('Pengumpulan ini sudah dikirim.');
  if (!d.base64) throw new Error('Foto kosong.');
  var ases = asesmen_().filter(function (a) { return a.id === k.asesmen; })[0];
  var folder = folderFoto_(ases, k.kelas);
  var ext = (String(d.nama || '').match(/\.(\w{2,5})$/) || [, 'jpg'])[1].toLowerCase();
  var namaSiswa = k.nama.replace(/[^\w\s-]/g, '').replace(/\s+/g, ' ').trim();
  var urut = (parseInt(d.urutan, 10) || 1);
  var namaFile = ('0' + k.absen).slice(-2) + '_' + namaSiswa + '_Percobaan' + k.percobaan + '_' + urut + '.' + ext;
  var blob = Utilities.newBlob(Utilities.base64Decode(d.base64), d.mime || 'image/jpeg', namaFile);
  var file = folder.createFile(blob);
  var url = 'https://drive.google.com/file/d/' + file.getId() + '/view';
  return lock_(function () {
    var cell = sheet_(SH.kumpul).getRange(k.row, KOL.foto);
    var lama = String(cell.getValue() || '');
    cell.setValue(lama ? lama + '\n' + url : url);
    sheet_(SH.kumpul).getRange(k.row, KOL.folder).setValue('https://drive.google.com/drive/folders/' + folder.getId());
    return { url: url };
  });
}

function apiMulaiUnggahUlang(d, tok) {
  var me = siswa_(tok);
  var k = milikSiswa_(me, d.id);
  if (k.status !== 'DITOLAK' && k.status !== 'DRAF') throw new Error('Foto pengumpulan ini tidak perlu diunggah ulang.');
  return lock_(function () {
    var sh = sheet_(SH.kumpul);
    if (k.status === 'DITOLAK') {
      sh.getRange(k.row, KOL.status).setValue('DRAF');
      sh.getRange(k.row, KOL.foto).setValue('');
    }
    return { id: k.id, percobaan: k.percobaan };
  });
}

function apiSelesai(d, tok) {
  var me = siswa_(tok);
  var k = milikSiswa_(me, d.id);
  if (k.status !== 'DRAF') throw new Error('Pengumpulan ini sudah dikirim.');
  if (!k.foto.length) throw new Error('Unggah minimal 1 foto pekerjaanmu dulu.');
  var lulus = k.nilai !== null && k.nilai >= cfg_().KKTP_NUM;
  lock_(function () {
    sheet_(SH.kumpul).getRange(k.row, KOL.status).setValue(lulus ? 'MENUNGGU' : 'BELUM_TUNTAS');
  });
  return { lulus: lulus, percobaan: k.percobaan };
}

// ================================================================
// API ADMIN
// ================================================================
function apiAdminLogin(d) {
  cekBatas_('admin', 15);
  var c = cfg_();
  if (sha256_(String(c.ADMIN_SALT) + String(d.sandi || '')) !== String(c.ADMIN_HASH)) {
    catatGagal_('admin');
    throw new Error('Sandi salah.');
  }
  return { token: buatToken_({ r: 'a', exp: Date.now() + UMUR_TOKEN_ADMIN }) };
}

/** Bangun baris rekap untuk semua siswa yang punya nilai (semester aktif). */
function rekap_() {
  var c = cfg_(), K = c.KKTP_NUM, hariIni = today_();
  var subs = kumpulSemua_().filter(function (s) { return s.semester === c.SEMESTER; });
  var buka = bukaKhusus_();
  var ases = asesmen_();
  var out = [];
  ['VII', 'VIII', 'IX'].forEach(function (jen) {
    var nil = nilai_(jen);
    var aj = ases.filter(function (a) { return a.jenjang === jen; });
    Object.keys(nil).forEach(function (key) {
      var s = nil[key];
      if (c.KELAS_LIST.map(norm_).indexOf(s.kelas) < 0) return;
      aj.forEach(function (a) {
        var asli = s.nilai[a.nama];
        if (asli === null || asli === undefined) return;
        var st = statusSiswa_(a, s.kelas, s.absen, asli, subs, K, buka, hariIni);
        var acuan = st.disetujui || (st.terakhir && st.terakhir.status !== 'DRAF' ? st.terakhir : null);
        var akhir = asli >= K ? asli : (st.disetujui ? K : asli);
        out.push({
          kelas: s.kelas, absen: s.absen, nama: s.nama, asesmenId: a.id, asesmen: a.nama,
          nilaiAsli: bulat_(asli), nilaiRemidi: acuan ? acuan.nilai : null, percobaan: st.percobaan,
          status: st.kode, nilaiAkhir: bulat_(akhir), foto: acuan ? acuan.foto : []
        });
      });
    });
  });
  out.sort(function (a, b) { return a.kelas < b.kelas ? -1 : a.kelas > b.kelas ? 1 : a.absen - b.absen; });
  return out;
}

var LABEL_STATUS = {
  TUNTAS: 'Tuntas', TUNTAS_REMIDI: 'Tuntas (Remidi)', MENUNGGU: 'Menunggu Dikoreksi',
  DITOLAK: 'Foto Ditolak', DRAF: 'Sedang Mengunggah', REMIDI: 'Belum Tuntas', DITUTUP: 'Belum Tuntas (Ditutup)'
};

function tulisRekap_() {
  var r = rekap_();
  var sh = sheet_(SH.rekap);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 10).clearContent();
  if (!r.length) return;
  sh.getRange(2, 1, r.length, 10).setValues(r.map(function (x) {
    return [x.kelas, x.absen, x.nama, x.asesmen, x.nilaiAsli, x.nilaiRemidi === null ? '' : x.nilaiRemidi,
            x.percobaan, LABEL_STATUS[x.status] || x.status, x.nilaiAkhir, x.foto.join('\n')];
  }));
}

function apiAdminData(d, tok) {
  admin_(tok);
  var c = cfg_();
  var kumpul = kumpulSemua_().filter(function (s) { return d.semuaSemester || s.semester === c.SEMESTER; });
  var jumlahSoal = {};
  rows_(SH.soal).forEach(function (r) { var id = String(r[0]).trim(); if (id) jumlahSoal[id] = (jumlahSoal[id] || 0) + 1; });
  var setPublik = {};
  ['SEMESTER', 'KKTP', 'WA_GURU', 'KELAS', 'NAMA_APLIKASI'].forEach(function (k) { setPublik[k] = c[k] || ''; });
  setPublik.TEMPLATE_WA = String(PropertiesService.getScriptProperties().getProperty('TEMPLATE_WA') || '');
  return {
    pengaturan: setPublik, kktp: c.KKTP_NUM, kelas: c.KELAS_LIST, asesmen: asesmen_(), jumlahSoal: jumlahSoal,
    pengumpulan: kumpul, rekap: rekap_(), bukaKhusus: bukaKhusus_(), hariIni: today_(), sekarang: sekarang_(),
    spreadsheetUrl: ss_().getUrl()
  };
}

function apiAdminFoto(d, tok) {
  admin_(tok);
  var k = cariKumpul_(d.id);
  var ids = k.foto.map(idDariUrl_);
  if (ids.indexOf(d.fileId) < 0) throw new Error('Foto tidak terkait pengumpulan ini.');
  var f = DriveApp.getFileById(d.fileId);
  var blob = f.getBlob();
  return { nama: f.getName(), mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

function apiAdminVerifikasi(d, tok) {
  admin_(tok);
  var k = cariKumpul_(d.id);
  if (k.status !== 'MENUNGGU' && k.status !== 'DISETUJUI' && k.status !== 'DITOLAK') {
    throw new Error('Pengumpulan ini belum bisa dikoreksi (status: ' + k.status + ').');
  }
  var st = d.setuju ? 'DISETUJUI' : 'DITOLAK';
  if (!d.setuju && !String(d.catatan || '').trim()) throw new Error('Tulis alasan penolakan agar siswa tahu apa yang harus diperbaiki.');
  lock_(function () {
    var sh = sheet_(SH.kumpul);
    sh.getRange(k.row, KOL.status).setValue(st);
    sh.getRange(k.row, KOL.catatan).setValue(String(d.catatan || ''));
    sh.getRange(k.row, KOL.verif).setValue(now_());
  });
  try { tulisRekap_(); } catch (e) { }
  return { status: st };
}

/**
 * Banyak keputusan verifikasi sekaligus (antrean dari halaman admin).
 * items: [{ id, setuju, catatan }]. Baca blok kolom sekali, ubah di memori, tulis sekali.
 * Aman dikirim ulang: status hanya ditimpa; keputusan yang sudah sama tidak mengubah apa pun.
 */
function apiAdminVerifikasiBatch(d, tok) {
  admin_(tok);
  var items = (d.items || []).filter(function (it) { return it && it.id; });
  if (!items.length) return { ok: [], gagal: [] };
  var hasil = lock_(function () {
    var sh = sheet_(SH.kumpul);
    var last = sh.getLastRow();
    var ok = [], gagal = [], ubah = {};
    if (last < 2) {
      items.forEach(function (it) { gagal.push({ id: it.id, pesan: 'Data pengumpulan tidak ditemukan.' }); });
      return { ok: ok, gagal: gagal, ada: false };
    }
    var n = last - 1, lebar = KOL.verif - KOL.status + 1; // kolom status, foto, folder, catatan, verif
    var ids = sh.getRange(2, KOL.id, n, 1).getValues();
    var blok = sh.getRange(2, KOL.status, n, lebar).getValues();
    var peta = {};
    ids.forEach(function (r, i) { peta[String(r[0])] = i; });
    var cCat = KOL.catatan - KOL.status, cVer = KOL.verif - KOL.status, waktu = now_();
    items.forEach(function (it) {
      var i = peta[String(it.id)];
      if (i === undefined) { gagal.push({ id: it.id, pesan: 'Data pengumpulan tidak ditemukan.' }); return; }
      var st = String(blok[i][0]);
      if (['MENUNGGU', 'DISETUJUI', 'DITOLAK'].indexOf(st) < 0) { gagal.push({ id: it.id, pesan: 'Belum bisa dikoreksi (status: ' + st + ').' }); return; }
      var catatan = String(it.catatan || '');
      if (!it.setuju && !catatan.trim()) { gagal.push({ id: it.id, pesan: 'Alasan penolakan kosong.' }); return; }
      var baru = it.setuju ? 'DISETUJUI' : 'DITOLAK';
      ok.push(it.id);
      if (st === baru && String(blok[i][cCat]) === catatan) return; // sudah tersimpan sebelumnya
      blok[i][0] = baru; blok[i][cCat] = catatan; blok[i][cVer] = waktu;
      ubah[i] = true;
    });
    var baris = Object.keys(ubah).map(Number);
    if (baris.length) {
      var a = Math.min.apply(null, baris), b = Math.max.apply(null, baris);
      sh.getRange(2 + a, KOL.status, b - a + 1, lebar).setValues(blok.slice(a, b + 1));
    }
    return { ok: ok, gagal: gagal, ada: baris.length > 0 };
  });
  if (hasil.ada) { try { tulisRekap_(); } catch (e) { } }
  return { ok: hasil.ok, gagal: hasil.gagal };
}

function apiAdminSimpanTanggal(d, tok) {
  admin_(tok);
  var peta = d.tanggal || {};
  lock_(function () {
    var sh = sheet_(SH.ases);
    var v = sh.getDataRange().getValues();
    for (var i = 1; i < v.length; i++) {
      var id = String(v[i][0]).trim();
      if (peta.hasOwnProperty(id)) sh.getRange(i + 1, 5).setNumberFormat('@').setValue(batas_(peta[id]));
    }
  });
  return { ok: true };
}

function apiAdminSoal(d, tok) {
  admin_(tok);
  return { soal: soalAsesmen_(d.asesmen, true) };
}

function apiAdminSimpanSoal(d, tok) {
  admin_(tok);
  var id = String(d.asesmen || '').trim();
  if (!asesmen_().some(function (a) { return a.id === id; })) throw new Error('Asesmen tidak dikenal.');
  var list = d.soal || [];
  list.forEach(function (s, i) {
    if (!String(s.soal || '').trim() && !s.gambar) throw new Error('Soal nomor ' + (i + 1) + ' masih kosong.');
    if (['A', 'B', 'C', 'D'].indexOf(norm_(s.kunci)) < 0) throw new Error('Kunci soal nomor ' + (i + 1) + ' belum dipilih.');
  });
  lock_(function () {
    var sh = sheet_(SH.soal);
    var v = sh.getDataRange().getValues();
    for (var r = v.length - 1; r >= 1; r--) {
      if (String(v[r][0]).trim() === id) sh.deleteRow(r + 1);
    }
    if (list.length) {
      var start = sh.getLastRow() + 1;
      var rng = sh.getRange(start, 1, list.length, 9);
      rng.setNumberFormat('@');
      rng.setValues(list.map(function (s, i) {
        var o = s.opsi || {};
        return [id, String(i + 1), s.soal || '', s.gambar || '', o.A || '', o.B || '', o.C || '', o.D || '', norm_(s.kunci)];
      }));
    }
  });
  var c = CacheService.getScriptCache();
  c.removeAll(['soal_' + id, 'soal_' + id + '_k']);
  return { jumlah: list.length };
}

function apiAdminUnggahGambar(d, tok) {
  admin_(tok);
  var blob = Utilities.newBlob(Utilities.base64Decode(d.base64), d.mime || 'image/png', d.nama || 'gambar.png');
  var f = folderGambarSoal_().createFile(blob);
  return { fileId: f.getId() };
}

/**
 * Impor nilai: d = { jenjang: 'VII', asesmen: 'Aljabar', baris: [{kelas, absen, nilai}] }
 * Nilai ditulis ke sheet "Nilai VII"/"Nilai VIII" pada kolom bernama sama dengan asesmen.
 */
function apiAdminImporNilai(d, tok) {
  admin_(tok);
  var jen = norm_(d.jenjang);
  var sh = sheet_(sheetNilai_(jen));
  var ases = asesmen_().filter(function (a) { return a.jenjang === jen && a.nama === d.asesmen; })[0];
  if (!ases) throw new Error('Asesmen tidak dikenal untuk jenjang ' + jen + '.');
  var ssoAll = sso_();
  return lock_(function () {
    var v = sh.getDataRange().getValues();
    var h = v[0].map(function (x) { return String(x).trim(); });
    var col = h.indexOf(ases.nama);
    if (col < 0) { col = h.length; sh.getRange(1, col + 1).setValue(ases.nama); }
    var idx = {};
    for (var i = 1; i < v.length; i++) if (v[i][0]) idx[norm_(v[i][0]) + '|' + parseInt(v[i][1], 10)] = i + 1;
    // Semua perubahan dikumpulkan di memori, lalu ditulis sekaligus (bukan per sel).
    var kolom = v.slice(1).map(function (r) { return [r[col] === undefined ? '' : r[col]]; });
    var baru = [], diubah = [];
    var ok = 0, gagal = [];
    (d.baris || []).forEach(function (b) {
      var kelas = norm_(b.kelas), absen = parseInt(b.absen, 10), n = num_(b.nilai);
      if (!kelas || isNaN(absen) || n === null) { gagal.push(b); return; }
      if (jenjang_(kelas) !== jen) { gagal.push(b); return; }
      var row = idx[kelas + '|' + absen];
      if (!row) {
        var s = ssoAll.filter(function (x) { return x.kelasSSO === kelasSSO_(kelas) && x.absen === absen; })[0];
        row = v.length + baru.length + 1;
        baru.push([kelas, absen, s ? s.nama : (b.nama || '')]);
        kolom.push(['']);
        idx[kelas + '|' + absen] = row;
      }
      kolom[row - 2][0] = n;
      diubah.push(row - 2);
      ok++;
    });
    if (baru.length) sh.getRange(v.length + 1, 1, baru.length, 3).setValues(baru);
    if (diubah.length) {
      var a = Math.min.apply(null, diubah), z = Math.max.apply(null, diubah);
      sh.getRange(2 + a, col + 1, z - a + 1, 1).setValues(kolom.slice(a, z + 1));
    }
    return { berhasil: ok, gagal: gagal.length };
  });
}

function apiAdminPassword(d, tok) {
  admin_(tok);
  var kelasList = cfg_().KELAS_LIST.map(function (k) { return { kelas: norm_(k), sso: kelasSSO_(k) }; });
  var out = [];
  sso_().forEach(function (s) {
    var k = kelasList.filter(function (x) { return x.sso === s.kelasSSO; })[0];
    if (k) out.push({ kelas: k.kelas, absen: s.absen, nama: s.nama, panggilan: s.panggilan, password: s.password });
  });
  return out;
}

/** Guru masuk ke dashboard siswa tanpa password (sesi 2 jam, ditandai sebagai mode guru). */
function apiAdminMasukSiswa(d, tok) {
  admin_(tok);
  var kelas = norm_(d.kelas), absen = parseInt(d.absen, 10);
  if (cfg_().KELAS_LIST.map(norm_).indexOf(kelas) < 0) throw new Error('Kelas tidak terdaftar.');
  var k = kelasSSO_(kelas);
  var s = sso_().filter(function (x) { return x.kelasSSO === k && x.absen === absen; })[0];
  if (!s) throw new Error('Siswa tidak ditemukan.');
  var token = buatToken_({ r: 's', k: kelas, a: absen, n: s.nama, g: 1, exp: Date.now() + 2 * 3600 * 1000 });
  return { token: token, siswa: { kelas: kelas, absen: absen, nama: s.nama, panggilan: s.panggilan }, guru: true };
}

function apiAdminBukaKhusus(d, tok) {
  admin_(tok);
  if (!d.asesmen || !d.kelas || !d.absen) throw new Error('Lengkapi asesmen, kelas, dan absen.');
  lock_(function () {
    var sh = sheet_(SH.buka);
    var row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 5).setNumberFormat('@').setValues([[d.asesmen, norm_(d.kelas), String(d.absen), batas_(d.sampai), d.catatan || '']]);
  });
  return { ok: true };
}

function apiAdminHapusBukaKhusus(d, tok) {
  admin_(tok);
  lock_(function () {
    var b = bukaKhusus_().filter(function (x) { return x.row === d.row; })[0];
    if (!b || b.asesmen !== d.asesmen || b.kelas !== norm_(d.kelas) || b.absen !== parseInt(d.absen, 10)) {
      throw new Error('Data sudah berubah. Muat ulang halaman.');
    }
    sheet_(SH.buka).deleteRow(d.row);
  });
  return { ok: true };
}

function apiAdminSimpanPengaturan(d, tok) {
  admin_(tok);
  ['SEMESTER', 'KKTP', 'WA_GURU', 'KELAS', 'NAMA_APLIKASI'].forEach(function (k) {
    if (d.hasOwnProperty(k)) setCfg_(k, String(d[k]).trim());
  });
  return { ok: true };
}

function apiAdminGantiSandi(d, tok) {
  admin_(tok);
  var c = cfg_();
  if (sha256_(String(c.ADMIN_SALT) + String(d.lama || '')) !== String(c.ADMIN_HASH)) throw new Error('Sandi lama salah.');
  if (String(d.baru || '').length < 6) throw new Error('Sandi baru minimal 6 karakter.');
  var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  setCfg_('ADMIN_SALT', salt);
  setCfg_('ADMIN_HASH', sha256_(salt + String(d.baru)));
  return { ok: true };
}

// ================================================================
// MENU SPREADSHEET (untuk guru)
// ================================================================
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Portal Remidi')
    .addItem('Perbarui sheet Rekap', 'menuRekap')
    .addItem('Cek koneksi (izin akses)', 'cekKoneksi')
    .addItem('Kosongkan cache', 'menuCache')
    .addToUi();
}
function menuRekap() { tulisRekap_(); SpreadsheetApp.getActive().toast('Sheet Rekap sudah diperbarui.'); }
function menuCache() {
  CacheService.getScriptCache().removeAll(['cfg']);
  SpreadsheetApp.getActive().toast('Cache pengaturan dikosongkan. Cache soal hilang sendiri dalam 10 menit.');
}

/** Jalankan sekali dari editor untuk memberi izin akses Sheets & Drive. */
function cekKoneksi() {
  var c = cfg_();
  var s = sso_();
  var root = DriveApp.getFolderById(c.FOLDER_ID);
  secret_();
  ss_();
  var pesan = 'OK. Database SSO terbaca (' + s.length + ' baris). Folder: ' + root.getName() + '.';
  Logger.log(pesan);
  try { SpreadsheetApp.getActive().toast(pesan); } catch (e) { }
  return pesan;
}

// ================================================================
// NOMOR WHATSAPP SISWA
// Disimpan di database SSO (tab Siswa), kolom "No_WA" dan "WA_Terverifikasi",
// supaya bisa dibaca aplikasi lain. Portal HANYA menulis dua kolom itu,
// hanya pada baris siswa yang bersangkutan. Kolom lain (termasuk Password) tidak disentuh.
// Kode verifikasi disimpan di Database Remidi, tab "Kode WA".
// ================================================================
var KOL_WA = 'No_WA', KOL_WA_VERIF = 'WA_Terverifikasi';
SH.kodeWA = 'Kode WA';

/** "0812-3456 7890" / "+62 812..." / "812..." → "62812..." (atau error bila tidak wajar). */
function normWA_(s) {
  var d = String(s || '').replace(/\D/g, '');
  if (d.indexOf('0') === 0) d = '62' + d.slice(1);
  else if (d.indexOf('8') === 0) d = '62' + d;
  if (!/^628\d{7,11}$/.test(d)) throw new Error('Nomor WhatsApp tidak valid. Tulis seperti 081234567890.');
  if (/(\d)\1{5,}/.test(d.slice(3))) throw new Error('Nomor WhatsApp tidak wajar. Periksa lagi nomormu.');
  return d;
}
/** Nomor tersimpan apa pun bentuknya → "62..." atau '' (tanpa error). */
function bacaWA_(s) {
  try { return s ? normWA_(s) : ''; } catch (e) { return ''; }
}
function tampilWA_(d) { return d ? '0' + d.slice(2) : ''; }

function ssoSheet_() {
  var c = cfg_();
  var sh = SpreadsheetApp.openById(c.SSO_SPREADSHEET_ID).getSheetByName(c.SSO_SHEET || 'Siswa');
  if (!sh) throw new Error('Tab database SSO tidak ditemukan.');
  return sh;
}
/** Pastikan kolom No_WA & WA_Terverifikasi ada (ditambahkan di paling kanan bila belum). Indeks 0-based. */
function ssoKolomWA_(sh) {
  var lastC = sh.getLastColumn();
  var h = sh.getRange(1, 1, 1, lastC).getDisplayValues()[0].map(function (x) { return String(x).trim().toLowerCase(); });
  var iW = h.indexOf('no_wa'), iV = h.indexOf('wa_terverifikasi');
  if (iW < 0) { lastC++; sh.getRange(1, lastC).setValue(KOL_WA); iW = lastC - 1; }
  if (iV < 0) { lastC++; sh.getRange(1, lastC).setValue(KOL_WA_VERIF); iV = lastC - 1; }
  return { iK: h.indexOf('kelas'), iA: h.indexOf('no_absen'), iN: h.indexOf('nama_siswa'), iW: iW, iV: iV };
}
/**
 * Tulis No_WA / WA_Terverifikasi untuk banyak siswa sekaligus (panggil di dalam lock_).
 * ubah: [{ kelasSSO, absen, wa?, verif? }] — properti yang tidak ada → tidak diubah.
 * Mengembalikan daftar yang tidak ditemukan.
 */
function ssoTulisWA_(ubah) {
  var sh = ssoSheet_();
  var k = ssoKolomWA_(sh);
  var last = sh.getLastRow();
  if (last < 2) throw new Error('Database SSO kosong.');
  var v = sh.getRange(2, 1, last - 1, Math.max(k.iK, k.iA) + 1).getDisplayValues();
  var baris = {};
  v.forEach(function (r, i) { baris[norm_(r[k.iK]) + '|' + parseInt(r[k.iA], 10)] = i; });
  var kolW = sh.getRange(2, k.iW + 1, last - 1, 1).getValues();
  var kolV = sh.getRange(2, k.iV + 1, last - 1, 1).getValues();
  var min = Infinity, max = -1, gagal = [];
  ubah.forEach(function (u) {
    var i = baris[u.kelasSSO + '|' + u.absen];
    if (i === undefined) { gagal.push(u); return; }
    if (u.wa !== undefined) kolW[i][0] = u.wa;
    if (u.verif !== undefined) kolV[i][0] = u.verif;
    min = Math.min(min, i); max = Math.max(max, i);
  });
  if (max >= 0) {
    var n = max - min + 1;
    sh.getRange(min + 2, k.iW + 1, n, 1).setNumberFormat('@').setValues(kolW.slice(min, max + 1));
    sh.getRange(min + 2, k.iV + 1, n, 1).setNumberFormat('@').setValues(kolV.slice(min, max + 1));
  }
  return gagal;
}

function kodeSheet_() {
  var s = ss_(), sh = s.getSheetByName(SH.kodeWA);
  if (!sh) {
    sh = s.insertSheet(SH.kodeWA);
    sh.getRange(1, 1, 1, 7).setValues([['Kelas', 'Absen', 'Nama', 'No WA', 'Kode', 'Dibuat', 'Sumber']]);
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < 7) {
    sh.getRange(1, 7).setValue('Sumber'); // tab lama: tambah kolom penanda nomor dari siswa
  }
  return sh;
}
/** { 'VII B|5': { row, wa, kode } } */
function kodeMap_() {
  var sh = kodeSheet_(), o = {};
  var last = sh.getLastRow();
  if (last < 2) return o;
  sh.getRange(2, 1, last - 1, 7).getDisplayValues().forEach(function (r, i) {
    if (r[0]) o[norm_(r[0]) + '|' + parseInt(r[1], 10)] = { row: i + 2, wa: String(r[3]), kode: String(r[4]), oto: r[6] === 'otomatis' };
  });
  return o;
}
function kodeAcak_() { return String(Math.floor(1000 + Math.random() * 9000)); }
/** Buat/ganti kode untuk banyak siswa sekaligus (panggil di dalam lock_). items: [{kelas, absen, nama, wa}] */
function simpanKode_(items) {
  if (!items.length) return {};
  var sh = kodeSheet_(), map = kodeMap_(), baru = [], hasil = {};
  items.forEach(function (it) {
    var key = it.kelas + '|' + it.absen, kode = kodeAcak_();
    var rowVals = [it.kelas, String(it.absen), it.nama, it.wa, kode, now_(), it.sumber || ''];
    if (map[key]) sh.getRange(map[key].row, 1, 1, 7).setNumberFormat('@').setValues([rowVals]);
    else baru.push(rowVals);
    hasil[key] = kode;
  });
  if (baru.length) sh.getRange(sh.getLastRow() + 1, 1, baru.length, 7).setNumberFormat('@').setValues(baru);
  return hasil;
}
function hapusKode_(kelas, absen) {
  var m = kodeMap_()[kelas + '|' + absen];
  if (m) kodeSheet_().deleteRow(m.row);
}

/** Data WA seorang siswa dari SSO. */
function waSiswa_(kelas, absen) {
  var k = kelasSSO_(kelas);
  var s = sso_().filter(function (x) { return x.kelasSSO === k && x.absen === absen; })[0];
  if (!s) throw new Error('Siswa tidak ditemukan di database SSO.');
  return s;
}

// ---------- API SISWA ----------
function apiSimpanWA(d, tok) {
  var me = siswa_(tok);
  var wa = normWA_(d.nomor);
  var key = me.k + '|' + me.a;
  var token = kodeOtomatis_();   // '' bila kirim kode otomatis dimatikan
  if (token) {
    var awal = waSiswa_(me.k, me.a);
    if (!(awal.wa && awal.waVerif)) {
      cekBatas_('nomor_' + key, 8);
      catatGagal_('nomor_' + key); // batasi percobaan: tiap percobaan memanggil Fonnte
      if (terdaftarWA_(token, wa) === false) {
        throw new Error('Nomor ' + tampilWA_(wa) + ' tidak terdaftar di WhatsApp. Periksa lagi, lalu tulis nomor yang benar.');
      }
    }
  }
  var antre = null, status = '';
  lock_(function () {
    var s = waSiswa_(me.k, me.a);
    if (s.wa === wa && s.waVerif) return; // nomor sama & sudah terverifikasi: tidak ada yang berubah
    // Nomor yang sudah terverifikasi hanya bisa diganti lewat guru (tombol "Minta isi ulang" di admin).
    if (s.wa && s.waVerif) throw new Error('Nomor WhatsApp-mu sudah terverifikasi. Untuk menggantinya, hubungi Pak Puguh.');
    var ada = kodeMap_()[key], kode;
    if (s.wa === wa && ada && ada.wa === wa) {
      kode = ada.kode;   // nomor sama dikirim ulang: kodenya tetap
    } else {
      ssoTulisWA_([{ kelasSSO: kelasSSO_(me.k), absen: me.a, wa: wa, verif: '' }]);
      kode = simpanKode_([{ kelas: me.k, absen: me.a, nama: me.n, wa: wa, sumber: 'siswa' }])[key];
    }
    if (!token) return;
    status = jatahKode_(key);
    if (!status) antre = { kode: kode, panggilan: s.panggilan || me.n };
  });
  if (antre) status = kirimKode_(token, me, wa, antre);
  var s2 = waSiswa_(me.k, me.a);
  return { wa: tampilWA_(s2.wa), verif: !!s2.waVerif, kirim: status };
}

// ---------- KODE VERIFIKASI OTOMATIS ----------
var KODE_OTO = {
  perSiswa: 3,    // paling banyak kirim kode per siswa per hari
  perHari: 100,   // paling banyak kirim kode seluruh siswa per hari
  jedaDetik: 60   // jarak minimal antar kiriman untuk siswa yang sama
};

/** Token Fonnte bila kirim kode otomatis dinyalakan, selain itu ''. */
function kodeOtomatis_() {
  return PropertiesService.getScriptProperties().getProperty('KODE_OTOMATIS') === '1' ? tokenFonnte_() : '';
}
function hitungKode_() {
  var o = {};
  try { o = JSON.parse(PropertiesService.getScriptProperties().getProperty('KODE_HITUNG') || '{}'); } catch (e) { }
  return o.tgl === today_() ? o : { tgl: today_(), total: 0, per: {} };
}
/** Ambil satu jatah kirim (panggil di dalam lock_). '' = boleh kirim; selain itu alasan tidak dikirim. */
function jatahKode_(key) {
  var c = CacheService.getScriptCache();
  if (c.get('kodejeda_' + key)) return 'tunggu';
  var h = hitungKode_();
  if ((h.per[key] || 0) >= KODE_OTO.perSiswa || h.total >= KODE_OTO.perHari) return 'batas';
  h.per[key] = (h.per[key] || 0) + 1;
  h.total++;
  PropertiesService.getScriptProperties().setProperty('KODE_HITUNG', JSON.stringify(h));
  c.put('kodejeda_' + key, '1', KODE_OTO.jedaDetik);
  return '';
}
/** Kirim kode lewat Fonnte dan catat di "Log WA" (kodenya sendiri tidak dicatat). */
function kirimKode_(token, me, wa, antre) {
  var pesan = 'Halo ' + antre.panggilan + ', ini pesan otomatis dari Portal Remidi Matematika (Pak Puguh).\n' +
    'Kode verifikasi WhatsApp kamu: *' + antre.kode + '*\n\n' +
    'Masukkan kode ini di beranda portal.\nKalau kamu bukan orang yang dimaksud, abaikan pesan ini.';
  var body = kirimFonnte_(token, { target: wa, message: pesan, countryCode: '0' });
  var ok = body.status === true || body.Status === true;
  try {
    lock_(function () {
      var sh = logSheet_();
      // Status sengaja bukan 'TERKIRIM' agar tidak dihitung sebagai "sudah diingatkan".
      sh.getRange(sh.getLastRow() + 1, 1, 1, 9).setNumberFormat('@').setValues([[now_(), me.k, String(me.a), me.n, wa, 'Kode verifikasi',
        ok ? 'KODE TERKIRIM' : 'KODE GAGAL', ok ? String(body.detail || '') : String(body.reason || 'gagal'), ok ? String([].concat(body.id || [])[0] || '') : '']]);
      if (ok) {
        var m = kodeMap_()[me.k + '|' + me.a];
        if (m && m.wa === wa) kodeSheet_().getRange(m.row, 7).setValue('otomatis');
      }
    });
  } catch (e) { }
  return ok ? 'terkirim' : 'gagal';
}

// ---------- CEK NOMOR TERDAFTAR DI WHATSAPP ----------
/** Tanya Fonnte nomor mana yang tidak terdaftar. Mengembalikan daftar "62..." atau null bila tidak bisa dicek. */
function tidakTerdaftar_(token, nomor) {
  try {
    var res = UrlFetchApp.fetch('https://api.fonnte.com/validate', {
      method: 'post', headers: { Authorization: token },
      payload: { target: nomor.join(','), countryCode: '62' }, muteHttpExceptions: true
    });
    var body = JSON.parse(res.getContentText());
    if (body.status !== true) return null;
    return [].concat(body.not_registered || []).map(bacaWA_).filter(String);
  } catch (e) { return null; }
}
/** false = pasti tidak terdaftar; true = terdaftar atau tidak bisa dicek (jangan menghalangi siswa). */
function terdaftarWA_(token, wa) {
  var t = tidakTerdaftar_(token, [wa]);
  return !(t && t.indexOf(wa) >= 0);
}

/** Admin: cek semua nomor yang belum terverifikasi. */
function apiAdminPeriksaWA(d, tok) {
  admin_(tok);
  var token = tokenFonnte_();
  if (!token) throw new Error('Token Fonnte belum dipasang. Isi di admin, tab Pengaturan.');
  var kelasAktif = {};
  cfg_().KELAS_LIST.forEach(function (k) { kelasAktif[kelasSSO_(k)] = norm_(k); });
  var cek = sso_().filter(function (s) { return kelasAktif[s.kelasSSO] && s.wa && !s.waVerif; }).slice(0, 500);
  if (!cek.length) return { diperiksa: 0, tidak: [] };
  var tidak = tidakTerdaftar_(token, cek.map(function (s) { return s.wa; }));
  if (!tidak) throw new Error('Fonnte tidak bisa memeriksa nomor. Pastikan HP tersambung di dasbor Fonnte, lalu coba lagi.');
  return {
    diperiksa: cek.length,
    tidak: cek.filter(function (s) { return tidak.indexOf(s.wa) >= 0; })
      .map(function (s) { return { kelas: kelasAktif[s.kelasSSO], absen: s.absen, nama: s.nama, wa: tampilWA_(s.wa) }; })
  };
}

/** Admin: nyalakan / matikan kirim kode verifikasi otomatis. */
function apiAdminSimpanKodeOtomatis(d, tok) {
  admin_(tok);
  var props = PropertiesService.getScriptProperties();
  if (d.aktif && !tokenFonnte_()) throw new Error('Pasang token Fonnte dulu.');
  if (d.aktif) props.setProperty('KODE_OTOMATIS', '1'); else props.deleteProperty('KODE_OTOMATIS');
  return { kodeOtomatis: !!d.aktif };
}

function apiVerifWA(d, tok) {
  var me = siswa_(tok);
  var key = me.k + '|' + me.a;
  cekBatas_('wa_' + key, 8);
  var kode = String(d.kode || '').replace(/\D/g, '');
  var s = waSiswa_(me.k, me.a);
  if (!s.wa) throw new Error('Isi nomor WhatsApp dulu.');
  if (s.waVerif) return { wa: tampilWA_(s.wa), verif: true };
  var k = kodeMap_()[key];
  if (!k || k.wa !== s.wa) throw new Error('Kode untuk nomormu belum dibuat. Tunggu kiriman kode dari Pak Puguh.');
  if (kode !== k.kode) { catatGagal_('wa_' + key); throw new Error('Kode salah. Periksa lagi pesan WhatsApp dari Pak Puguh.'); }
  lock_(function () {
    ssoTulisWA_([{ kelasSSO: kelasSSO_(me.k), absen: me.a, verif: now_() }]);
    hapusKode_(me.k, me.a);
  });
  return { wa: tampilWA_(s.wa), verif: true };
}

// ---------- API ADMIN ----------
/** Daftar nomor WA semua siswa di kelas aktif + kode verifikasi (kode dibuat otomatis bila belum ada). */
function apiAdminDaftarWA(d, tok) {
  admin_(tok);
  var kelasList = cfg_().KELAS_LIST.map(function (k) { return { kelas: norm_(k), sso: kelasSSO_(k) }; });
  var siswa = [];
  sso_().forEach(function (s) {
    var k = kelasList.filter(function (x) { return x.sso === s.kelasSSO; })[0];
    if (k) siswa.push({ kelas: k.kelas, absen: s.absen, nama: s.nama, panggilan: s.panggilan, wa62: s.wa, verif: s.waVerif });
  });
  var kodes = kodeMap_();
  var perlu = siswa.filter(function (s) {
    var k = kodes[s.kelas + '|' + s.absen];
    return s.wa62 && !s.verif && (!k || k.wa !== s.wa62);
  });
  if (perlu.length) {
    lock_(function () {
      var baru = simpanKode_(perlu.map(function (s) { return { kelas: s.kelas, absen: s.absen, nama: s.nama, wa: s.wa62 }; }));
      Object.keys(baru).forEach(function (key) { kodes[key] = { wa: '', kode: baru[key] }; });
    });
  }
  // nomor yang dipakai lebih dari satu siswa
  var pemakai = {};
  siswa.forEach(function (s) { if (s.wa62) (pemakai[s.wa62] = pemakai[s.wa62] || []).push(s.kelas + '/' + s.absen + ' ' + s.nama); });
  return siswa.map(function (s) {
    var k = kodes[s.kelas + '|' + s.absen];
    return {
      kelas: s.kelas, absen: s.absen, nama: s.nama, panggilan: s.panggilan,
      wa: tampilWA_(s.wa62), wa62: s.wa62, verif: s.verif || '',
      kode: s.wa62 && !s.verif && k ? k.kode : '',
      oto: !!(s.wa62 && !s.verif && k && k.oto),
      ganda: s.wa62 ? pemakai[s.wa62].filter(function (x) { return x.indexOf(s.kelas + '/' + s.absen + ' ') !== 0; }) : []
    };
  }).sort(function (a, b) { return a.kelas < b.kelas ? -1 : a.kelas > b.kelas ? 1 : a.absen - b.absen; });
}

/** Tandai nomor siswa sebagai terverifikasi (dicek langsung oleh guru). */
function apiAdminTandaiWA(d, tok) {
  admin_(tok);
  var kelas = norm_(d.kelas), absen = parseInt(d.absen, 10);
  lock_(function () {
    var s = waSiswa_(kelas, absen);
    if (!s.wa) throw new Error('Siswa ini belum mengisi nomor WhatsApp.');
    ssoTulisWA_([{ kelasSSO: kelasSSO_(kelas), absen: absen, verif: now_() }]);
    hapusKode_(kelas, absen);
  });
  return { ok: true };
}

/** Hapus nomor siswa (nomor salah) → siswa diminta mengisi ulang saat membuka portal. */
function apiAdminResetWA(d, tok) {
  admin_(tok);
  var kelas = norm_(d.kelas), absen = parseInt(d.absen, 10);
  lock_(function () {
    waSiswa_(kelas, absen);
    ssoTulisWA_([{ kelasSSO: kelasSSO_(kelas), absen: absen, wa: '', verif: '' }]);
    hapusKode_(kelas, absen);
  });
  return { ok: true };
}

/** Isi nomor dari data guru (tempel dari Excel). Langsung ditandai terverifikasi. baris: [{kelas, absen, nomor}] */
function apiAdminImporWA(d, tok) {
  admin_(tok);
  var kelasAktif = cfg_().KELAS_LIST.map(norm_);
  var ubah = [], gagal = [];
  (d.baris || []).forEach(function (b, i) {
    var kelas = norm_(b.kelas), absen = parseInt(b.absen, 10);
    try {
      if (kelasAktif.indexOf(kelas) < 0) throw new Error('kelas ' + b.kelas + ' tidak terdaftar');
      if (isNaN(absen)) throw new Error('no. absen kosong');
      ubah.push({ kelasSSO: kelasSSO_(kelas), absen: absen, wa: normWA_(b.nomor), verif: now_(), _i: i, _kelas: kelas });
    } catch (e) { gagal.push({ baris: i + 1, pesan: e.message }); }
  });
  var berhasil = 0;
  if (ubah.length) {
    lock_(function () {
      var tidak = ssoTulisWA_(ubah);
      tidak.forEach(function (u) { gagal.push({ baris: u._i + 1, pesan: 'siswa ' + u._kelas + '/' + u.absen + ' tidak ada di SSO' }); });
      berhasil = ubah.length - tidak.length;
      var map = kodeMap_(), sh = kodeSheet_();
      ubah.map(function (u) { return map[u._kelas + '|' + u.absen]; }).filter(Boolean)
        .map(function (m) { return m.row; }).sort(function (a, b) { return b - a; })
        .forEach(function (r) { sh.deleteRow(r); });
    });
  }
  return { berhasil: berhasil, gagal: gagal.sort(function (a, b) { return a.baris - b.baris; }) };
}

// ---------- PANTAUAN ADMIN: nomor yang perlu divalidasi & pekerjaan yang baru masuk ----------
/** ID pengumpulan semester ini yang menunggu dikoreksi. Hanya membaca kolom ID s.d. Status agar ringan. */
function antreKoreksi_() {
  var sh = sheet_(SH.kumpul), last = sh.getLastRow(), semester = cfg_().SEMESTER;
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, KOL.status).getValues()
    .filter(function (r) { return r[KOL.id - 1] && String(r[KOL.status - 1]) === 'MENUNGGU' && String(r[KOL.semester - 1]) === semester; })
    .map(function (r) { return String(r[KOL.id - 1]); });
}

/** Admin: nomor yang belum terverifikasi beserta kodenya (terbaru dulu) dan antrean koreksi. Dicek admin berkala. */
function apiAdminCekWABaru(d, tok) {
  admin_(tok);
  var sh = kodeSheet_(), last = sh.getLastRow(), out = [];
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 7).getDisplayValues().forEach(function (r) {
      if (!r[0] || !r[4]) return;
      out.push({ kelas: norm_(r[0]), absen: parseInt(r[1], 10), nama: r[2], wa62: String(r[3]), wa: tampilWA_(String(r[3])),
                 kode: String(r[4]), waktu: String(r[5]), oto: r[6] === 'otomatis' });
    });
  }
  out.sort(function (a, b) { return a.waktu < b.waktu ? 1 : -1; });
  return { sekarang: now_(), perlu: out, antre: antreKoreksi_() };
}


// ================================================================
// PENGINGAT OTOMATIS LEWAT FONNTE
// Token Fonnte diisi guru di admin (tab Pengaturan) dan disimpan di Script Properties
// dengan nama FONNTE_TOKEN — tidak di spreadsheet dan tidak pernah di file ini.
// Pesan dikirim dari nomor WA guru yang terhubung di Fonnte, bertahap dengan jeda acak.
// Setiap pengiriman dicatat di tab "Log WA".
// ================================================================
SH.logWA = 'Log WA';
var FONNTE = {
  url: 'https://api.fonnte.com/send',
  jeda: '10-20',        // detik antar pesan (acak), diatur oleh Fonnte
  maksSekali: 40,       // paling banyak sekali kirim
  jedaUlangJam: 6       // siswa yang sama tidak diingatkan lagi dalam 6 jam
};

function tokenFonnte_() {
  return String(PropertiesService.getScriptProperties().getProperty('FONNTE_TOKEN') || '').trim();
}

function logSheet_() {
  var s = ss_(), sh = s.getSheetByName(SH.logWA);
  if (!sh) {
    sh = s.insertSheet(SH.logWA);
    sh.getRange(1, 1, 1, 9).setValues([['Waktu', 'Kelas', 'Absen', 'Nama', 'No WA', 'Remidi', 'Status', 'Keterangan', 'ID Fonnte']]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** { 'VII A|5': 'yyyy-MM-dd HH:mm:ss' } pengiriman berhasil terakhir dalam jedaUlangJam terakhir. */
function baruDiingatkan_() {
  var sh = logSheet_(), last = sh.getLastRow(), o = {};
  if (last < 2) return o;
  var batas = Utilities.formatDate(new Date(Date.now() - FONNTE.jedaUlangJam * 3600 * 1000), TZ, 'yyyy-MM-dd HH:mm:ss');
  sh.getRange(2, 1, last - 1, 7).getDisplayValues().forEach(function (r) {
    if (r[6] !== 'TERKIRIM' || String(r[0]) < batas) return;
    var key = norm_(r[1]) + '|' + parseInt(r[2], 10);
    if (!o[key] || o[key] < r[0]) o[key] = String(r[0]);
  });
  return o;
}

/** Admin: apakah token Fonnte sudah dipasang + siapa yang baru diingatkan (untuk pratinjau). */
function apiAdminStatusFonnte(d, tok) {
  admin_(tok);
  var t = tokenFonnte_();
  return { aktif: !!t, ujung: t ? t.slice(-4) : '', kodeOtomatis: !!kodeOtomatis_(), kodeHariIni: hitungKode_().total, kodeMaks: KODE_OTO.perHari, baru: baruDiingatkan_(), maks: FONNTE.maksSekali, jedaJam: FONNTE.jedaUlangJam, sekarang: now_() };
}

/**
 * Admin: kirim pengingat otomatis lewat Fonnte.
 * d.pesan: [{ kelas, absen, pesan, remidi }] — satu pesan per siswa (sudah digabung di halaman admin).
 * Nomor diambil dari SSO (bukan dari halaman), hanya nomor yang sudah terverifikasi.
 */
function apiAdminKirimWA(d, tok) {
  admin_(tok);
  var token = tokenFonnte_();
  if (!token) throw new Error('Token Fonnte belum dipasang. Isi di admin, tab Pengaturan.');
  var items = (d.pesan || []).filter(function (x) { return x && x.kelas && x.pesan; });
  if (!items.length) throw new Error('Tidak ada pesan untuk dikirim.');
  if (items.length > FONNTE.maksSekali) throw new Error('Paling banyak ' + FONNTE.maksSekali + ' siswa sekali kirim.');

  var peta = {};
  sso_().forEach(function (s) { peta[s.kelasSSO + '|' + s.absen] = s; });
  var baru = baruDiingatkan_();
  var kirim = [], dilewati = [], sudah = {};
  items.forEach(function (it) {
    var kelas = norm_(it.kelas), absen = parseInt(it.absen, 10), key = kelas + '|' + absen;
    var s = peta[kelasSSO_(kelas) + '|' + absen];
    var lewat = function (alasan) { dilewati.push({ kelas: kelas, absen: absen, nama: s ? s.nama : '', alasan: alasan }); };
    if (sudah[key]) return lewat('dobel dalam daftar');
    sudah[key] = true;
    if (!s) return lewat('tidak ada di SSO');
    if (!s.wa) return lewat('belum ada nomor');
    if (!s.waVerif) return lewat('nomor belum terverifikasi');
    if (baru[key]) return lewat('sudah diingatkan ' + baru[key].slice(11, 16));
    var pesan = String(it.pesan).slice(0, 3000);
    kirim.push({ kelas: kelas, absen: absen, nama: s.nama, wa: s.wa, pesan: pesan, remidi: String(it.remidi || '').slice(0, 300) });
  });

  var hasil = { terkirim: [], dilewati: dilewati, gagal: '' };
  if (!kirim.length) return hasil;

  var data = kirim.map(function (k, i) {
    return { target: k.wa, message: k.pesan, delay: i === 0 ? '0' : FONNTE.jeda, countryCode: '0' };
  });
  var body = kirimFonnte_(token, { data: JSON.stringify(data) });
  var ok = body.status === true || body.Status === true;
  var ids = [].concat(body.id || []);
  var waktu = now_();
  var baris = kirim.map(function (k, i) {
    return [waktu, k.kelas, String(k.absen), k.nama, k.wa, k.remidi, ok ? 'TERKIRIM' : 'GAGAL',
            ok ? String(body.detail || '') : String(body.reason || 'gagal'), ok ? String(ids[i] || '') : ''];
  });
  lock_(function () {
    var sh = logSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, baris.length, 9).setNumberFormat('@').setValues(baris);
  });
  if (!ok) { hasil.gagal = String(body.reason || 'Fonnte menolak permintaan'); return hasil; }
  hasil.terkirim = kirim.map(function (k) { return { kelas: k.kelas, absen: k.absen, nama: k.nama }; });
  hasil.perkiraanMenit = Math.ceil(kirim.length * 15 / 60);
  return hasil;
}

/** Kirim ke Fonnte; selalu mengembalikan objek { status, reason?, ... } (tidak melempar galat). */
function kirimFonnte_(token, payload) {
  try {
    var res = UrlFetchApp.fetch(FONNTE.url, { method: 'post', headers: { Authorization: token }, payload: payload, muteHttpExceptions: true });
    try { return JSON.parse(res.getContentText()); }
    catch (e) { return { status: false, reason: 'balasan Fonnte tidak terbaca (HTTP ' + res.getResponseCode() + ')' }; }
  } catch (e) {
    var m = String(e.message || e);
    if (/permission|izin|UrlFetchApp|authoriz/i.test(m)) {
      return { status: false, reason: 'skrip belum diberi izin menghubungi Fonnte. Buka Apps Script, pilih fungsi tesFonnte, klik Jalankan, lalu izinkan' };
    }
    return { status: false, reason: 'tidak bisa menghubungi Fonnte: ' + m };
  }
}

/** Admin: simpan atau hapus token Fonnte (disimpan di Script Properties, tidak pernah dikirim balik utuh). */
function apiAdminSimpanFonnte(d, tok) {
  admin_(tok);
  var props = PropertiesService.getScriptProperties();
  if (d.hapus) { props.deleteProperty('FONNTE_TOKEN'); return { aktif: false, ujung: '' }; }
  var t = String(d.token || '').trim();
  if (t.length < 8 || /\s/.test(t)) throw new Error('Token tidak valid. Salin token dari menu Device di dasbor Fonnte.');
  props.setProperty('FONNTE_TOKEN', t);
  return { aktif: true, ujung: t.slice(-4) };
}

/** Admin: simpan isi pesan pengingat buatan guru (kosong = kembali ke pesan bawaan). Disimpan di Script Properties. */
function apiAdminSimpanTemplate(d, tok) {
  admin_(tok);
  var t = String(d.teks || '').replace(/\r\n/g, '\n').trim();
  var props = PropertiesService.getScriptProperties();
  if (!t) { props.deleteProperty('TEMPLATE_WA'); return { teks: '' }; }
  if (t.length > 2000) throw new Error('Pesan terlalu panjang (maks. 2000 karakter).');
  props.setProperty('TEMPLATE_WA', t);
  return { teks: t };
}

/** Admin: kirim pesan uji ke nomor WA_GURU di Pengaturan. */
function apiAdminTesFonnte(d, tok) {
  admin_(tok);
  var token = tokenFonnte_();
  if (!token) throw new Error('Token Fonnte belum dipasang.');
  var tujuan = bacaWA_(cfg_().WA_GURU);
  if (!tujuan) throw new Error('Isi dulu "Nomor WA guru" di kartu Pengaturan aplikasi, lalu simpan.');
  var body = kirimFonnte_(token, { target: tujuan, message: 'Tes Portal Remidi: Fonnte sudah tersambung. (' + now_() + ')', countryCode: '0' });
  if (!(body.status === true || body.Status === true)) throw new Error('Fonnte menolak: ' + (body.reason || 'tanpa alasan'));
  return { tujuan: tampilWA_(tujuan), detail: String(body.detail || '') };
}

/**
 * Opsional dari editor Apps Script: kirim pesan uji ke WA_GURU (sekaligus memberi izin skrip menghubungi Fonnte).
 */
function tesFonnte() {
  var token = tokenFonnte_();
  if (!token) throw new Error('Token Fonnte belum diisi di admin (tab Pengaturan).');
  var tujuan = bacaWA_(cfg_().WA_GURU);
  if (!tujuan) throw new Error('Isi WA_GURU di tab Pengaturan dengan nomor tujuan pesan uji.');
  var res = UrlFetchApp.fetch(FONNTE.url, {
    method: 'post', headers: { Authorization: token },
    payload: { target: tujuan, message: 'Tes Portal Remidi: Fonnte sudah tersambung.', countryCode: '0' }, muteHttpExceptions: true
  });
  Logger.log(res.getContentText());
}
/** Jalankan sekali dari editor bila diminta izin: hanya memberi izin skrip menghubungi layanan luar, tanpa mengirim pesan. */
function beriIzinFonnte() {
  UrlFetchApp.fetch('https://api.fonnte.com', { muteHttpExceptions: true });
  Logger.log('Izin sudah diberikan.');
}
