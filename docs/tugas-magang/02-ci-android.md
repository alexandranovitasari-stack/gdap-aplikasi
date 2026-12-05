# Tugas 02 — Otomatisasi build dan lint APK DEV

**Pelaksana:** Alexandra. **Branch:** `ci/android-dev-alexandra`. Mulai setelah PR Tugas 01 selesai atau pada clone bersih dari `main` terbaru. Tugas ini bisa dikerjakan sebelum host web DEV atau LiveKit tersedia.

## Tujuan

Checks GitHub saat ini memeriksa web dan keberadaan sumber Android. Tambahkan workflow yang benar-benar menjalankan `assembleDebug` dan `lintDebug` untuk APK DEV, tanpa konfigurasi Firebase/keystore utama dan tanpa deployment.

## Tutorial

1. Pada terminal akar proyek, periksa `git status`. Jika bersih:

   ```powershell
   git switch main
   git pull --ff-only origin main
   git switch -c ci/android-dev-alexandra
   ```

2. Baca `.github/workflows/dev-checks.yml`. Pertahankan pemeriksaan web yang ada.
3. Buka [contoh workflow](contoh-android-dev.yml.txt). Salin isinya ke berkas **baru** `.github/workflows/android-dev.yml`. Contoh ini belum diaktifkan oleh unggahan dokumen; baru berjalan jika workflow dibuat dan dikirim melalui PR.
4. Pahami langkahnya: checkout sumber; Node 22; JDK 25; Android SDK; pemeriksaan target DEV; kemudian Gradle Wrapper. SHA action pada contoh diperiksa pada 5 Desember 2026. Jangan mengganti ke action pihak lain tanpa meninjau sumbernya.
5. Baca lagi `migration/supabase/android/gradle.properties` dan `app/build.gradle`: target harus backend DEV dan `id.gdap.woabsensi.dev`.
6. Jika Android Studio/SDK sudah tersedia di laptop, uji lokal sesuai [panduan Android](../../DEV-ANDROID.md) dan [tutorial lengkap](../../TUTORIAL-LENGKAP-VSCODE-GIT-GDAP.txt). Jika belum tersedia, catat **uji lokal Android belum dilakukan**, lalu gunakan hasil run CI sebagai bukti tersendiri. Jangan mengklaim sudah menguji HP.
7. Pada terminal akar proyek:

   ```powershell
   git diff --check
   npm.cmd run test:android-source
   git add .github/workflows/android-dev.yml
   git --no-pager diff --cached
   git commit -m "Tambahkan pemeriksaan build dan lint APK DEV"
   git push -u origin ci/android-dev-alexandra
   ```

8. Buat PR ke `main`. Buka tab Checks/Actions dan run **Android DEV**, tunggu selesai. Run awal bisa lebih lama karena mengunduh SDK/dependensi.
9. Jika merah, buka langkah yang gagal dan ambil pesan kesalahannya. Perbaiki pada branch yang sama, commit/push lagi. Jangan menggunakan `continue-on-error`, `|| true`, menonaktifkan lint, atau menghapus tes sebagai pengganti perbaikan.

## Hasil yang harus dikirim

- PR hanya berisi workflow dan dokumen pendukung tugas ini bila diperlukan.
- Tautan run Actions, commit yang diuji, dan log akhir Gradle `BUILD SUCCESSFUL`.
- Keterangan jelas: CI menghasilkan build debug; belum membuktikan login/audio HP.
- Jika ada warning, sebutkan ringkas; jika ada error, belum dinyatakan selesai.

## Kriteria selesai

- Workflow terpicu pada PR perubahan Android/workflow, push relevan ke main, dan bisa dijalankan manual setelah tersedia di default branch.
- `assembleDebug` serta `lintDebug` lulus pada sumber PR yang sama.
- Pemeriksaan web lama tetap lulus.
- Tidak ada secret/Firebase utama/keystore utama, penerbitan APK otomatis atau perubahan application ID utama.

Contoh sengaja tidak mengunggah APK sebagai artifact. Jika nanti perlu distribusi APK internal, kebijakan akses, masa simpan, identitas versi dan hasil pengujiannya ditentukan pengelola melalui tugas terpisah.

Rujukan: [setup-java](https://github.com/actions/setup-java), [setup-android](https://github.com/android-actions/setup-android), [sdkmanager](https://developer.android.com/tools/sdkmanager).
