# Rencana Walkie PTT sampai siap uji DEV

Tanggal: 6 Desember 2026. Target: paket uji GDAP DEV, bukan penerapan ke GDAP utama. Mengikuti [kebijakan DEV bebas](../KEBIJAKAN-DEV.md). Hendrik dan Alexa boleh mengembangkan seluruh bagian DEV; pembagian tugas di sini membantu koordinasi, bukan membatasi kreativitas atau mewajibkan approval/PR DEV.

## 1. Perilaku yang disepakati

1. Pengguna memilih kanal, bergabung dan mengaktifkan mode siaga secara sadar dari aplikasi. Masuk sebagai pendengar; tidak otomatis mengirim mikrofon.
2. Pada APK, berpindah menu GDAP, menekan Home, membuka aplikasi lain atau mengunci layar tidak otomatis keluar kanal. Pengiriman suara yang sedang berlangsung dihentikan saat meninggalkan kontrol bicara; sesi mendengarkan tetap dipertahankan.
3. Saat terhubung, suara masuk tetap terdengar melalui layanan native dengan notifikasi tetap yang menunjukkan kanal dan tindakan menghentikan siaga.
4. PTT hanya membuka mikrofon selama tombol ditahan dan server memberi giliran. Satu pembicara per kanal. Pelepasan tombol, lease habis atau koneksi bermasalah menghentikan pengiriman suara.
5. Keluar kanal, Hentikan siaga, logout dan sesi tidak sah mengakhiri sesi. Force Stop/Stop aplikasi oleh pengguna menghentikan layanan; tidak dijanjikan tetap berjalan. Geser dari recents adalah target uji tersendiri, bukan jaminan semua merek HP.
6. Telepon mendapat prioritas: hentikan publisher dan lepaskan giliran, jeda audio Walkie, gunakan mikrofon/speaker untuk panggilan. Setelah ditolak/berakhir, coba kembali sebagai pendengar, tanpa otomatis membuka mikrofon. Jika gagal, tampilkan Sambungkan kembali.
7. Volume Atas yang ditangani Activity saat ini hanya berlaku ketika tampilan aplikasi aktif. Berbicara dengan tombol fisik saat layar terkunci belum dijanjikan. Untuk paket awal, suara tetap dapat diterima saat terkunci; pengguna membuka panel untuk menahan PTT. Dukungan tombol aksesori/layar terkunci menjadi tahap tambahan setelah jalur input yang didukung dipilih dan diuji.

## 2. Kondisi awal dan bukti

- Sumber acuan sebelum rencana: main f7e2eb6316bed789270d7891da761062399fffbf.
- Backend DEV ynfqolxzidbjvrujkbda. Website https://gdap-dev-web.hendrik-nurdiansah5.workers.dev. APK id.gdap.woabsensi.dev.
- LiveKit DEV gdap-team-dev tersedia. Database DEV memiliki RPC Walkie dan migrasi walkie_provider_floor_v2; pemeriksaan baca-saja 6 Desember mencatat enabled=false, protocol=2. Versi riwayat remote: 20261203091337; nama file sumber: 20261203090807_walkie_provider_floor_v2.sql. Cocokkan riwayat sebelum menjalankan migrasi baru.
- File pending 20261201120000_walkie_talkie_rooms.sql berstatus SUPERSEDED. Tidak diterapkan sebagai prasyarat v2.
- Kode web sudah memiliki kanal, buat/gabung/keluar, peserta, tombol tahan-bicara dan pemisahan listener/publisher. Tombol buat disembunyikan sampai context menyatakan siap.
- Kode Android memiliki VoiceRoomService dan dukungan Walkie. Volume Atas di MainActivity bergantung pada visible dan screen WORK. onStop mematikan talk; fungsi suspend dan pengaman sesi perlu diaudit agar background mendengar tidak ikut terputus.
- Dua suite Walkie lokal: 20 tes lulus pada pemeriksaan 6 Desember. Itu simulasi, bukan suara/pergantian giliran nyata.
- Uji HP ditunda oleh pemilik; persiapan kode, server, paket APK dan petunjuk tetap dapat berjalan.

## 3. Pembagian kerja dan urutan

Kita menyiapkan integrasi backend/provider/native serta paket uji. Alexa dapat mengerjakan UI, alur pengguna, dokumentasi dan tes, atau memilih bagian teknis lain sesuai kebijakan bebas. Saat mengerjakan berkas yang sama, sepakati pembagian commit agar tidak menimpa pekerjaan rekan. Tidak perlu menunggu tugas lain jika pekerjaannya independen.

