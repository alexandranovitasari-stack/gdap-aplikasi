# Walkie DEV 0.9.20 — paket uji awal

Tanggal 6 Desember 2026. Lingkungan: Supabase ynfqolxzidbjvrujkbda, web https://gdap-dev-team.movingdrum16.chatgpt.site, aplikasi id.gdap.woabsensi.dev. GDAP utama tidak diubah.

## Hasil implementasi

Percepatan PTT 6 Desember 2026 (web versi 7/gateway ruangan release 7): jalur kanal kosong dipangkas dari empat RPC database menjadi satu klaim giliran atomik yang tetap memeriksa sesi, status telepon dan floor. Cleanup provider dan klaim ulang hanya dilakukan bila floor sedang releasing; kegagalan acknowledgement tetap menahan giliran. Leave/close Walkie sekarang juga membersihkan sesi listener melalui cleanup provider agar gabung ulang tidak tertahan. Browser menyiapkan DNS/TLS saat menjadi pendengar, tanpa token penerbit, koneksi media atau mikrofon. Penyiapan ini mengikuti [prepareConnection LiveKit](https://docs.livekit.io/reference/client-sdk-js/classes/Room.html#prepareconnection). Indikator tombol membedakan penyiapan dan MIC AKTIF; melepas tombol tetap membatalkan respons terlambat.

Pengukuran API tiga sampel per versi: sebelum 282/235/240 ms (median 240), sesudah 130/127/122 ms (median 127). Ini mengukur respons izin server dari laptop pengelola, tidak mencakup pembentukan koneksi media, izin mikrofon atau waktu suara sampai penerima, dan bukan jaminan waktu semua jaringan. 372 tes aplikasi dan integrasi API dua akun/prioritas telepon lulus. APK 0.9.20 tetap kompatibel; optimasi server juga berlaku untuk APK, sedangkan prewarm DNS/TLS dan label baru diimplementasikan pada browser/web. Uji media perangkat tetap belum dilakukan.

Koreksi publikasi 6 Desember 2026: web versi 4 sebelumnya memuat markup Walkie tetapi entry page tidak mengimpor walkie-rooms.js dan CSS-nya. Akibatnya Muat kanal tidak bereaksi, walaupun API dan modul terpisah lulus. Build diperbaiki untuk menyertakan kedua aset dengan hash versi; web DEV versi 5 sudah diterbitkan. Pemeriksaan langsung Chrome pada sesi DEV membuktikan Muat kanal merespons, Buat kanal muncul dan formulir nama kanal dapat dibuka. Total tes aplikasi menjadi 368 lulus termasuk regresi entry page. Ini tetap bukan bukti suara perangkat. APK 0.9.20 tetap dapat digunakan; muat ulang halaman DEV untuk mengambil web terbaru.

- Walkie v2 diaktifkan untuk pengujian DEV. Buat/gabung kanal tersedia setelah status siap dibaca dari server. Pengguna masuk sebagai pendengar, kemudian menahan tombol untuk memperoleh satu giliran bicara.
- Web meminta APK yang memiliki kemampuan walkieCallPriority=1. APK lama tidak diarahkan ke fallback microphone browser. Gunakan 0.9.20-supabase-dev, versionCode 34.
- Kanal tetap diingat saat ada Telepon Tim. Pengiriman suara dihentikan, floor berpindah ke releasing, dan listener dijeda. Call token tidak diterbitkan sampai provider cleanup selesai. Pengaman Voice Room biasa tetap berlaku.
- Setelah panggilan ditolak/berakhir dan status server bersih, klien mencoba tersambung kembali sebagai pendengar; tidak memulihkan microphone atau tekanan tombol lama.
- Native menangani ring/call/server sebagai blocker terpisah. Clear notifikasi lama tidak membatalkan blocker panggilan yang masih aktif. Heartbeat memvalidasi sesi sebelum memulihkan listener; hasil koneksi dari generasi sebelum jeda tidak dipakai.
- Native mengamati fokus audio SDK. Kehilangan fokus menghentikan publisher dan menghentikan langganan audio masuk; observer dipertahankan untuk menerima fokus kembali. Publisher per tekanan memakai handler yang tidak mengambil fokus dari listener sendiri.
- Browser menerima event Telepon Tim lokal agar jeda tidak menunggu heartbeat berikutnya. Snapshot native paused juga tampil pada panel/indikator lintas menu.
- Batas umum Voice Room dua jam tidak lagi otomatis mengakhiri mode Walkie yang masih memiliki sesi/heartbeat sah. Wake lock diperbarui selama siaga sah, dan dilepas saat sesi berakhir. Lama siaga/data/baterai tetap harus diukur pada HP.
- Bug lama SQL leave diperbaiki: alias tabel f dan s bertabrakan dengan record PL/pgSQL. Migrasi koreksi terpisah dipertahankan agar riwayat remote dan source dapat ditelusuri.

## Versi dan pemeriksaan

| Bagian | Bukti |
|---|---|
| Migrasi prioritas panggilan | 20261206030013_walkie_call_priority.sql |
| Koreksi alias leave | 20261206031822 dan 20261206031917 |
| Compatible gateway | Release 5 |
| Gateway ruangan/Walkie | Release 7; override GDAP_WALKIE_V2=disabled menghentikan operasi baru |
| Web DEV | Site versi 7, sumber 93bbd4c5be03ff5e884efabec507187dfe833679 |
| Database | walkie_provider_floor_v2.enabled=true, protocol=2 |
| Tes aplikasi | 372 lulus, 0 gagal setelah optimasi PTT |
| Sumber Android | 3 lulus |
| JVM | Pengujian race/interupsi Walkie dan 41 pemeriksaan otorisasi native lulus |
| SQL DEV | 15 pemeriksaan transaksi lulus; fixture dan perubahan sementara di-rollback |
| API nyata DEV | Create/join listener, grant, panggilan masuk, pause, tolak grant baru, token telepon setelah cleanup, kembali listener, leave/close lulus |

Pengujian API menggunakan dua akun DEV uji; tidak menyalakan mikrofon, kamera atau speaker perangkat. Kanal sintetis ditutup dan sesi uji di-logout. Pengujian revokasi signalling LiveKit sebelumnya juga lulus menggunakan ruang/identitas sintetis tanpa media. Itu bukan bukti suara dua perangkat.

Satu run suite aplikasi saat build Gradle berjalan mengalami kegagalan spawn EPERM; pengulangan serial setelah build selesai lulus seluruh 367 tes tanpa menghapus tes. Klaim build/lint APK akhir dan SHA berada pada metadata Release.

## Cara mengambil dan mencoba

1. Unduh APK, metadata build dan PETUNJUK-UJI-WALKIE-DEV.txt pada [prerelease privat 0.9.20 Walkie](https://github.com/hendriknurdiansah5-pixel/gdap-workspace/releases/tag/dev-apk-0.9.20-walkie).
2. Pasang sebagai pembaruan GDAP DEV, bukan GDAP Workspace utama. Jika sertifikat berbeda, laporkan pesan pemasangan; jangan langsung menghapus aplikasi utama atau mengganti identitas paket.
3. Buka web DEV/refresh tampilan APK, login memakai akun DEV, buka Pusat Komunikasi dan Muat kanal. Pilih/buat kanal UJI yang disepakati; gabung sebagai pendengar.
4. Pakai dua akun/perangkat terkoordinasi. Tahan tombol PTT untuk bicara, lepaskan sebelum pengguna lain mencoba. Ctrl+Q untuk browser; Volume Atas hanya ketika GDAP terlihat pada APK.
5. Catat hasil nyata dengan versi/commit APK, model/Android/browser dan waktu WIB. Jangan memakai data pelanggan, password, token atau percakapan privat sebagai bukti.

Uji HP masih ditunda atas permintaan Hendrik. Penyediaan paket bukan permintaan untuk segera menguji atau bukti pengujian perangkat sudah lulus.

## Matriks prioritas untuk penguji

- [ ] Dua pengguna masuk sebagai pendengar tanpa microphone otomatis aktif.
- [ ] PTT bergantian dan menekan bersamaan; hanya satu pembicara terdengar.
- [ ] Respons terlambat sesudah lepas tidak membuka microphone lagi.
- [ ] Pindah menu/Home/kunci layar mempertahankan pendengaran dan menghentikan transmisi yang sedang ditekan.
- [ ] Telepon Tim masuk: tolak dan terima diuji terpisah, tidak bercampur audio, kembali sebagai pendengar.
- [ ] Telepon seluler dan WhatsApp: uji masing-masing fokus audio serta pemulihannya, bukan dianggap lulus dari Telepon Tim.
- [ ] Putus jaringan, keluar kanal, logout, pergantian akun dan penutupan kanal tidak meninggalkan publisher.
- [ ] Recents, Bluetooth/headset, siaga 30 menit dan siaga lebih dari dua jam dicatat pada model HP nyata.

Lihat [matriks lengkap 18 skenario](RENCANA-WALKIE-SIAP-UJI.md). Ini paket uji awal, bukan klaim lulus operasional untuk semua HP.

## Batas yang masih perlu dibuktikan

- Belum ada pengujian suara/media dua perangkat atau pemasangan 0.9.20 pada HP dalam pekerjaan ini.
- Volume Atas bukan tombol PTT global saat terkunci. Membuka panel diperlukan untuk mengirim dengan kontrol aplikasi; aksesori PTT belum diimplementasikan.
- Focus GAIN memicu pemulihan, tetapi Android/aplikasi lain dapat tidak mengembalikan fokus setelah kehilangan permanen. Jika tetap dijeda, keluar dan gabung ulang secara sadar; jangan menjanjikan auto-resume universal.
- Gangguan jaringan native masih dapat mengakhiri sesi dengan pesan untuk gabung kembali; pemulihan jaringan otomatis penuh belum menjadi klaim paket ini.
- Force Stop/Stop sistem menghentikan layanan. Ketahanan setelah disapu dari recents, baterai dan audio routing berbeda antarperangkat perlu diuji.
- Pengiriman push otomatis tetap nonaktif. Mode siaga memerlukan pengguna bergabung ketika APK terbuka; bukan auto-start setelah reboot/logout.

## Menonaktifkan uji dan rollback

Pada DEV saja, ubah walkie_provider_floor_v2.enabled menjadi false untuk menghentikan penggunaan baru dan mengakhiri klien melalui status server. Gateway tetap menjalankan cleanup Walkie; jangan menghapus floor atau menghentikan cleanup ketika publisher lama belum dicabut. Override gateway disabled juga membatasi operasi baru sambil tetap mengizinkan drain/release.

Jika sumber dikembalikan, lakukan revert dan cocokkan gateway/SQL/APK. Migrasi mengubah wrapper call token: jangan merilis gateway baru tanpa RPC prepare atau mencabut RPC tersebut ketika gateway masih memakainya. Simpan snapshot/versi sebelum perubahan, dan periksa tidak ada panggilan aktif sebelum rollback lifecycle. Seluruh tindakan ini tetap hanya pada DEV; penerapan ke utama memerlukan persetujuan Hendrik.
