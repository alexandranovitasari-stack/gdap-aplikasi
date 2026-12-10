# Validasi dan sinkronisasi GDAP DEV — 10 Desember 2026

Tayangan DEV aktif: https://gdap-dev-web.hendrik-nurdiansah5.workers.dev. Sumber tayangan adalah branch `dev` repository privat ini; database ynfqolxzidbjvrujkbda dan paket Android id.gdap.woabsensi.dev. Alamat ChatGPT Sites lama mengembalikan HTTP 404 saat pemeriksaan. Jangan memakai URL lama untuk membandingkan fitur.

## Yang diperiksa dan diperbaiki

- Pekerjaan Alexa diperiksa dari dev 9ddcb2ed67729abad827ff97a575e5d5ffc4c8d6. Main d583818 mempunyai perubahan tersendiri; tidak ditimpa atau di-force-push. PR #21 ke main tetap terpisah dari publikasi branch dev. Kedua riwayat dipertahankan.
- Empat migrasi Alexa terbaru untuk grant sandi native, masa tayang/lonceng pengumuman, status rekan, dan masa tayang selamanya diterapkan hanya pada DEV. Ada rekonsiliasi pencatatan migrasi expiry setelah DDL terpasang tetapi pencatatan versinya bertabrakan; struktur dan fungsi lengkap diverifikasi sebelum riwayat dicatat. Tidak mengulang DDL pada data yang sudah berubah.
- Ditemukan kesalahan boolean dibanding teks pada pemeriksaan sandi panjang. Migrasi koreksi 20261210090431 memperbaiki verifikasi dan pengulangan permintaan pembuatan ruang, tanpa mengubah hash sandi yang sudah tersimpan.
- Tampilan privat ruangan kini mengenali sesi WebView anak yang sah dari Android pemilik sesi ruangan. Pembacaan tidak dibuka ke semua sesi/perangkat atau akun lain. Koreksi 20261210090604.
- Tes pengumuman diperbaiki untuk melayani permintaan penghitung menu yang baru, bukan menganggap urutan permintaan lama. Fixture masa kedaluwarsa, request ID penghapusan, dan cleanup sintetis dipisahkan dari pengujian lain. Tidak menghapus tes atau melewati validasi.
- Test runner mendapat batas 30 detik per tes agar respons fixture yang hilang menghasilkan kegagalan jelas, bukan CI menggantung.
- Publikasi/checkout berikutnya menemukan gitlink gdap-workspace yang tidak mempunyai .gitmodules. Pencatatan salinan repository bersarang ini dikeluarkan dari index Git dan diabaikan; folder lokal serta commit historis tidak dihapus. Ini memperbaiki kegagalan checkout Android dan kemungkinan jalur checkout hosting, tanpa menonaktifkan pemeriksaan.
- Build web menghasilkan gdap-build.json berisi commit sumber dan target DEV, tanpa data pengguna/token. File hasil build ini tidak masuk Git. Cocokkan sourceCommit dengan commit branch dev setelah Cloudflare selesai membangun.
- APK DEV dibangun ulang menjadi 0.9.23-supabase-dev (37) agar perubahan sumber native Alexa tidak dipasarkan sebagai APK lama 0.9.22. Konfigurasi Firebase gdap-team-dev; paket utama tidak diganti. CI Android sekarang juga berjalan pada push relevan ke dev.

## Bukti pemeriksaan

- 410 tes aplikasi lulus pada pemeriksaan sebelum publikasi; tes artefak APK diulang setelah metadata 0.9.23 dibuat.
- 6 pemeriksaan sumber Android lulus; pengujian race/interupsi Walkie serta 41 pemeriksaan otorisasi native JVM lulus.
- assembleDebug dan lintDebug berhasil. Lint melaporkan 0 error, 42 warning; warning bukan bukti lulus perangkat nyata.
- SQL komunitas: PASS 32 pemeriksaan. Kasus sandi juga memeriksa sandi salah, sandi panjang, replay pembuatan, dan handoff ke sesi native. SQL pengumuman: lonceng harian, kedaluwarsa, izin, revisi, penarikan, penghapusan dan replay guard lulus. Seluruh fixture SQL di-rollback.
- API DEV nyata dengan dua akun uji: login Android/anak WebView, preview privat, sandi salah ditolak, grant sandi dipakai native, pembacaan detail/chat, leave/close, konteks pengumuman dan status rekan lulus. Sesi uji di-logout dan ruang sintetis ditutup; tidak menyalakan media atau mengirim pengumuman ke karyawan.
- Advisor keamanan: hanya INFO tabel privat dengan RLS tanpa policy langsung. Tidak memberikan akses tabel privat ke klien untuk menghilangkan INFO tersebut.

## Cara Alexa dan Hendrik memakai versi sama

1. Simpan/commit pekerjaan sendiri; jangan reset --hard atau menimpa folder.
2. Jalankan git fetch origin. Lanjutkan pekerjaan dari origin/dev atau gabungkan dev ke branch tugas sendiri dengan menyelesaikan konflik secara sadar. Main bukan sumber deploy Cloudflare saat ini.
3. Jalankan npm.cmd run build, npm.cmd test dan npm.cmd run test:android-source. Preview lokal memakai backend DEV yang sama, tetapi file tampilannya berasal dari hasil build laptop itu.
4. Setelah commit masuk dev, tunggu deployment Cloudflare selesai. Periksa /gdap-build.json; sourceCommit harus sama dengan commit dev yang dituju. Refresh halaman browser/APK DEV. Untuk perubahan native gunakan APK 0.9.23 atau yang lebih baru dan periksa nomor versinya.
5. Uji dua akun pada kanal/ruang yang disepakati. Catat model perangkat, Android/browser, versi APK dan waktu WIB. Jangan menyertakan password, token, rekaman pribadi atau data pelanggan pada laporan GitHub.

Uji suara/video dua perangkat, latar belakang, kunci layar dan notifikasi nyata belum dilakukan dalam audit ini. GDAP utama tidak diubah; penerapannya tetap memerlukan persetujuan Hendrik. Rollback DEV menggunakan revert commit dan deployment terdahulu yang sesuai; jangan menyalin seluruh database DEV ke utama atau menghapus tabel/grant aktif secara membabi buta.
