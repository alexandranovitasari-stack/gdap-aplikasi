# Implementasi Walkie DEV — tahap awal 6 Desember 2026

Mengikuti [rencana sampai siap uji](RENCANA-WALKIE-SIAP-UJI.md). Ini hasil implementasi awal, bukan pernyataan Walkie sudah siap uji end-to-end.

## Yang diubah

- Gateway mengizinkan daftar kanal setelah otorisasi sesi, walaupun grant Walkie belum diaktifkan. Respons membedakan disabled, unavailable dan ready. Tidak menerbitkan token media lewat pembacaan status.
- Buat/gabung/bicara tetap ditolak saat gateway belum aktif. Keluar, menutup kanal sesuai hak, dan melepas giliran tetap tersedia untuk mengakhiri sesi lama.
- Cleanup clock tetap menjalankan revokasi Walkie setelah grant baru dinonaktifkan. Mematikan fitur tidak lagi menghentikan percobaan cleanup Walkie; kegagalan tetap menyisakan fence untuk retry.
- Panel menjelaskan urutan pilih/buat kanal, gabung sebagai pendengar, tahan untuk bicara dan lepas. Keadaan belum aktif tidak lagi menyuruh membuat kanal yang belum dapat dibuat.
- Memperbaiki pemulihan snapshot native sebelum pemuatan halaman pertama. Sebelumnya, sinkronisasi akun pertama bisa menganggap listener native yang dipulihkan sebagai sesi akun lama dan mengirim leave. Snapshot sekarang diselaraskan dengan akun saat ini lebih dahulu.
- Menambahkan indikator sesi native lintas menu dengan tombol kembali ke panel Walkie. Suspend halaman native menghentikan talk dan timer halaman, bukan mengirim leave ke listener yang masih dimiliki service.

## Bukti pemeriksaan

- Build web berhasil; 361 tes aplikasi dan 3 tes sumber Android lulus. Kode native APK belum diubah dalam tahap ini.
- API gateway DEV release 4: login akun uji, daftar Walkie terotorisasi dengan ready=false, create tetap 503, akses tanpa sesi 401, list Voice Room biasa 200 dan logout akun uji. Tidak ada kanal bisnis dibuat atau mikrofon diaktifkan.
- LiveKit Cloud DEV diuji langsung melalui signalling dengan identitas/ruang sintetis tanpa izin publish/subscribe: sambungan awal berhasil, RemoveParticipant dengan revoke_token_ts diakui, token lama yang belum kedaluwarsa ditolak saat rejoin, identitas kontrol tetap dapat masuk, revokasi ulang setelah peserta keluar diakui. Ruang sintetis dihapus setelah pemeriksaan.
- Pemeriksaan LiveKit tersebut membuktikan perilaku revokasi signalling Cloud pada saat uji, bukan penghentian track mikrofon nyata atau pergantian dua pembicara fisik.
- Regresi baru mencakup list saat disabled tetap memerlukan sesi, tidak membuka grant, release/cleanup saat dinonaktifkan, UI layanan belum siap dan restorasi listener native sebelum page load tanpa leave serta indikator lintas menu.

## Inventaris dan temuan berikutnya

| Komponen | Status pada pemeriksaan |
|---|---|
| Backend DEV | ynfqolxzidbjvrujkbda; primary tidak diubah |
| RPC/migrasi v2 | Ada; versi remote 20261203091337 |
| Flag database | enabled=false, protocol=2; tidak diaktifkan pada tahap ini |
| Gateway | Release 4 diterapkan; status/list dan cleanup diperbaiki |
| Native listener | Service sudah memiliki heartbeat dan koneksi sendiri; pemulihan UI diperbaiki |
| Tombol Volume Atas | Ditangani ketika Activity terlihat; bukan tombol global layar terkunci |
| Telepon | Trigger voice_room_call_guard masih menolak panggilan bila peserta memiliki sesi ruang. Prioritas panggilan memerlukan perubahan server dan native yang terkoordinasi |
| Gangguan jaringan native | Masih mengakhiri sesi dan meminta gabung kembali; auto-resume listener belum selesai |
| APK baru | Belum dibangun; kode native belum diubah |
| Uji HP | Ditunda sesuai keputusan pemilik |

## Jalur selanjutnya

1. Selesaikan state siaga/pause/reconnect native dan validasi sesi tanpa bergantung halaman.
2. Ubah lifecycle Walkie dan panggilan bersama: hentikan publisher dan pelepasan floor sebelum memberi mikrofon panggilan; kembali listener setelah panggilan selesai. Jangan sekadar menghapus trigger Voice Room karena itu dapat membuat audio bertumpuk.
3. Tambahkan uji regresi konflik panggilan/ruang dan event audio focus, lalu build APK DEV baru dengan identitas/versi yang jelas.
4. Verifikasi integrasi grant nyata, publish paket uji dan lanjut matriks perangkat sesuai jadwal. Checklist W01–W09 belum ditandai selesai seluruhnya.

Rollback tahap awal: kembalikan perubahan sumber melalui revert dan deploy gateway/web DEV sebelumnya jika diperlukan. Jangan menghapus fence/lease atau mematikan cleanup ketika masih ada publisher. Tidak ada penerapan ke GDAP utama.
