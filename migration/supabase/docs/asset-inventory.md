# Inventaris perangkat dan kabel — 4 Desember 2026

Status: dirilis ke GDAP utama pada 4 Desember 2026, web versi 89 dan backend `gdap-compatible` versi 48. Versi 89 merapikan tombol Detail agar tidak pecah baris pada HP; rilis inventaris awal memakai web versi 88. Pengujian simpan/buka ulang API dan formulir telah dilakukan pada DEV. Tidak ada migrasi atau penulisan data utama dalam rilis ini.

## Cara memakai

Pada antarmuka jaringan terbaru, buka **Pengaturan Aset → Aset & area**. Daftar inventaris menggabungkan perangkat dan kabel dari snapshot GIS yang sama dengan peta. Filter tersedia untuk jenis, area dan kondisi/status, dengan 25 baris per halaman. Pencarian menerima beberapa kata sekaligus, termasuk kode, nama, merek, model, nomor seri, versi OS dan alamat manajemen. Pilih **Detail** untuk melihat atribut tersimpan.

MikroTik tetap dicatat sebagai jenis `ROUTER` dengan merek MikroTik. Keluarga OS opsional tersedia untuk RouterOS 6, RouterOS 7 dan Lainnya. Versi serta alamat manajemen dicatat manual. OLT tetap dapat memakai merek ZTE, HSGQ atau produsen lain, dengan konfigurasi board/rak/slot/PON melalui formulir yang sudah ada.

ODC/ODP mendapat kolom nomor seri opsional. Kapasitas port fisik tetap terpisah dari rasio splitter. Detail kabel menampilkan ujung, kapasitas/pemakaian core, panjang lintasan dan spare. Nilai nol tetap ditampilkan sebagai nol.

## Penyimpanan dan batas cakupan

- Model, nomor seri dan metadata perangkat tersimpan pada `Spesifikasi_Perangkat` yang sudah tersedia. Kode aset, UID, area, koordinat dan penempatan tetap menggunakan mekanisme lama; tidak ada penggantian kode massal.
- Alamat manajemen hanya menerima IPv4 atau hostname, tanpa URL, port, username/password. IPv6 belum didukung pada kolom ini. Alamat tidak dihubungi oleh formulir atau server.
- Keluarga RouterOS yang dipilih harus sesuai awalan versi yang diisi. Kolom baru opsional; perangkat lama tanpa isian baru tetap dapat diedit.
- Izin tambah/edit tetap mengikuti izin jaringan dan API yang ada. Daftar baru tidak menyediakan operasi penulisan tambahan atau jalan pintas otorisasi.
- Data dan konfigurasi Communication Center tidak disentuh. Belum termasuk telemetri, integrasi perangkat, pemetaan pelanggan baru, atau perubahan APK.

## Validasi

