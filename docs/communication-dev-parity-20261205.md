# Telepon Tim, Voice Room dan Direktori Rekan DEV

Status 5 Desember 2026 setelah penyiapan provider pada PR #19.

## Hasil perbandingan

Source Telepon Tim/Direktori Rekan sama dengan sumber aktif GDAP utama. Source Voice Room berbeda pada ID paket yang memang harus DEV. Empat aset JS/CSS komunikasi pada web DEV terbit cocok hash dengan sumber DEV saat diperiksa. Penyebab fitur tidak tersedia adalah flags layanan DEV yang nonaktif dan gateway ruang live yang masih memakai host contoh.

## Perbaikan yang diterapkan pada DEV

- Signalling, media dan audio native Telepon Tim diaktifkan untuk akun aktif DEV, dengan LiveKit `gdap-team-dev-enwiygsx.livekit.cloud` yang sudah diverifikasi.
- Direktori tetap memakai daftar rekan yang diotorisasi server. Akun uji melihat 19 rekan; status “dapat dihubungi” tidak berarti online.
- Gateway Voice Room release 3 memakai host DEV dan dukungan kursi langsung, chat serta grant kamera bagi peserta di kursi. Walkie tetap nonaktif.
- Cleanup panggilan/ruangan diaktifkan pada dua cron DEV setelah endpointnya diperiksa hanya menunjuk DEV. Cron push/incoming-call tetap nonaktif.
- `incomingPushEnabled=false` dan push otomatis tetap false: ini belum membuktikan nada dering/notifikasi saat aplikasi ditutup atau HP terkunci.

Konfigurasi pengelola yang dapat ditinjau: [enable-communication.sql](../dev/enable-communication.sql). Script menolak provider selain project LiveKit DEV yang telah diverifikasi dan menolak endpoint cleanup utama. Bukan migrasi data atau script yang dijalankan otomatis oleh Alexa.

## Pengujian nyata API menggunakan dua akun DEV

- Daftar rekan dan flags siap: lulus.
- Mulai panggilan → terima → grant audio untuk kedua sesi → akhiri: lulus.
- List/buat ruang 20 kursi → gabung pendengar → pilih kursi → gabung ulang dengan grant microphone/kamera → turun → gabung ulang sebagai pendengar: lulus.
- Heartbeat, kirim chat, keluar dan tutup ruang uji: lulus.
- Sesi uji di-logout dan panggilan/ruang uji ditutup. Tidak ada microphone/camera perangkat yang dinyalakan oleh pengujian ini.

Keberhasilan API/grant bukan bukti suara atau video dua perangkat tersambung. Uji HP ditunda atas permintaan pemilik. Pengujian ulang di HP/browser nanti harus memeriksa izin mikrofon, pemutaran suara, kamera, background, perpindahan kursi dan akhir panggilan. Pakai APK DEV dengan host/provider DEV; jangan mengganti ID paket atau credential ke aplikasi utama.

## Pengujian Alexa sekarang

Muat ulang web HTTPS DEV, login dengan akun DEV, buka Pusat Komunikasi lalu Periksa telepon/Muat ruang. Direktori dan tombol Telepon/Buat ruang seharusnya tersedia. Laporkan langkah serta pesan error persis jika tidak muncul. Jangan menguji panggilan ke akun lain tanpa koordinasi; gunakan dua akun DEV uji yang disepakati. Jangan mengaktifkan Walkie/push sendiri.

## Pembatalan oleh pengelola

Pada DEV saja: set flags signalling/media/nativeAudio kembali false pada konfigurasi voice_calls, lalu hentikan akses baru dan bersihkan sesi uji. Nonaktifkan dua cron cleanup setelah pekerjaan cleanup selesai bila diperlukan. Gateway room release 2 disimpan pengelola di luar Git sebagai snapshot pemulihan. Tidak ada perubahan pada GDAP utama atau salinan data jaringan bisnis.
