# Tugas melengkapi GDAP DEV

Tanggal penugasan: 5 Desember 2026. Pelaksana utama: **Alexandra**, akun GitHub `alexandranovitasari-stack`. Pengelola/reviewer: **Hendrik**.

Mulai dari **Tugas 01** saja. Setelah PR pertama diperiksa dan digabungkan, lanjut tugas berikutnya. Tidak perlu menyelesaikan semua tugas sekaligus.

## Bahan yang dibaca

- [Tutorial lengkap VS Code dan Git](TUTORIAL-LENGKAP-VSCODE-GIT-GDAP.txt): penjelasan perintah, hasil, dan penanganan error.
- [Hasil pemeriksaan](docs/audit/HASIL-CEK-REPOSITORY-20261205.txt): snapshot sebelum penugasan, pada commit `e386dd2`. Temuannya bukan status yang otomatis berubah ketika suatu tugas selesai.
- [Petunjuk DEV](PETUNJUK-DEV.md): lokasi sumber, akun, dan alur review.
- [Format laporan](docs/tugas-magang/LAPORAN-TUGAS.md): isi pada deskripsi PR.

## Urutan dan hasil yang diminta

| Urutan | Tugas dan tutorial | Pelaksana | Bisa mulai? | Bukti selesai |
|---|---|---|---|---|
| 01 | [Perbaiki dokumentasi Android](docs/tugas-magang/01-dokumentasi-android.md) | Alexandra | Ya | PR dokumen yang membedakan build, konfigurasi, dan uji HP |
| 02 | [Tambahkan CI build/lint Android](docs/tugas-magang/02-ci-android.md) | Alexandra | Sesudah 01 | Workflow menjalankan Gradle dan lulus di GitHub |
| 03 | [Siapkan web DEV HTTPS dan uji APK](docs/tugas-magang/03-web-dev-https.md) | Alexandra + Hendrik | Persiapan lokal bisa; hosting perlu pengelola | URL DEV valid dan laporan login APK, tanpa memakai utama |
| 04 | [Selaraskan layanan audio/Walkie](docs/tugas-magang/04-audio-walkie.md) | Alexandra + Hendrik | Analisis/mock bisa; uji nyata perlu provider DEV | PR integrasi, tes dan uji giliran dua perangkat |
| 05 | [Periksa perlindungan main](docs/tugas-magang/05-perlindungan-main.md) | Hendrik; Alexandra membantu verifikasi | Paralel | Catatan aturan yang benar-benar berlaku atau kendala paket GitHub |

Tugas 03/04 bukan perintah membeli layanan, membagikan secret, atau mengubah server utama. Alexandra menyiapkan kode, konfigurasi nonrahasia, dan laporan; pengelola menangani akses admin, secret server dan penerapan DEV yang diperlukan. Jika suatu prasyarat belum tersedia, lanjutkan pekerjaan yang independen dan laporkan bagian yang menunggu.

## Memulai di laptop sendiri

Gunakan terminal kedua di VS Code; terminal `npm.cmd start` tetap berjalan untuk preview.

```powershell
git status
```

Jika masih ada perubahan, simpan sesuai tutorial lengkap sebelum berpindah branch. Bila sudah bersih:

```powershell
git switch main
git pull --ff-only origin main
git switch -c dokumentasi/status-android-dev-alexandra
```

Jika nama branch tersebut sudah ada, jangan menghapusnya. Periksa apakah itu pekerjaan Tugas 01 yang sedang dilanjutkan. Branch tugas lain tercantum dalam masing-masing tutorial.

## Aturan kerja sederhana

1. Satu tugas, satu branch, satu PR. Jangan menumpuk lima tugas ke satu PR.
2. Edit sumber, simpan, uji sesuai perubahan, kemudian periksa `git diff`.
3. `git add` hanya berkas tugas, periksa `git diff --cached`, commit, push.
4. Isi deskripsi PR menggunakan laporan. Bukti yang belum ada ditulis **belum diuji**, bukan dicentang lulus.
5. Berikan tautan PR kepada pengelola. Merge dan penerapan utama merupakan tahap terpisah.
6. Setelah merge, simpan pekerjaan lokal, ambil `main` terbaru, lalu buat branch tugas berikutnya.

Repository tetap privat. Data/foto DEV merupakan snapshot privat dan tidak boleh dimasukkan ke commit, screenshot publik, atau artefak hosting. Akun GitHub, akun login DEV, dan kredensial provider adalah tiga hal berbeda.

## Target pertama

Alexandra cukup mengirim PR Tugas 01: perbaiki `DEV-ANDROID.md` dan buat ringkasan status. Tugas ini **tidak memerlukan Android Studio, HP, akses Supabase admin, atau API secret**. Panduan langkah demi langkah tersedia pada tautan Tugas 01 di atas.
