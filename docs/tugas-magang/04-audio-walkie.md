> Rencana aktif 6 Desember 2026: [Walkie sampai siap uji DEV](../RENCANA-WALKIE-SIAP-UJI.md). Rencana baru mencakup mode siaga native, perpindahan menu, layar terkunci dan prioritas telepon. Isi di bawah adalah referensi checkpoint lama; kebijakan DEV bebas dan status pada rencana baru berlaku lebih dahulu.

# Tugas 04 — Integrasi audio dan kontrol giliran Walkie DEV

**Pelaksana analisis/kode/tes:** Alexandra. **Pengelola provider, secret dan penerapan DEV:** Hendrik. **Branch:** `fitur/walkie-floor-dev-alexandra`.

Ini tugas lanjutan. Kerjakan analisis dan tes palsu dahulu; tahap suara nyata menunggu web HTTPS dan provider DEV siap. Tugas bukan sekadar menghapus pesan 503 atau membuat tombol tampak aktif.

## Kondisi awal yang menjadi acuan

Audit 5 Desember 2026 mencatat `media_ready=false`, `walkie_ready=false`, flag floor v2 nonaktif, dan gateway DEV aktif masih v1. Sumber repository sudah memuat kandidat protokol v2. File sumber dan layanan terpasang bisa berbeda; catat keduanya dalam laporan.

## A. Pahami kode dan jalankan pengujian tanpa provider nyata

1. Dari clone bersih, ambil main terbaru dan buat branch:

   ```powershell
   git switch main
   git pull --ff-only origin main
   git switch -c fitur/walkie-floor-dev-alexandra
   ```

2. Baca berkas berikut melalui VS Code, satu per satu:

   - `migration/supabase/functions/gdap-voice-rooms/index.ts`: konfigurasi origin dan flag gateway.
   - `migration/supabase/functions/gdap-voice-rooms/handler.mjs`: pemeriksaan sesi, operasi, dan grant.
   - `migration/supabase/functions/_shared/walkie-provider.mjs`: penerbitan token publisher dan revokasi.
   - `migration/supabase/migrations/20261203090807_walkie_provider_floor_v2.sql`: transaksi, lease dan flag database.
   - `migration/supabase/web/walkie-rooms.js`: tombol, heartbeat dan status UI.
   - `migration/supabase/android/app/src/main/java/id/gdap/woabsensi/VoiceRoomService.kt`: audio native.
   - `migration/supabase/tests/walkie-provider.test.mjs` dan `walkie-rooms.test.mjs`: provider palsu dan perilaku klien.

3. Jalankan tes terfokus dari akar repository:

   ```powershell
   node --test --test-concurrency=1 migration/supabase/tests/walkie-provider.test.mjs migration/supabase/tests/walkie-rooms.test.mjs
   ```

4. Buat `docs/rencana-walkie-dev.md`: gambarkan alur pendengar → tekan → grant server → publisher → lepas → revokasi diakui → pembicara berikutnya. Sertakan daftar prasyarat yang belum ada dan pertanyaan konkret untuk pengelola.
5. Catat seluruh tempat yang memakai host contoh `gdap-dev-unconfigured.livekit.cloud`. Usulkan satu sumber konfigurasi server yang ditinjau, dengan validasi host DEV. Jangan mengubah host agar menerima sembarang alamat atau menyalin host/kunci utama.

## B. Kontrak yang harus dipertahankan oleh patch

- Pendengar hanya subscribe; tidak mendapat izin publish mikrofon/kamera/data.
- Setiap tekanan memakai burstId baru; hanya satu grant aktif per ruangan secara atomik di server.
- Lease/heartbeat membatasi pemakaian giliran. Token pendek saja bukan bukti media aktif sudah berhenti.
- Lepas tombol, kehilangan fokus, keluar dan putus heartbeat menutup publisher lokal serta memulai penghentian server sesuai protokol.
- Giliran lama tetap mengunci sampai provider mengakui revokasi; kegagalan provider tidak boleh membuat server memberikan giliran baru sembarangan.
- Retry/grant terlambat tidak membuka kembali burst yang sudah dilepas atau mematikan burst baru.
- Identitas/sesi/otorisasi ruangan diperiksa server; jangan percaya isian userId dari klien untuk memberi hak bicara.
- Voice Room yang memakai kursi langsung tetap berfungsi; jangan menggantinya dengan alur approval kursi.

