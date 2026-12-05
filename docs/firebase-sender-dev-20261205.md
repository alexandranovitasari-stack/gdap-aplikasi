# Persiapan pengirim Firebase DEV

Project `gdap-team-dev`, Android `id.gdap.woabsensi.dev`.

## Kode kandidat

- Sender hanya menerima service account milik `gdap-team-dev`; credential utama/mismatch ditolak sebelum network request.
- Tautan notifikasi web mengarah ke web HTTPS DEV.
- Entrypoint `gdap-push` diperbaiki agar import modul relatif benar, dan menolak project Supabase selain `ynfqolxzidbjvrujkbda`.
- Isi notifikasi generik, otorisasi inbox, pemeriksaan sesi penerima panggilan, serta notifikasi foreground GPS terpisah tetap dipertahankan.

## Status penerapan

Setelah persetujuan pemilik, kunci service account DEV dibuat dan disimpan di Vault DEV. Salinan lokal dienkripsi dengan akun Windows; berkas unduhan plaintext yang baru dibuat dihapus setelah pemulihan backup terenkripsi diverifikasi. Kunci tidak ada di Git, frontend atau APK. Kunci Admin SDK dapat mengakses layanan Firebase sesuai izin service account; cakupannya lebih luas daripada sekadar file konfigurasi Android publik.

Edge Function `gdap-push` release 1 telah dideploy pada Supabase DEV. Autentikasi Google OAuth dan permintaan FCM `validate_only=true` berhasil; tidak ada notifikasi nyata dikirim. Permintaan tanpa capability/salah capability mendapat HTTP 401; capability server DEV yang benar mendapat HTTP 200 dengan 0 antrean diproses. RPC konfigurasi sender tidak dapat dieksekusi oleh anon, hanya service role. Snapshot pemeriksaan mencatat 0 perangkat terdaftar.

`work_push.enabled=false` dan cron `gdap-work-push` tetap nonaktif. Push browser tetap nonaktif. Tidak ada bukti penerimaan push pada HP dari validasi ini. Tidak ada perubahan pada lingkungan utama.

## Tahap yang disiapkan dan kelanjutannya

1. Selesai: kunci server khusus project DEV dibuat, identitasnya diperiksa, salinan lokal dilindungi. Jangan kirim ke Alexa/chat.
2. Selesai: credential tersimpan di Vault DEV, tidak pada frontend/APK.
3. Selesai: clock capability acak khusus DEV dibuat dan dienkripsi secara terpisah. Izin RPC serta antrean kosong diperiksa.
4. Selesai: dispatcher project guard/auth capability dideploy dan pengujian negatif/OAuth/FCM validate-only lulus. Otomatisasi belum diaktifkan.
5. Batasi uji ke perangkat/akun DEV yang disepakati. Verifikasi token perangkat berasal dari Firebase DEV dan sesuai akun/sesi. Snapshot akun/data utama bukan izin mengirim ke perangkat karyawan utama.
6. Aktifkan push secara bertahap, uji notifikasi generik dan logout/pergantian akun. Uji HP terkunci memerlukan perangkat nyata.
7. Browser push memerlukan aplikasi web/VAPID/config DEV tersendiri; pembuatan kunci server Android tidak menyelesaikan browser push.

Sampai tahap tersebut lulus, flags dan konfigurasi publik push tetap nonaktif. Tidak ada pengujian penerimaan fisik yang dinyatakan lulus dari kompilasi atau tes palsu.
