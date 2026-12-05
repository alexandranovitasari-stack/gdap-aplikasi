# Tugas 03 — Web DEV HTTPS dan pengujian login APK

**Pelaksana persiapan:** Alexandra. **Pengelola hosting/akses:** Hendrik. **Branch kode:** `fitur/web-dev-https-alexandra`.

## Kondisi awal dan tujuan

Preview `localhost:4174` berjalan di laptop sendiri. APK DEV masih menunjuk `https://gdap-team-development.invalid/`, sehingga build bisa lulus tetapi halaman kerja HP belum tersedia. Tujuannya adalah alamat web DEV dengan HTTPS valid, API tetap project DEV, dan uji login APK yang dicatat secara nyata.

Pekerjaan dibagi dua tahap. **Tahap A bisa dikerjakan sekarang tanpa akses hosting. Tahap B menunggu URL/akses DEV dari pengelola.** Jangan mengganti ke alamat utama supaya sekadar bisa login.

## Tahap A — Siapkan sumber dan paket hosting

1. Ambil main terbaru pada folder kerja bersih dan buat branch:

   ```powershell
   git switch main
   git pull --ff-only origin main
   git switch -c fitur/web-dev-https-alexandra
   npm.cmd run build
   ```

2. Baca `dev/build.mjs` dan `dev/check-environment.mjs`. Hasil frontend berada di `migration/supabase/site/dist`. **Hanya direktori frontend ini** yang menjadi calon muatan hosting, bukan seluruh repository, `functions`, ekspor, atau konfigurasi privat.
3. Buka hasil `site/dist/config.js`. Pastikan RPC mengarah ke `ynfqolxzidbjvrujkbda.supabase.co`, environment `staging`, dan indikator DEV tetap tampil. Tidak perlu mengubah file generated ini secara manual.
4. Buat `docs/rencana-hosting-dev.md` yang mencatat: sumber commit; folder hasil build; target API DEV; origin/URL menunggu pengelola; langkah login browser; langkah fallback saat hosting gagal. Jangan mencantumkan token.
5. Buat daftar verifikasi berkas hosting: tidak ada database/password/foto pelanggan, `google-services.json`, keystore, atau sumber server. Source map/berkas tambahan ditinjau sebelum disertakan, bukan diunggah seluruhnya tanpa pemeriksaan.
6. Jalankan tes yang relevan untuk perubahan kode dan periksa diff. Jika baru menulis rencana, verifikasi dokumen dan tautan cukup; laporkan bahwa deployment belum dilakukan.
7. Kirim PR rencana atau patch konfigurasi nonrahasia. Muatan build dan kredensial tidak masuk commit. Jangan melakukan deploy atau membeli layanan sebagai bagian tugas persiapan ini.

## Tahap B — Setelah pengelola menyediakan hosting DEV

Pengelola memilih layanan hosting dan memberikan URL HTTPS DEV yang valid. Pengelola menerapkan frontend yang ditinjau, menyelaraskan daftar origin pada layanan DEV yang memerlukannya, dan memastikan akses data tetap melalui login. Jangan membuka CORS ke semua origin untuk menutup error.

Alexandra kemudian:

1. Buka URL dari pengelola pada browser laptop dan HP. Pastikan sertifikat valid, label DEV terlihat, login/logout berfungsi, dan API tetap DEV. Jika ada error origin, catat endpoint, origin dan status HTTP tanpa token.
2. Minta URL ditulis pada dokumen konfigurasi nonrahasia yang disetujui; jangan menganggap nama contoh sebagai domain yang sudah dibuat.
3. Dari terminal folder `migration/supabase/android`, ambil URL secara interaktif:

   ```powershell
   $gdapDevWebUrl = Read-Host "Tempel URL HTTPS DEV yang diberikan pengelola, lalu Enter"
   ```

   Setelah prompt muncul, tempel URL asli dan tekan Enter. Jangan mengetik teks pertanyaannya sebagai URL. Periksa nilainya:

   ```powershell
   $gdapDevWebUrl
   ```

4. Setelah URL asli ditinjau dan dipastikan DEV:

   ```powershell
   .\gradlew.bat assembleDebug lintDebug "-PwoWebUrl=$gdapDevWebUrl" --max-workers=1
   ```

   Contoh ini tidak otomatis memvalidasi kepemilikan host. Hentikan bila URL masih `.invalid`, HTTP biasa atau mengarah ke utama. JDK/SDK disiapkan sesuai tutorial lengkap.

5. Periksa `app/build/outputs/apk/debug/output-metadata.json`: applicationId harus `id.gdap.woabsensi.dev`. Pilih APK universal. Instal sebagai GDAP DEV sesuai arahan pengelola; jangan menghapus aplikasi utama atau mengubah application ID agar dapat menimpanya.
6. Login memakai akun DEV, buka Pusat Komunikasi, lalu logout/login ulang. Untuk pengujian simpan data, gunakan hanya tugas/fixture berlabel UJI yang ditentukan pengelola.

## Laporan wajib dan batas selesai

Catat URL, commit, versi APK, model/versi Android, tanggal, akun uji tanpa password, langkah login dan hasil. Screenshot tidak memuat data pelanggan, token, atau QR login. Bedakan:

- **Tahap A selesai:** paket/rencana siap, belum ada hosting.
- **Browser selesai:** URL HTTPS berfungsi di browser, APK belum diuji.
- **Uji APK selesai:** APK yang diperiksa memakai URL itu dan login berhasil di perangkat yang disebutkan.

Jangan menyimpulkan audio, push, GPS atau ketahanan draft berhasil hanya karena login berhasil. Itu pengujian terpisah. Jika hosting belum tersedia, laporkan tahap A dan prasyarat yang ditunggu.