Tambahkan regresi untuk perubahan nyata. Pertahankan tes token, dua permintaan bersaing, revokasi gagal, heartbeat putus, dan respons terlambat. Jangan menghapus tes agar patch lulus. SQL pengujian hanya di DEV terisolasi dengan rollback yang ditinjau pengelola; jangan mengeksekusi ulang migrasi yang sudah terpasang tanpa memeriksa riwayatnya.

## C. Tahap yang memerlukan pengelola

Pengelola menyediakan provider DEV terpisah, memeriksa biaya sebelum memilih layanan berbayar, menyimpan secret langsung di konfigurasi server, dan meninjau patch/gateway/database yang akan diterapkan. Secret tidak melalui issue, chat, screenshot, browser client atau Git.

Sebelum aktivasi, pengelola memverifikasi kecocokan host provider, revision konfigurasi, gateway v2, origin HTTPS DEV, flag database dan flag gateway. Siapkan cara menonaktifkan grant baru serta menyelesaikan cleanup saat rollback. Jangan hanya mengubah satu flag lalu menyebut integrasi selesai.

Dokumentasikan perubahan konfigurasi berdasarkan nama/keberadaannya saja, tanpa nilai secret. Bila akses belum ada, kirim PR kode/tes dan daftar prasyarat; jangan meminta kunci utama atau melemahkan pemeriksaan server sebagai jalan pintas.

## D. Uji suara nyata dengan dua perangkat

Sesudah pengelola menyatakan lingkungan uji siap, gunakan dua akun DEV dan satu kanal UJI. Pisahkan perangkat atau pakai earphone untuk mengurangi umpan balik akustik.

| Skenario | Hasil yang harus dibuktikan |
|---|---|
| Keduanya masuk sebagai pendengar | Tidak ada mikrofon yang otomatis menyiarkan |
| A menahan tombol | A mendapat giliran dan B mendengar |
| B menekan saat A aktif | B ditolak/sibuk; bukan publisher kedua |
| A melepas lalu B menekan | B baru mendapat grant setelah revokasi A diakui |
| A kehilangan koneksi | Lease/cleanup berlaku dan pemulihan tidak membuka dua publisher |
| Respons grant datang sesudah lepas | Mikrofon tidak hidup kembali |
| Provider gagal mengakui cleanup | Giliran tidak diterbitkan ulang secara tidak aman; error terlihat jelas |
| Pindah halaman/kunci HP/keluar | Perilaku mikrofon sesuai kebijakan dan tidak menyiarkan diam-diam |
| Kembali ke Voice Room biasa | Kursi, audio/chat/video lama tidak rusak karena patch Walkie |

Jangan mensimulasikan gangguan pada provider utama. Catat versi gateway, commit, versi APK, model HP, akun uji dan hasil tiap baris tanpa credential/token. Bukti keberhasilan memakai provider palsu bukan bukti suara nyata.

## Kriteria selesai dan kirim PR

Untuk PR kode: diff terbatas, tes terfokus lulus, build web lulus, tes tim lulus, serta assemble/lint bila native berubah. Lengkapi format laporan dan tuliskan uji nyata yang masih menunggu.

Tugas integrasi baru dinyatakan selesai setelah penerapan DEV ditinjau, revokasi provider nyata diverifikasi, serta uji giliran dua perangkat berhasil. Jangan mengaktifkan fitur pada GDAP utama dalam tugas ini.

Rujukan provider: [token, grant, dan revokasi LiveKit](https://docs.livekit.io/frontends/reference/tokens-grants/). TTL token mengatur join; media aktif memerlukan mekanisme penghentian/revokasi yang sesuai.
