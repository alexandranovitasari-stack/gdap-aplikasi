# Panduan Alexa: VS Code → Cloudflare → APK GDAP DEV

**Alur:** edit sumber di VS Code/Copilot → build dan uji di laptop → commit → push branch tugas → PR masuk ke `dev` → Cloudflare **Ready** → cek Chrome HP → buka ulang APK GDAP DEV.

Panduan ini hanya untuk **GDAP DEV**. Branch `dev` adalah sumber untuk web uji Cloudflare; GDAP Workspace utama dan APK utamanya tidak ikut diperbarui. Panduan tugas lama yang menyebut `main` atau ChatGPT Sites bukan petunjuk deploy Cloudflare saat ini. PR direkomendasikan untuk review, bukan syarat mutlak pengembangan DEV.

## 1. Buka folder Git yang benar

Pasang Git dan Node.js 22 atau lebih baru. Kalau belum punya clone, jalankan dari folder kerja:

```powershell
git clone https://github.com/hendriknurdiansah5-pixel/gdap-workspace.git
cd gdap-workspace
```

Buka folder hasil clone di VS Code, bukan hasil ekstrak ZIP. Di terminal PowerShell, periksa:

```powershell
git remote -v
git branch --show-current
git status --short
```

`origin` harus mengarah ke repo di atas. Jika ada perubahan lokal, **jangan reset atau pindah branch sembarangan**. Lihat bagian [Kalau Copilot sudah mengedit di main](#kalau-copilot-sudah-mengedit-di-main). Kalau sudah punya branch/PR untuk tugas ini, lanjutkan di situ dan cek target PR-nya. Jika mulai pekerjaan baru dan status bersih:

```powershell
git fetch origin
git switch -c alexa/walkie-dev origin/dev
```

Nama branch ini contoh. Pakai nama yang sama pada langkah push, atau ganti dengan nama branch tugasmu.

## 2. Edit sumber dan cek hasil Copilot

Contoh instruksi: “Ubah hanya bagian Walkie Talkie yang ditugaskan. Edit file sumber, bukan hasil build. Jangan ubah Workspace utama atau konfigurasi server. Tunjukkan file yang berubah dan cara mengujinya.”

Buka **Source Control** di VS Code dan klik setiap file untuk melihat perbedaannya. Bila tersedia, gunakan **Keep** hanya untuk perubahan yang diinginkan dan **Undo** untuk edit Copilot yang tidak sesuai. Simpan dengan **Ctrl+S**. Jika Copilot hanya menjawab di chat dan perubahan tak muncul di Source Control, pastikan sarannya benar-benar diterapkan ke file.

Untuk judul/menu, edit sumber dalam `migration/supabase/app-source/`, bukan `index.html` hasil build. Untuk logika Walkie web, mulai dari `migration/supabase/web/walkie-rooms.js`. Jangan edit `migration/supabase/site/dist/` secara manual.

## 3. Build dan uji di laptop

```powershell
npm.cmd run build
$env:GDAP_PREVIEW_PORT = '4175'
npm.cmd start
```

Jalankan preview hanya setelah build sukses. Buka [localhost:4175](http://localhost:4175/) di laptop yang menjalankan preview. Terminal harus menampilkan **BACKEND UJI**. Uji perubahan dengan akun DEV. Kalau port sudah dipakai, hentikan hanya preview lama milikmu dengan **Ctrl+C** di terminal yang menjalankannya, lalu mulai dari clone yang benar. Jangan pakai URL localhost itu di HP.

Untuk perubahan Walkie web, gunakan terminal kedua untuk tes terfokus setelah build:

```powershell
node --test --test-concurrency=1 migration/supabase/tests/walkie-provider.test.mjs migration/supabase/tests/walkie-rooms.test.mjs
```

Simpan catatan bila uji gagal. Build lokal menyiapkan web, belum menayangkannya.

## 4. Commit, push, dan masukkan ke branch dev

Di Source Control, klik **+** hanya pada file yang termasuk tugas. Jangan sertakan hasil build, password, token, ekspor, foto atau data pelanggan. Sebelum commit, cek **Staged Changes** dan jalankan:

```powershell
git diff --cached --check
git diff --cached --stat
```

Jika sudah benar, commit dari Source Control, lalu push:

```powershell
git push -u origin alexa/walkie-dev
```

Di GitHub, buat atau perbarui PR dengan **base `dev`** dan **compare branch tugas**. Periksa **Files changed** supaya yang masuk hanya pekerjaanmu. Jika tidak punya izin merge, minta Hendrik melakukannya. Push branch tugas saja tidak memicu tayangan DEV.

## 5. Tunggu deploy Ready, cek Chrome HP, lalu APK GDAP DEV

1. Sesudah commit masuk `dev`, buka **Cloudflare → Workers & Pages → gdap-dev-web → Deployments**. Cocokkan commit yang masuk ke `dev` lalu tunggu **Ready**. Kalau dashboard tidak bisa diakses, minta Hendrik cek. Kalau gagal, baca log build dulu; jangan nilai APK berdasarkan deployment yang belum selesai.
2. Di Chrome HP, buka [GDAP DEV di Cloudflare](https://gdap-dev-web.hendrik-nurdiansah5.workers.dev/). Login dengan akun DEV dan cek perubahan yang sama.
3. Tutup **GDAP DEV** dari daftar aplikasi terakhir, lalu buka lagi. APK DEV yang sudah menunjuk ke Cloudflare membaca perubahan web dari alamat itu; tidak perlu rebuild atau instal ulang untuk perubahan web biasa. Bila Chrome baru tetapi APK masih lama, pastikan yang dibuka APK DEV (`id.gdap.woabsensi.dev`), bukan APK utama. Jika APK lama masih menunjuk ke ChatGPT Sites, minta APK DEV Cloudflare terbaru dari Hendrik. Jangan uninstall dulu.
4. Untuk Walkie, pakai dua akun DEV di dua perangkat. A tekan bicara, B harus mendengar; lepas tombol, lalu coba arah sebaliknya. Catat commit yang tayang, versi APK, hasil Chrome HP/APK dan uji yang belum dilakukan di [format laporan](LAPORAN-TUGAS.md). Jangan lampirkan kredensial atau data privat.

Cloudflare hanya menayangkan **web**. Perubahan Kotlin/Android, izin native, atau notifikasi native memerlukan build APK DEV tersendiri. Perubahan Edge Functions, migrasi, atau konfigurasi Supabase memerlukan penerapan backend DEV tersendiri. Jangan gunakan kredensial GDAP utama untuk mengganti akses DEV yang belum tersedia.

## Kalau Copilot sudah mengedit di main

- **Belum commit:** simpan file. Di clone yang sama, buat branch penyelamat dengan `git switch -c alexa/simpan-walkie`. Periksa diff, stage lalu commit hanya perubahan tugas, dan catat hash-nya dengan `git log -1 --oneline`.
- **Sudah commit lokal:** jangan push `main`. Cari hash commit tugas dengan `git log --oneline`. Pastikan commit tidak bercampur dengan kerja lain.
- Setelah pekerjaan lain aman dan `git status --short` kosong, buat branch tugas dari `origin/dev` seperti langkah 1. Jalankan `git cherry-pick HASH_COMMIT_TUGAS` dengan hash yang sebenarnya. Kalau konflik atau ada perubahan lain yang tercampur, berhenti dan minta bantuan review. Jangan reset, force-push, atau menyalin seluruh folder. Ulangi build dan cek localhost sebelum membuat PR.