| Tugas | Hasil | Ketergantungan |
|---|---|---|
| W01 | Kontrak perilaku dan inventaris runtime | Mulai dahulu |
| W02 | Server/provider mengendalikan satu giliran | W01 |
| W03 | Sesi native siaga mandiri dari halaman | W01; integrasi grant W02 |
| W04 | Panggilan mendapat prioritas | W02 + W03 |
| W05 | Panel kanal dan status yang jelas | Bisa paralel setelah W01 |
| W06 | Gangguan, pengakhiran dan rollback | W02–W04 |
| W07 | Aktivasi terbatas dan pemeriksaan integrasi DEV | W02 + W06 |
| W08 | APK/web paket uji dan bukti build | W03–W07 |
| W09 | Serah terima dan matriks uji | W08; uji HP mengikuti jadwal pemilik |

## W01 — Kontrak dan inventaris, tanpa aktivasi

- [ ] Periksa sumber vs Edge yang terpasang, host LiveKit, origin, fungsi SQL, versi migrasi, nama flag gateway/database dan cleanup DEV. Jangan membaca/mencetak nilai secret ke laporan.
- [ ] Petakan status OFFLINE, CONNECTING, LISTENING, REQUESTING_FLOOR, TRANSMITTING, RELEASING, PAUSED_FOR_CALL, RECONNECTING, ENDED beserta transisinya.
- [ ] Tetapkan satu kanal aktif per sesi pengguna untuk paket awal; jangan gabung otomatis ke kanal lain sesudah gangguan/logout.
- [ ] Cocokkan protokol browser/native/gateway dengan protocol=2, requestId sesi, burstId tiap tekanan, identitas provider dan akun/sesi server.

Selesai: peta runtime dan transisi terdokumentasi; setiap ketidakcocokan diberi tugas perbaikan. Keberadaan file tidak dianggap bukti sudah terpasang.

## W02 — Giliran bicara pada database dan provider

Berkas awal: migration/supabase/functions/gdap-voice-rooms/handler.mjs, functions/_shared/walkie-provider.mjs dan migrations/20261203090807_walkie_provider_floor_v2.sql.

- [ ] Join hanya menghasilkan token listener; kamera/data/publish tidak diberikan kepada pendengar.
- [ ] Claim atomik per kanal dengan burstId baru, lease/heartbeat dan batas maksimum satu tekanan. Pertahankan penolakan respons terlambat/burst yang sudah dilepas.
- [ ] Pisahkan expiry token untuk join dari penghentian koneksi media aktif. Provider harus benar-benar menghentikan publisher/revoke akses lama sebelum floor dilepas untuk pengguna berikutnya.
- [ ] Uji API provider nyata menggunakan dua identitas sintetis DEV yang terkoordinasi; tidak merekam mikrofon HP. Catat ack, retry, penolakan identitas lama dan hasil kegagalan revokasi. Periksa dukungan endpoint provider dari dokumentasi resmi saat implementasi.
- [ ] Jangan berikan grant baru bila cleanup belum diakui; tampilkan status pelepasan, bukan membiarkan dua publisher.
- [ ] Regresi jalur Voice Room biasa tidak dapat digunakan untuk memperoleh kursi/publish pada kanal Walkie.

Selesai: tes persaingan, grant terlambat, provider gagal, expiry dan lease lulus; verifikasi provider nyata ada atau dinyatakan sebagai hambatan. Simulasi saja belum memenuhi kesiapan integrasi provider.

## W03 — Mode siaga Android yang tidak bergantung halaman

Berkas awal: VoiceRoomService.kt, MainActivity.java, NativeVoiceRoomPermit dan AndroidManifest.xml dalam migration/supabase/android.

- [ ] Mulai foreground service dari tindakan Gabung/Aktifkan siaga ketika Activity terlihat dan izin sah. Periksa service type, foreground notification, izin mikrofon dan audio focus sesuai target Android; jangan membuka mikrofon diam-diam dari background.
- [ ] Service native menjadi pemilik koneksi listener, heartbeat, audio masuk, pemulihan jaringan dan status kanal. Timer WebView/halaman tidak boleh menjadi satu-satunya pemilik sesi.
- [ ] Pisahkan perintah berhenti bicara, jeda karena panggilan, dan keluar kanal. Pindah menu/onStop/visibilitychange menghentikan publisher, tetapi tidak memerintahkan leave pada mode siaga APK yang sah.
- [ ] Audit native permit, session tag dan pengaman yang saat ini dibersihkan saat onStop agar tetap aman tanpa memutus listener secara tidak sengaja. Token lama/akun lama tidak dapat memulihkan sesi baru.
- [ ] Notifikasi tetap menampilkan kanal/status dengan tindakan Buka Walkie dan Hentikan siaga. Buat indikator kanal aktif di menu GDAP lain.
- [ ] Pisahkan perilaku browser: browser tidak dijanjikan siaga ketika tab/proses ditutup; status keterbatasannya terlihat jelas.
- [ ] Periksa onTaskRemoved, lifecycle, START_NOT_STICKY dan pemulihan proses. Jangan menjanjikan auto-start setelah reboot atau Force Stop. Tidak menyimpan token publisher lama untuk dipakai ulang.
- [ ] Tangani headset/Bluetooth, rute speaker dan audio focus sesuai perangkat yang benar-benar didukung. Jika terjadi gangguan, microphone fail-closed.

