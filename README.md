# GDAP DEV

Mulai dari laptop sendiri: clone repository ini, buka folder hasil clone di VS Code, lalu baca [panduan langkah demi langkah](PANDUAN-ANAK-MAGANG.txt). Panduan mencakup alat yang dipasang, preview web, build APK, masalah umum, dan cara mengirim hasil.

```powershell
git clone https://github.com/hendriknurdiansah5-pixel/gdap-workspace.git
cd gdap-workspace
npm.cmd run build
npm.cmd test
npm.cmd run test:android-source
npm.cmd start
```

Buka http://localhost:4174/ di laptop yang menjalankan perintah tersebut. Akses GitHub privat menggunakan akun pribadi yang sudah diundang; login aplikasi memakai akun DEV terpisah dari pemilik. Tidak perlu akun/password GitHub pemilik.

Build web dan APK tidak memublikasikan GDAP utama. Android memakai ID `id.gdap.woabsensi.dev`. URL web HTTPS DEV untuk HP dan provider Walkie Talkie masih perlu disiapkan; keberhasilan build belum berarti audio atau halaman kerja HP sudah diuji.

Baca [PETUNJUK-DEV.md](PETUNJUK-DEV.md) untuk mulai, mengirim perubahan, dan alur review menuju GDAP utama.

Backend DEV memiliki salinan data utama yang diizinkan pemilik. Data, foto, akun dan kunci layanan tidak berada di repository. Repository hanya berisi sumber dan perangkat pengujian.
