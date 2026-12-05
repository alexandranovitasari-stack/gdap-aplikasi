# Rencana integrasi Walkie DEV

## Status

- Analisis sumber: selesai untuk checkpoint ini
- Tes provider/klien palsu: 20 lulus, 0 gagal
- Provider LiveKit DEV nyata: belum tersedia
- Floor v2 gateway/database: belum dinyatakan aktif
- Uji dua perangkat: belum dilakukan
- Target: hanya lingkungan DEV

## Alur floor control

1. Klien masuk sebagai pendengar dan tidak menerima izin publish.
2. Klien menekan tombol dan mengirim `burstId` baru.
3. Server memeriksa sesi, kanal, kursi dan giliran atomik.
4. Hanya satu floor aktif yang boleh ada dalam satu ruangan.
5. Server mengeluarkan token publisher mikrofon berumur pendek.
6. Klien menerima konfirmasi, memulai heartbeat dan membuka mikrofon.
7. Lepas tombol, hilang fokus, keluar atau putus heartbeat memulai release.
8. Server menandai floor sebagai releasing dan meminta provider menghapus publisher.
9. Giliran baru hanya dibuka setelah provider mengakui cleanup.
10. Jika provider gagal, lease tetap berjaga dan giliran tidak dilepas sembarangan.

## Sumber yang sudah diperiksa

- `migration/supabase/functions/gdap-voice-rooms/index.ts`
- `migration/supabase/functions/gdap-voice-rooms/handler.mjs`
- `migration/supabase/functions/_shared/walkie-provider.mjs`
- `migration/supabase/migrations/20261203090807_walkie_provider_floor_v2.sql`
- `migration/supabase/web/walkie-rooms.js`
- `migration/supabase/android/app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt`
- `migration/supabase/tests/walkie-provider.test.mjs`
- `migration/supabase/tests/walkie-rooms.test.mjs`

## Kontrak yang harus dipertahankan

- Pendengar hanya subscribe.
- Publisher hanya mendapat mikrofon, bukan kamera atau publish data.
- Burst dan publisher identity baru dibuat untuk setiap tekanan.
- Token diterbitkan singkat dan tidak boleh diterapkan ulang setelah tombol dilepas.
- Revoke provider mengakhiri publisher lama sebelum giliran berikutnya terbuka.
- Timeout, retry atau respons terlambat tidak boleh membuka mikrofon baru.
- Identitas dan otorisasi ruangan tetap diperiksa server.
- Voice Room kursi biasa tidak boleh diganti oleh floor Walkie.

## Tempat host contoh saat ini

Sumber masih memuat host contoh:

- `gdap-dev-unconfigured.livekit.cloud`
- `wss://gdap-dev-unconfigured.livekit.cloud`

Host contoh bukan bukti provider DEV sudah tersedia. Konfigurasi nyata
harus diverifikasi sebagai satu sumber server, tanpa nilai secret dicatat
dalam repository atau laporan.

## Prasyarat pengelola

Pengelola perlu menyediakan atau memverifikasi:

- URL web DEV HTTPS
- Provider LiveKit DEV terpisah
- Secret provider hanya di konfigurasi server DEV
- Origin DEV yang disetujui
- Gateway floor control v2
- Flag `walkie_provider_floor_v2` aktif hanya setelah pemeriksaan
- Revokasi participant/publisher yang dapat diawasi
- Prosedur rollback dan penonaktifannya

Pengelola tidak boleh mengambil secret utama atau menyalinnya ke repository.

## Uji sebelum aktivasi

Jalankan tes palsu dari akar repository:

```powershell
node --test --test-concurrency=1 migration/supabase/tests/walkie-provider.test.mjs migration/supabase/tests/walkie-rooms.test.mjs
```

Hasil checkpoint:

- 20 tes lulus
- 0 tes gagal
- Tidak ada provider nyata atau uji HP yang dijalankan

## Uji dua perangkat setelah siap

Gunakan satu kanal bernama UJI dan dua akun DEV.

- Dua perangkat masuk sebagai pendengar
- A menahan tombol dan mendapat giliran
- B menekan saat A aktif dan ditolak
- A melepas, provider mengakui revokasi, lalu B mendapat giliran
- Putus koneksi A menjalankan lease/cleanup
- Respons grant terlambat tidak membuka mikrofon
- Kegagalan cleanup tidak membuka giliran baru
- Pindah halaman, keluar atau kunci HP tidak menyiarkan diam-diam
- Kembali ke Voice Room biasa tidak merusak kursi/audio lama

Catat commit, versi gateway, versi APK, model HP, tanggal dan hasil.
Jangan mencantumkan akun password, token atau secret.

## Batas kesimpulan

Berhasil build, tes palsu atau tombol UI bukan bukti audio nyata.
Integrasi dianggap selesai hanya setelah gateway/provider DEV diterapkan,
revokasi nyata diverifikasi dan uji giliran dua perangkat lulus.
