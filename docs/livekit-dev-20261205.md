# LiveKit DEV: koneksi provider terverifikasi

Tanggal: 5 Desember 2026.

Pembaruan lanjutan: [Telepon Tim, Voice Room dan Direktori Rekan DEV](communication-dev-parity-20261205.md) sudah diaktifkan dan diuji pada API. Bagian status media nonaktif di bawah adalah checkpoint sebelum aktivasi tersebut; bukan status runtime terbaru. Push/Walkie dan uji fisik tetap terpisah.

- Project LiveKit: `gdap-team-dev` / `p_249iwgxh0bu`.
- URL: `wss://gdap-team-dev-enwiygsx.livekit.cloud`.
- Supabase DEV: `ynfqolxzidbjvrujkbda`.
- Region data observability: United States. Agent observability dinonaktifkan.
- Kuota gratis LiveKit dibagi antarproject menurut tampilan pembuatan project; tidak ada upgrade/pembayaran dilakukan.

## Yang telah dilakukan

Kredensial disimpan melalui API konfigurasi Administrator ke Vault DEV, bukan Git. Verifikasi server `ListRooms` berhasil (`verificationCode=ok`). Fungsi konfigurasi tetap memerlukan service role dan sesi Administrator; anon tidak memiliki izin eksekusi. Tidak ada nama ruang atau token LiveKit dalam laporan publik.

Backend `gdap-compatible` release 4 hanya mengubah dua modul host verifier/media dari snapshot release 3. Migrasi konfigurasi mengikat alamat dan project ID DEV tanpa mengubah otorisasi. Source Android dan gateway kandidat diselaraskan ke host yang sama. 355 tes tim, 3 tes sumber Android dan build web lulus.

## Batas: belum aktivasi audio

`providerVerified=true` tidak berarti media sudah aktif. `voice_media_ready=false`; flags signalling/media/native audio/incoming push tetap nonaktif. Gateway ruangan live masih release 2 dengan handler lama; perubahan host pada source kandidatnya belum dideploy. Floor protocol v2, provider revocation, worker cleanup dan uji dua perangkat memerlukan tahap tersendiri sebelum mengaktifkan Walkie. Tidak ada rilis frontend baru atau APK baru yang dipublikasikan dari perubahan ini.

Firebase DEV `gdap-team-dev` sudah dibuat pada paket Spark yang menampilkan $0/bulan. Android `id.gdap.woabsensi.dev` terdaftar dan konfigurasi Android diunduh serta dipasang lokal pada checkout pemilik (diabaikan Git). Gemini dan Analytics tidak diaktifkan saat pembuatan. Sender release 1 sudah disiapkan dan lolos OAuth serta FCM validate-only; lihat [status sender](firebase-sender-dev-20261205.md). Pengiriman nyata/perangkat dan konfigurasi browser push belum diuji. Push DEV tetap nonaktif. Jangan memakai Firebase, service account atau secret utama sebagai pengganti. Aplikasi utama tidak diubah.

## Alexa mengerjakan apa sekarang?

Lanjutkan tugas #18/PR #17: uji login, dashboard, pencarian/detail dan logout pada browser serta APK DEV. Jangan menulis audio, video, push atau Walkie lulus hanya karena provider telah diverifikasi. Perubahan host Android membutuhkan build baru dari commit yang disetujui; CI build/lint dan pemasangan fisik adalah bukti terpisah.

## Tahap pengelola berikutnya

1. Tinjau PR binding host dan hasil CI Android.
2. Lanjutkan project Firebase DEV yang sudah dibuat: siapkan sender khusus DEV dengan konfirmasi akses, integrasikan konfigurasi backend/web dan uji pengiriman hanya pada akun/perangkat DEV. Registrasi dan unduhan config bukan bukti push berhasil. Jangan membuat project duplikat.
3. Tinjau/deploy gateway ruangan kandidat, migrasi floor v2 dan cleanup terotorisasi; uji revokasi sebelum membuka giliran berikutnya.
4. Aktifkan media secara bertahap untuk dua akun/perangkat DEV yang disepakati dan catat uji suara/video nyata.

## Pembatalan

Nonaktifkan flags media (saat ini sudah nonaktif). Redeploy snapshot backend release 3 yang disimpan pengelola di luar Git jika perlu. Jangan mengembalikan kredensial utama ke DEV. Revert source host melalui PR; kredensial tidak dipulihkan dengan revert kode. Pengelola dapat mencabut kunci DEV melalui proses terpisah bila diperlukan.