Selesai persiapan: build native dan tes lifecycle/state lulus; instruksi aktivasi, penghentian serta batas perangkat tertulis. Bukti tetap mendengar saat layar terkunci/recents memerlukan uji HP, bukan kesimpulan dari manifest.

## W04 — Prioritas telepon dan kembali sebagai pendengar

Berkas awal: VoiceRoomService.kt, VoiceCallService.kt, MainActivity.java, web/voice-calls.js, web/walkie-rooms.js dan fungsi SQL lifecycle panggilan/ruang.

- [ ] Saat panggilan masuk, batalkan tekanan tertunda, hentikan track/publisher, lepaskan floor dan jeda audio masuk Walkie.
- [ ] Koordinasikan kepemilikan audio pada satu pengendali agar call dan Walkie tidak sama-sama meminta mikrofon. Tinjau aturan server yang melarang sesi panggilan dan ruangan bersamaan: simpan niat kembali ke kanal lalu lepaskan sesi ruang bila perlu, bukan sekadar menyembunyikan panel.
- [ ] Untuk Telepon Tim, hubungkan event masuk/terima/tolak/selesai ke pengendali sesi native. Menolak panggilan juga memulihkan pendengaran Walkie jika sesi masih sah.
- [ ] Untuk telepon seluler dan aplikasi lain, tangani kehilangan/pemulihan audio focus dan gangguan audio yang didukung Android. Jangan menganggap deteksi panggilan WhatsApp selalu tersedia dari callback telepon seluler. Uji dukungan nyata; jangan meminta akses log panggilan hanya untuk melewati masalah desain.
- [ ] Setelah panggilan berakhir, validasi akun/sesi/kanal lalu gabung ulang sebagai listener. Bila kanal tutup, logout, izin dicabut atau jaringan gagal, tampilkan alasan dan Sambungkan kembali. Jangan pulihkan state TRANSMITTING dari sebelum telepon.

Selesai persiapan: tes event/lifecycle membuktikan tidak ada microphone overlap dan grant lama tidak aktif kembali. Telepon seluler/WhatsApp tetap memerlukan uji HP terpisah.

## W05 — Alur panel yang lengkap

Berkas awal: migration/supabase/app-source/Komando.html, web/walkie-rooms.js, CSS Walkie dan indikator shell/navigation.

- [ ] Saat halaman dibuka, periksa layanan secara otomatis; ganti pesan Buka Pusat Komando yang masih muncul di dalam halaman itu.
- [ ] Bedakan belum dimuat, memuat, fitur belum aktif, tidak ada kanal, error, dan siap. Sediakan retry tanpa mengklaim terhubung ketika belum ada koneksi.
- [ ] Saat siap, tampilkan Buat kanal dan daftar kanal dengan nama/jumlah peserta; gabung langsung tanpa kursi/persetujuan.
- [ ] Panel aktif menampilkan kanal, peserta, siapa berbicara, status mendengar/mikrofon, tombol tahan-bicara besar dan keluar kanal. Beri umpan balik saat sibuk dan sedang melepas giliran.
- [ ] Beri instruksi berbeda untuk laptop, APK aktif dan layar terkunci. Jangan menampilkan janji Volume Atas global yang belum diimplementasikan.
- [ ] Tombol mouse/touch/keyboard berhenti pada release/cancel/blur; abaikan shortcut ketika mengetik. Tekanan tertunda yang dilepas sebelum grant tidak boleh membuka mikrofon.
- [ ] Tema terang/gelap dan ukuran HP diperiksa; bukti memakai data sintetis/tersamarkan.

Selesai: pengguna dapat memahami alur dan status tanpa membaca kode atau menebak tombol yang tersembunyi.

## W06 — Gangguan, penghentian dan rollback