- Build sumber lokal berhasil.
- 488 tes aplikasi lulus, termasuk 8 tes inventaris baru: pencarian gabungan, kompatibilitas data lama, penyimpanan RouterOS 6/7 dan OLT, alamat tidak valid, kapasitas fisik ODC/ODP, identitas/jalur lama dan kesamaan schema frontend/backend.
- Pratinjau browser memakai data sintetis: pencarian seri MikroTik, detail kabel dengan nilai 0, filter gabungan, pagination/reset, panel sempit 390 px dan penyembunyian tambah/edit pada mode lihat saja.
- Backend DEV `ynfqolxzidbjvrujkbda`, `gdap-compatible` versi 2, diperbarui hanya pada `_shared/domain/gis.mjs`; 12 berkas lainnya dipertahankan persis dari versi sebelumnya. Domain autentikasi dan Communication Center tidak diganti.
- 14 pemeriksaan API DEV lulus: buat/baca RouterOS 6/7, OLT ZTE/HSGQ, ODC/ODP; edit dengan UID tetap; penolakan alamat/versi salah, revisi usang dan akses tanpa login; serta pelestarian data sumber dan pembersihan fixture.
- Formulir web DEV berhasil dibuka, diedit dan disimpan untuk router uji. Membuka ulang formulir menampilkan firmware `7.21` dan alamat `router-uji.local`; pembacaan API terpisah mengonfirmasi penyimpanan tersebut. Fixture kemudian dihapus.
- Setelah pembersihan, jumlah network_rows DEV kembali 506, fixture inventaris tersisa 0, cron aktif tetap 0. Fingerprint identitas, koordinat dan sambungan data sebelum/sesudah uji cocok.
- Branch DEV `fitur/inventaris-aset-20261204` memiliki build berhasil dan 353 tes tim lulus. Tes tim tidak mencakup seluruh suite pengelola.
- Pemeriksaan setelah login pada web utama akun Hendrik (NOC) berhasil: 466 inventaris terbaca, filter ODP/area, pencarian ID, detail aset dan daftar 191 kabel berfungsi. Pengujian ini hanya membaca data.
- Uji APK fisik pada Infinix X6515, Android 12, GDAP `0.9.18-supabase-dev` kode 32 berhasil membuka Pengaturan Aset → Aset & area, mencari aset, memfilter ODP, menggeser tabel, membuka detail ODP dan kabel. Tombol Detail satu baris terkonfirmasi setelah rilis web 89. Tidak memasang APK baru, logout atau mengubah data utama. Bukti ini terbatas pada akun/perangkat tersebut dan tidak menyatakan semua peran/perangkat sudah diuji.

## Penerapan berikutnya

Rilis utama dibangun dari sumber web aktif versi 87, bukan seluruh kandidat lokal. Hanya `index.html` (schema perangkat dan referensi transport), `gas-transport.js` (revisi cache bundle), serta dua sumber dalam `modules/network-ui-v1.json` yang berubah. Berkas web lain, Communication Center, versi APK dan konfigurasi login dipertahankan. Backend hanya mengganti domain GIS yang telah diuji di DEV, dengan 12 berkas lain tetap sama.

Enam aset publik yang diperiksa sesuai rilis (HTML dibandingkan setelah injeksi Cloudflare hosting dan akhir baris dinormalisasi). API tanpa login tetap ditolak 401. Database utama tetap 506 baris jaringan dan fingerprint sebelum/sesudah cocok. Pemeriksaan halaman utama setelah login dan uji APK fisik telah diselesaikan sesuai cakupan di atas. Pembaruan APK tidak diperlukan untuk perubahan web ini.

Halaman aktif: https://gdap-workspace.movingdrum16.chatgpt.site/ . Muat ulang halaman untuk mengambil bundle inventaris baru.

Pratinjau DEV lokal pengelola: `http://localhost:4182/` (memerlukan server preview tetap berjalan dan login DEV). Bukti API: `outputs/asset-inventory-20261204/dev-api-verification.json`; bukti formulir: `browser-fixture.json` pada folder output yang sama.

Cadangan empat sumber sebelum perubahan berada di `outputs/asset-inventory-20261204/before`. Hasil uji dan checkpoint berada di folder output yang sama. Ini cadangan kode untuk perubahan ini, bukan backup database.

## Pemulihan rilis

Cadangan rilis pada laptop pengelola: `outputs/asset-inventory-release-20261204/`. Git bundle `site/site-v87-source.bundle` menyimpan sumber web sebelum rilis; `edge-before/` menyimpan 13 berkas backend versi 47. Semua berada di luar paket hosting.

Jika rilis perlu dikembalikan, deploy ulang Site versi 87 (`appgprj_6b014c947ad88191a45e50edda706034~appgver_c518134d150c8191a60d24a87a3ef464`) pada project yang sama, lalu deploy isi `edge-before/` ke `gdap-compatible`. Deployment backend akan mendapat nomor versi baru, meskipun kodenya kembali ke kode versi 47. Pertahankan autentikasi handler dan `verify_jwt=false` yang sebelumnya digunakan untuk sesi opaque GDAP. Jangan memulihkan database karena rilis ini tidak mengubah datanya. Periksa kembali data, autentikasi dan halaman setelah pemulihan.
