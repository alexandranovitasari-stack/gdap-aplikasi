# GDAP DEV

Repository privat: https://github.com/hendriknurdiansah5-pixel/gdap-workspace

Penugasan bertahap dan tutorial per kekurangan tersedia di [TUGAS-ANAK-MAGANG.md](TUGAS-ANAK-MAGANG.md). Tutorial Git lengkap tersedia di [TUTORIAL-LENGKAP-VSCODE-GIT-GDAP.txt](TUTORIAL-LENGKAP-VSCODE-GIT-GDAP.txt). Mulai Tugas 01 sebelum integrasi layanan yang memerlukan pengelola.

Sumber kerja ini mengikuti sumber aktif GDAP, dengan backend `ynfqolxzidbjvrujkbda` yang terpisah dari utama. Salinan awal berisi data pekerjaan dan jaringan nyata yang diizinkan pemilik; perlakukan data tersebut sebagai data privat. Jangan mengunduh, menaruh data/foto di Git, atau membagikannya ke pihak lain. Foto fisik dan integrasi audio memiliki status verifikasi tersendiri.

## Mulai bekerja

1. Pasang Node.js LTS versi 22 atau lebih baru dan Git di laptop sendiri. Terima undangan repository privat memakai akun GitHub pribadi. Clone dengan `git clone https://github.com/hendriknurdiansah5-pixel/gdap-workspace.git`, lalu `cd gdap-workspace`. Panduan rinci: [PANDUAN-ANAK-MAGANG.txt](PANDUAN-ANAK-MAGANG.txt).
2. Buka folder hasil clone di VS Code. Jalankan `npm.cmd run build`.
3. Jalankan `npm.cmd start`, lalu buka `http://localhost:4174/`. Akun uji diberikan pemilik melalui jalur terpisah.
4. Jalankan `npm.cmd test` dan `npm.cmd run test:android-source`. Rangkaian yang memerlukan arsip privat atau APK rilis diperiksa oleh pemilik saat menyiapkan rilis.

Laptop pemilik tidak perlu menyala untuk menjalankan salinan ini. Backend DEV berada di server; internet diperlukan untuk login dan mengakses data. `localhost` menunjuk laptop yang menjalankan preview.

Jika sudah mengedit kode, simpan dan commit perubahan pada branch sendiri sebelum memperbarui `main`. Jangan memakai `reset --hard`, menghapus folder kerja, atau menimpa berkas untuk memaksa pembaruan.

## Mengerjakan fitur dan mengirim hasil

1. Ambil versi terbaru: `git switch main`, kemudian `git pull --ff-only`.
2. Buat branch: `git switch -c fitur/nama-fitur`.
3. Edit sumber dalam `migration/supabase/app-source`, `web`, `functions`, `domain` atau `android`. Jangan mengedit hasil build sebagai sumber utama.
4. Jika membutuhkan database baru, tambahkan file migrasi SQL; uji hanya pada Supabase DEV melalui pengelola. Jangan memasukkan data hasil percobaan ke migrasi.
5. Build, jalankan tes dan uji alur di DEV. Catat langkah, hasil, serta bagian yang belum diuji.
6. Periksa `git diff`; commit hanya perubahan tugas. Push dengan `git push -u origin fitur/nama-fitur`, lalu buat Pull Request ke `main`.
7. Pemilik meninjau kode, migrasi dan hasil uji sebelum menggabungkan. Push atau penggabungan tidak menerbitkan GDAP utama.

## Menerapkan ke GDAP utama

Pengelola mengambil commit yang disetujui, meninjau migrasi, menjalankan pemeriksaan rilis lengkap dan menyiapkan backup. Konfigurasi lingkungan utama serta ID paket APK utamanya tetap milik sumber utama. Terapkan hanya kode fitur dan struktur database yang disetujui. Jangan mengunggah seluruh database DEV atau menyalin konfigurasi DEV ke utama.

Data DEV adalah snapshot, bukan sinkronisasi langsung. Penyegaran data memerlukan koordinasi agar data percobaan tidak tertimpa. Kunci layanan, akun/password uji dan data/foto tidak termasuk repository. Notifikasi ke karyawan, pekerjaan otomatis, dan layanan perangkat utama tidak diaktifkan dari DEV.
