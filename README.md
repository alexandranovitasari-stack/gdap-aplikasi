> Pembaruan 6 Desember 2026: [Walkie DEV 0.9.20 dan petunjuk uji awal](docs/walkie-uji-dev-20261206.md). Mode uji DEV sudah aktif; bukti HP/audio nyata tetap menunggu pengujian.

# GDAP DEV

Status terbaru: [validasi pekerjaan Alexa dan penyamaan versi DEV, 10 Desember 2026](docs/audit/VALIDASI-ALEXA-20261210.md). Gunakan branch `dev`, URL Cloudflare di bawah, dan APK DEV 0.9.23 untuk sumber native terbaru.

Rencana pengerjaan Walkie terbaru: [mode siaga, prioritas telepon, dan paket siap uji DEV](docs/RENCANA-WALKIE-SIAP-UJI.md).

**Kebijakan terbaru:** [Hendrik dan Alexa bebas mengembangkan seluruh DEV](KEBIJAKAN-DEV.md). Branch/PR opsional; push langsung dan self-merge DEV diperbolehkan. Hanya Hendrik memberi persetujuan penerapan ke GDAP utama.

Web HTTPS DEV: **https://gdap-dev-web.hendrik-nurdiansah5.workers.dev**. Baca [panduan VS Code hingga APK GDAP DEV](docs/tugas-magang/PANDUAN-TAYANG-GDAP-DEV.md). Gunakan akun DEV; provider Walkie dan pengujian HP belum otomatis selesai karena URL sudah tersedia.

Telepon Tim, Direktori Rekan dan Voice Room sekarang aktif di backend DEV. Baca [status komunikasi dan cara pemeriksaan](docs/communication-dev-parity-20261205.md). Pengujian API telah lulus; suara/video nyata serta penerimaan notifikasi pada HP tetap perlu uji perangkat yang ditunda pemilik.

## Mulai tugas anak magang

1. Baca [daftar tugas dan urutan pengerjaan](TUGAS-ANAK-MAGANG.md), mulai **Tugas 01**.
2. Gunakan [tutorial lengkap VS Code dan Git](TUTORIAL-LENGKAP-VSCODE-GIT-GDAP.txt) untuk mengikuti alur dari clone sampai merge.
3. Baca [hasil pemeriksaan 5 Desember 2026](docs/audit/HASIL-CEK-REPOSITORY-20261205.txt) sebagai snapshot temuan sebelum penugasan.
4. Kirim hasil dengan [format laporan PR](docs/tugas-magang/LAPORAN-TUGAS.md).

Tutorial tugas mencantumkan prasyarat, berkas, langkah, contoh perintah dan kriteria selesai. Persiapan dokumentasi/CI dapat dikerjakan dari laptop anak magang. Hosting HTTPS, secret media dan aturan admin GitHub dikoordinasikan dengan pengelola; tidak perlu menunggu semuanya tersedia untuk mulai Tugas 01.

Mulai dari laptop sendiri: clone repository ini, buka folder hasil clone di VS Code, lalu baca [panduan langkah demi langkah](PANDUAN-ANAK-MAGANG.txt). Panduan mencakup alat yang dipasang, preview web, build APK, masalah umum, dan cara mengirim hasil.

```powershell
git clone https://github.com/hendriknurdiansah5-pixel/gdap-workspace.git
cd gdap-workspace
git switch dev
npm.cmd run build
npm.cmd test
npm.cmd run test:android-source
npm.cmd start
```

Buka http://localhost:4174/ di laptop yang menjalankan perintah tersebut. Akses GitHub privat menggunakan akun pribadi yang sudah diundang; login aplikasi memakai akun DEV terpisah dari pemilik. Tidak perlu akun/password GitHub pemilik.

Build web dan APK tidak memublikasikan GDAP utama. Android memakai ID `id.gdap.woabsensi.dev`. Push ke branch `dev` memicu deploy web DEV di Cloudflare. Build atau deploy yang berhasil bukan bukti audio di HP sudah diuji.

Baca [PETUNJUK-DEV.md](PETUNJUK-DEV.md) untuk mulai, mengirim perubahan, dan alur review menuju GDAP utama.

Backend DEV memiliki salinan data utama yang diizinkan pemilik. Data, foto, akun dan kunci layanan tidak berada di repository. Repository hanya berisi sumber dan perangkat pengujian.