- [ ] Kehilangan heartbeat/izin/fokus yang tidak sesuai menghentikan transmisi lokal segera dan memulai revokasi; publisher tidak hidup kembali otomatis setelah reconnect.
- [ ] Keluar kanal/logout/Hentikan siaga mengakhiri listener, publisher, heartbeat, notifikasi dan data sesi yang diperlukan; akun berikutnya tidak mewarisi sesi.
- [ ] Retry jaringan terbatas/backoff; UI menjelaskan menghubungkan ulang atau perlu tindakan pengguna. Ukur penggunaan data/baterai saat siaga dalam uji HP nanti.
- [ ] Tutup kanal dengan peserta aktif mengakhiri sesi sesuai kontrak; moderator/pemilik hanya dapat mengelola sesuai hak server.
- [ ] Catat event tanpa token/kunci/isi percakapan: perubahan state, request/burst yang disanitasi, kode kegagalan dan durasi. Tidak merekam audio secara default.
- [ ] Siapkan rollback DEV: hentikan grant baru, pertahankan cleanup/revokasi sampai publisher lama selesai, baru nonaktifkan layanan. Gateway saat ini mengaitkan cleanup Walkie dengan walkieEnabled; revisi pemisahan ini jika diperlukan agar menonaktifkan grant tidak ikut menghentikan pembersihan.

Selesai: tes putus jaringan, respons terlambat, logout, telepon, penutupan kanal dan kegagalan cleanup tidak meninggalkan microphone aktif atau floor berpindah secara tidak aman.

## W07 — Integrasi dan aktivasi DEV untuk pengujian

- [ ] Build sumber yang sudah selaras; catat commit dan checksum paket Edge.
- [ ] Terapkan hanya perubahan/migrasi baru yang diperlukan pada DEV. Jangan menjalankan kandidat pending lama atau mengimpor database DEV ke utama.
- [ ] Deploy gateway v2 yang cocok dengan origin dan host DEV. Periksa flags database dan gateway bersama, tidak hanya satu flag.
- [ ] Siapkan kanal UJI dan dua akun DEV uji; hindari mengundang atau mengirim pemberitahuan ke akun karyawan dari snapshot secara tidak sengaja.
- [ ] Lakukan pemeriksaan API/auth/list/create/join/confirm/talk/release/leave/close serta provider nyata yang tidak membutuhkan mikrofon HP. Bersihkan sesi sintetis setelah selesai.
- [ ] Aktifkan untuk pengujian DEV setelah jalur grant dan rollback siap; jelaskan siapa/kanal yang terlibat. Pengembangan DEV tidak perlu approval per fitur, tetapi pengujian yang melibatkan orang/perangkat lain dikoordinasikan.

Selesai: integrasi server/provider nyata terverifikasi dan tersedia untuk penguji, atau hambatan spesifik terdokumentasi. Tidak menulis siap uji end-to-end jika gateway/provider belum sesuai.

## W08 — Build dan serah paket APK/web

Dari root repository jalankan pemeriksaan yang relevan, minimal setelah perubahan aplikasi:

~~~powershell
npm.cmd run build
npm.cmd test
npm.cmd run test:android-source
node --test --test-concurrency=1 migration/supabase/tests/walkie-provider.test.mjs migration/supabase/tests/walkie-rooms.test.mjs
cd migration/supabase/android
.\gradlew.bat assembleDebug lintDebug --no-daemon --max-workers=1
~~~

- [ ] Bila native berubah, naikkan versionCode/versionName DEV dengan benar; jangan mengunggah kode berbeda sebagai paket build lama yang sama tanpa identifikasi.
- [ ] Periksa ID id.gdap.woabsensi.dev, host/API DEV dan konfigurasi nonrahasia; server secret tidak masuk APK.
- [ ] Periksa tanda tangan dan hash APK. Bila sertifikat berbeda dari paket DEV terpasang, jelaskan penanganannya; jangan menyuruh uninstall GDAP utama.
- [ ] Terbitkan prerelease privat dengan APK, metadata commit/versi/hash dan petunjuk pasang. Web DEV terbit berasal dari build yang cocok; bukan sekadar preview lokal.
- [ ] Catat hasil tes/CI/build sebenarnya, serta yang belum diuji. Suite manager-only untuk rilis utama tidak diklaim lulus dari tes tim.

Selesai: penguji dapat mengunduh APK dan membuka web DEV yang sesuai, tanpa akses kunci server atau laptop pengembang.

## W09 — Matriks uji nyata setelah jadwal HP dibuka

Persiapan: dua akun DEV terkoordinasi, satu laptop dengan Chrome/Edge, satu HP Android fisik, earphone atau jarak untuk menghindari feedback, internet dan kanal UJI. Catat model/Android, browser, versi APK/commit, waktu WIB dan metode pemasangan. Pengujian dua HP diperlukan bila kedua sisi native/aksesori ingin diklaim didukung.

