# Tugas 01 — Perbaiki dokumentasi status Android DEV

**Pelaksana:** Alexandra. **Prasyarat:** clone repository dan Node/Git untuk pekerjaan web sudah tersedia. **Branch:** `dokumentasi/status-android-dev-alexandra`.

## Mengapa perlu diperbaiki?

`DEV-ANDROID.md` masih mengatakan APK DEV belum dibangun. Bukti pengelola tanggal 4 Desember 2026 mencatat `assembleDebug` dan `lintDebug` pada checkout DEV berhasil. Ini tidak berarti APK sudah dipasang atau halaman kerja HP sudah bisa digunakan: alamat web DEV masih penanda `.invalid`.

Tujuan tugas adalah memperbaiki informasi yang membingungkan pengembang, tanpa mengubah aplikasi.

## Langkah di VS Code

1. Ikuti langkah pembaruan `main` dan pembuatan branch pada [daftar tugas](../../TUGAS-ANAK-MAGANG.md). Jangan mengulang clone.
2. Tekan Ctrl+P, ketik `DEV-ANDROID.md`, lalu buka berkas di akar repository.
3. Ganti penjelasan lama dengan susunan: identitas APK; status yang sudah terbukti; yang belum siap; cara build; batas pengujian.
4. Gunakan fakta berikut sebagai dasar, lalu tulis dengan bahasa sendiri yang jelas:

| Bagian | Fakta yang boleh dicatat |
|---|---|
| Identitas | `id.gdap.woabsensi.dev`, label GDAP DEV |
| Sumber | Java/Kotlin dan Gradle Wrapper sudah disertakan |
| Bukti build | Pengelola berhasil build dan lint DEV pada 4 Desember 2026 |
| URL web HP | Masih `https://gdap-team-development.invalid/`; belum dapat dipakai membuka aplikasi |
| API | Mengarah ke Supabase DEV, bukan utama |
| Firebase | Opsional untuk kompilasi; tanpa konfigurasi DEV, push belum dapat diuji |
| Media | Provider DEV belum siap pada pemeriksaan 5 Desember 2026 |
| Uji HP | Tidak ada bukti uji APK DEV fisik pada checkpoint audit tersebut |

5. Bedakan **bukti historis pengelola** dari **uji yang Anda lakukan sendiri**. Jangan menulis bahwa Anda menjalankan build Android jika belum menjalankannya.
6. Buat `docs/status-dev.md` berisi tabel serupa dengan kolom tanggal bukti, sumber bukti, status, dan langkah berikutnya. Tuliskan bahwa status diperbarui manual ketika ada bukti baru.
7. Tautkan status tersebut dari `DEV-ANDROID.md`. Hindari mengganti laporan audit historis; laporan itu merekam keadaan saat diperiksa.
8. Simpan Ctrl+S. Gunakan tab Preview Markdown VS Code untuk memeriksa tabel/tautan.

Tidak perlu membuat konfigurasi Firebase, URL palsu, APK, atau menjalankan migrasi untuk tugas ini.

## Memeriksa perubahan

Dari terminal akar repository:

```powershell
git diff --check
git --no-pager diff -- DEV-ANDROID.md
git status
```

Periksa juga isi `docs/status-dev.md`, karena berkas baru belum muncul dalam diff biasa sebelum dilacak. Klik tautan pada preview. Untuk perubahan dokumen saja, verifikasi isi dan tautan cukup; tidak perlu mengklaim menjalankan build Android. CI repository tetap akan memeriksa commit saat dikirim.

## Simpan dan kirim

```powershell
git add DEV-ANDROID.md docs/status-dev.md
git --no-pager diff --cached
git commit -m "Perjelas status build dan pengujian APK DEV"
git push -u origin dokumentasi/status-android-dev-alexandra
```

Buat PR dengan base `main`, jelaskan informasi yang dibetulkan, dan isi [format laporan](LAPORAN-TUGAS.md). Jangan menekan merge sendiri.

## Kriteria selesai

- Tidak ada klaim lama yang bertentangan bahwa APK belum pernah dibangun.
- Build/lint, kesiapan URL/provider, pemasangan dan uji fisik dibedakan.
- Tidak ada klaim pengujian pribadi yang belum dilakukan.
- Tautan dokumen berfungsi dan diff hanya memuat tugas ini.
- PR dikirim untuk review. Lampirkan screenshot preview dokumen tanpa data pelanggan.
