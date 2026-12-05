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

Kebijakan terbaru: [KEBIJAKAN-DEV.md](KEBIJAKAN-DEV.md). Hendrik dan Alexa bebas mengembangkan semua modul DEV. Branch/PR opsional; keduanya boleh push langsung atau merge ke main DEV tanpa persetujuan terpisah. Pengembangan tidak harus mengikuti urutan tugas lama.

1. Periksa git status dan simpan pekerjaan sebelum mengambil perubahan rekan. Jangan reset --hard atau force-push untuk melewati konflik.
2. Edit sumber dalam migration/supabase/app-source, web, functions, domain atau android. Branch eksperimen boleh dipakai jika ingin memisahkan percobaan.
3. Tambahkan migrasi untuk perubahan database dan uji hanya pada DEV dengan akses yang tersedia. Koordinasikan akses/secret bila belum tersedia, tanpa memakai kredensial utama.
4. Build, jalankan tes yang sesuai, lalu catat hasil dan bagian yang belum diuji.
5. Periksa git diff dan berkas baru sebelum commit. Kirim commit dengan push biasa; bila remote berubah, fetch lalu tinjau/gabungkan perubahan rekan dahulu.
6. PR boleh digunakan untuk diskusi. Validasi dan revisi dapat dilakukan setelah perubahan masuk DEV. Push/merge tidak menerbitkan GDAP utama.

## Menerapkan ke GDAP utama

Hanya Hendrik yang boleh memberi persetujuan penerapan ke GDAP utama. Persetujuan harus menyebut cakupan perubahan/rilis yang akan diterapkan. Pengelola mengambil commit yang disetujui Hendrik, meninjau migrasi, menjalankan pemeriksaan rilis lengkap dan menyiapkan backup. Konfigurasi lingkungan utama serta ID paket APK utamanya tetap milik sumber utama. Terapkan hanya kode fitur dan struktur database yang disetujui. Jangan mengunggah seluruh database DEV atau menyalin konfigurasi DEV ke utama.

Data DEV adalah snapshot, bukan sinkronisasi langsung. Penyegaran data memerlukan koordinasi agar data percobaan tidak tertimpa. Kunci layanan, akun/password uji dan data/foto tidak termasuk repository. Notifikasi ke karyawan, pekerjaan otomatis, dan layanan perangkat utama tidak diaktifkan dari DEV.
