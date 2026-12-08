# Web DEV HTTPS — hasil penerapan 5 Desember 2026

> Arsip ChatGPT Sites, bukan hosting aktif. Untuk Cloudflare lihat [panduan deploy DEV](tugas-magang/PANDUAN-TAYANG-GDAP-DEV.md).

**URL lama:** https://gdap-dev-team.movingdrum16.chatgpt.site

Halaman login dapat dibuka lewat tautan sesuai persetujuan pemilik. Data aplikasi tetap memerlukan akun/sesi DEV. Ini Site terpisah dari GDAP utama.

## Identitas yang dipakai

| Bagian | Nilai |
|---|---|
| Site DEV | `appgprj_6b1392598f00819185070bc9baaf5868`, versi 1 |
| Source frontend Site | `9878b2cc6785dc2955c54a83b6f399c766599ed8` |
| Deployment Site | `appgdep_6b139442a530819199fdd803d538547f`, succeeded |
| API/data DEV | Supabase `ynfqolxzidbjvrujkbda` |
| APK DEV | `id.gdap.woabsensi.dev` |
| API kompatibilitas | Edge versi 3; hanya origin DEV dan URL aplikasi diperbarui dari layanan sebelumnya |
| Gateway ruangan | Edge versi 2; **hanya origin diperbarui**, bukan aktivasi protokol floor v2 |

Snapshot sumber Edge sebelum perubahan disimpan di luar Git pada laptop pengelola. Sebelas berkas lain API kompatibilitas dan handler ruangan aktif dipertahankan. Tidak ada migrasi, perubahan business/network snapshot, atau penerapan utama dalam tahap ini. Sumber kandidat gateway v2 di repository tetap memerlukan penerapan/integrasi terpisah sesuai Tugas 04.

## Bukti yang sudah diperiksa

- Halaman HTTPS merespons 200, halaman login dan indikator DEV terlihat di Chrome.
- Enam aset penting cocok dengan hash build lokal: config, transport, modul jaringan, UI pembaruan, metadata APK, dan konfigurasi push.
- Endpoint ekspor contoh tidak disajikan sebagai file publik (404).
- Kedua layanan DEV menerima preflight origin Site DEV; origin asing tidak mendapat akses (403).
- Kedua layanan menolak POST tanpa sesi (401).
- Login akun uji melalui API, baca sesi dan logout berhasil (200). Credential/token tidak disimpan di laporan.
- Build web, 355 tes tim dan 3 tes sumber Android lulus setelah perubahan.

Pemeriksaan tampilan browser hanya sampai halaman login. Uji login API tidak disamakan dengan pengujian seluruh interaksi setelah login pada browser atau HP.

## Pemisahan push dan rilis APK

Konfigurasi browser push DEV dinonaktifkan sampai Firebase DEV disiapkan; kotak notifikasi dalam aplikasi tetap tersedia sesuai akun. Konfigurasi Firebase utama tidak dipakai pada frontend DEV ini.

Metadata unduhan APK DEV menyatakan `available:false`: belum ada rilis APK DEV terverifikasi yang di-host untuk unduhan. UI menampilkan bahwa pembaruan DEV belum diterbitkan, bukan menawarkan berkas dari lingkungan utama. Ini tidak menghalangi build APK sendiri dari sumber.

## Langkah Alexa berikutnya — Tugas 03 tahap B

1. Simpan pekerjaan lokal, ambil `main` terbaru, lalu buat/lanjutkan branch tugas yang sesuai. Jangan mengembalikan stash lama tanpa pemeriksaan.
2. Buka URL DEV di browser laptop, gunakan **akun DEV**, dan catat hasil login/logout serta Pusat Komunikasi. Jika akun uji belum diberikan, minta pengelola menyediakannya melalui jalur privat; jangan kirim password di issue.
3. Android `woWebUrl` sekarang mengarah ke URL DEV ini. Siapkan JDK/SDK, lalu dari `migration/supabase/android`:

   ```powershell
   .\gradlew.bat assembleDebug lintDebug --max-workers=1
   ```

4. Periksa applicationId DEV pada output metadata. Instal sebagai GDAP DEV sesuai koordinasi pengelola, kemudian uji login pada HP. Tidak perlu menghapus APK utama.
5. Catat commit, versi APK, model/versi Android, langkah, hasil dan bukti yang tidak memuat data pelanggan.

**Belum dinyatakan lulus:** instalasi/login APK fisik, audio/Walkie nyata, push DEV, GPS atau ketahanan draft pada build dengan URL baru. Tugas 03 tetap terbuka sampai bukti uji HP yang diminta tersedia. Tugas 04 tetap menunggu provider/gateway floor nyata.

## Membatalkan penerapan

Pengelola dapat membatalkan frontend DEV melalui versi Site yang tersedia; versi 1 ini adalah penerapan awal. Untuk Edge, gunakan snapshot sumber DEV sebelum perubahan dan deploy kembali sebagai versi baru. Jangan mencoba menurunkan nomor versi atau memulihkan database utama. Perubahan konfigurasi di source melalui revert perlu dibedakan dari tindakan pada layanan hosted.