| ID | Skenario | Hasil yang diharapkan |
|---|---|---|
| U01 | Buka halaman, buat/list kanal, gabung | Status jelas; semua masuk sebagai pendengar |
| U02 | A menahan PTT, lepas, B menahan | Suara bergantian; tidak ada microphone otomatis aktif |
| U03 | A dan B menekan bersamaan | Satu grant/pembicara; pihak lain mendapat status sibuk |
| U04 | Grant terlambat setelah tombol dilepas | Mikrofon tidak menyala kembali |
| U05 | A pindah menu GDAP saat siaga | Kanal tetap aktif; suara masuk terdengar |
| U06 | A menekan Home/membuka aplikasi lain | Tetap mendengar; transmisi yang tadi ditahan berhenti |
| U07 | Layar A dikunci lalu dibuka | Tetap mendengar; tidak mengklaim Volume Atas global |
| U08 | A disapu dari recents | Catat apakah layanan tetap hidup pada model tersebut; jika dihentikan, jelaskan batas/recovery |
| U09 | Force Stop/Stop sistem | Layanan berhenti; kembali melalui tindakan pengguna, bukan klaim kebal penghentian |
| U10 | Telepon Tim masuk, ditolak/diterima/berakhir | Publisher/floor dilepas; Walkie dijeda; kembali listener bila sah |
| U11 | Telepon seluler/WhatsApp | Tidak mencampur suara; catat hasil masing-masing, bukan disamakan dengan U10 |
| U12 | Jaringan putus saat bicara, pindah Wi-Fi/data | Mikrofon berhenti, cleanup/retry terlihat; tidak ada dua publisher |
| U13 | Provider cleanup timeout/gagal pada DEV | Floor tidak diberikan ulang sebelum ack; pemulihan dapat ditelusuri |
| U14 | Keluar kanal, logout, login akun lain | Sesi lama berhenti dan tidak terbawa |
| U15 | Kanal ditutup/izin dicabut saat siaga | Sesi berakhir dengan alasan jelas |
| U16 | Headset/Bluetooth dan panggilan bersaing | Rute audio sesuai; jika tidak didukung, dicatat eksplisit |
| U17 | Siaga setidaknya 30 menit pada HP uji | Catat baterai/data/putus-sambung; hasil hanya berlaku pada kondisi uji |
| U18 | Regresi Telepon Tim dan Voice Room | Panggilan serta kursi/chat/video yang sudah ada tidak rusak |

Gunakan status Lulus, Gagal, Belum diuji, Terhambat atau Ditunda oleh pemilik. Jangan merekam percakapan/data privat untuk bukti; gunakan frasa uji sintetis bila perlu. Issue baru selesai uji nyata setelah bukti sesuai cakupan; siap uji boleh dicapai lebih dulu.

## 4. Gerbang siap uji dan hasil akhir

**Siap uji** berarti W01–W08 selesai sesuai cakupan awal: kontrak jelas, kode/protokol selaras, provider/cleanup nyata terverifikasi, tes/build lulus, APK/web terbit cocok, dua akun/kanal/petunjuk tersedia dan rollback siap. Uji native terkunci/recents/panggilan eksternal tetap berstatus menunggu sampai U05–U17 dijalankan; hal ini tidak disembunyikan sebagai kelulusan.

**Lulus uji** hanya setelah baris matriks yang diklaim didukung dijalankan dan buktinya dicatat. Kegagalan pada perilaku pokok diperbaiki dan diuji ulang; fitur tombol terkunci/aksesori belum dimasukkan sebagai dukungan sampai jalurnya diimplementasikan.

Hasil serah terima: tautan commit, daftar berkas/migrasi/versi gateway, hasil tes, URL web DEV, URL prerelease APK dan hash, petunjuk gabung/siaga/keluar, matriks hasil serta batas yang tersisa. Tidak ada penerapan utama dalam rencana ini. Hanya Hendrik dapat menyetujui penerapan ke GDAP utama.

## 5. Catatan hasil per tugas

Salin format berikut ke catatan pengerjaan tanpa mengisi bukti yang belum ada:

~~~text
Tugas: Wxx
Pelaksana:
Commit sumber:
Waktu WIB:
Perubahan dan alasan:
Target lingkungan/versi gateway/APK:
Pemeriksaan yang benar-benar dijalankan:
Hasil dan tautan bukti yang sudah disanitasi:
Belum diuji/hambatan:
Cara membatalkan perubahan:
Langkah berikutnya:
~~~
