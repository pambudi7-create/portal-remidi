# Portal Remidi Matematika

Aplikasi remidi untuk siswa: login dengan akun SSO, melihat asesmen yang belum tuntas, mengerjakan soal pilihan ganda, dan mengunggah foto pekerjaan di buku. Guru memverifikasi foto dan mengekspor rekap ke Excel.

- **Tampilan** (folder ini): GitHub Pages. `index.html` untuk siswa, `admin.html` untuk guru.
- **Backend**: Google Apps Script yang menempel di spreadsheet *Database Remidi* (`backend/Code.gs`).
- **Data**: spreadsheet *Database Remidi*. Database SSO hanya dibaca.

## Memasang backend (sekali saja)

1. Buka spreadsheet **Database Remidi** dengan akun pemilik folder *PORTAL REMIDI 2.0*.
2. Menu **Ekstensi → Apps Script**. Hapus isi `Code.gs`, tempel seluruh isi `backend/Code.gs`, lalu simpan.
3. Di kiri, buka **Setelan proyek** (ikon gerigi), ubah **Zona waktu** ke `(GMT+07:00) Jakarta`.
4. Kembali ke editor, pilih fungsi **cekKoneksi** di bilah atas, tekan **Jalankan**, lalu berikan izin (Lanjutan → Buka proyek → Izinkan). Log harus menampilkan `OK. Database SSO terbaca ...`.
5. **Terapkan → Deployment baru** → jenis **Aplikasi web**:
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
6. Salin **URL aplikasi web** (berakhiran `/exec`) dan tempel ke `config.js`.

### Saat mengubah `Code.gs` lagi

**Terapkan → Kelola deployment → ikon pensil → Versi: Versi baru → Terapkan.** Dengan cara ini URL tetap sama, jadi `config.js` tidak perlu diubah.

## Struktur spreadsheet Database Remidi

| Tab | Isi |
|---|---|
| Pengaturan | Semester, KKTP, nomor WA, daftar kelas, ID database SSO dan folder, hash sandi admin |
| Asesmen | Daftar asesmen per jenjang dan tanggal tutup |
| Nilai VII / Nilai VIII | Nilai asli. Nama kolom = nama asesmen. Kolom kosong = asesmen belum tampil ke siswa |
| Soal | Soal per asesmen (diisi lewat editor di halaman admin) |
| Pengumpulan | Setiap percobaan remidi: jawaban, nilai PG, status, link foto |
| Buka Khusus | Siswa yang boleh mengerjakan setelah tanggal tutup |
| Rekap | Diperbarui otomatis setiap verifikasi (atau menu *Portal Remidi → Perbarui sheet Rekap*) |

Status pengumpulan: `DRAF` (sedang mengunggah foto), `BELUM_TUNTAS` (nilai PG di bawah KKTP), `MENUNGGU` (lulus, menunggu verifikasi), `DISETUJUI` (nilai akhir = KKTP), `DITOLAK` (foto perlu diunggah ulang).

## Semester berikutnya

1. Halaman admin → **Pengaturan** → ganti *Semester aktif* (misal `2026/2027 Genap`).
2. Kosongkan/ganti kolom nilai di tab *Nilai VII* dan *Nilai VIII* (duplikat dulu tab lama bila ingin arsip).
3. Ubah daftar asesmen di tab *Asesmen* bila berbeda, lalu impor nilai baru.

Data pengumpulan semester lama tetap tersimpan di tab *Pengumpulan* dengan label semesternya, dan foto tersimpan di folder per semester.
