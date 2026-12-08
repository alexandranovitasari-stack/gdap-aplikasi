# Rencana hosting web DEV

Pembaruan pengelola 5 Desember 2026: host HTTPS sudah diterbitkan di https://gdap-dev-team.movingdrum16.chatgpt.site. Bagian di bawah merekam rencana Alexa sebelum penerapan; bukti penerapan lama ada di [arsip ChatGPT Sites](hosting-dev-20261205.md); alur hosting aktif ada di [panduan Cloudflare](tugas-magang/PANDUAN-TAYANG-GDAP-DEV.md). Jangan membaca butir "belum disediakan" historis sebagai status saat ini.

## Status

- Tahap persiapan A: siap
- Hosting HTTPS: belum disediakan
- URL valid untuk browser/HP: belum tersedia
- API target: Supabase DEV `ynfqolxzidbjvrujkbda`
- Lingkungan: staging/DEV
- Identitas aplikasi Android: `id.gdap.woabsensi.dev`

## Sumber muatan

Build web berhasil dijalankan pada branch
`fitur/web-dev-https-alexandra`.

Frontend yang menjadi calon muatan hosting adalah:

- `migration/supabase/site/dist`

Berikut bukan muatan hosting:

- database atau ekspor Supabase
- foto, data pelanggan dan cache
- `migration/supabase/functions`
- `migration/supabase/android`
- node_modules, `.gradle`, `.kotlin`, build Gradle dan APK
- `google-services.json`, keystore atau secret server

## Konfigurasi hasil build

`migration/supabase/site/dist/config.js` harus menunjuk ke:

- RPC: `https://ynfqolxzidbjvrujkbda.supabase.co/functions/v1/gdap-compatible`
- `environment: 'staging'`
- `backend: 'supabase'`
- label aplikasi: `GDAP DEV`

Konfigurasi tersebut tidak boleh diganti manual pada hasil build. Jika nilai
target berubah, perbarui sumber build dan jalankan `npm.cmd run build` ulang.

## Verifikasi sebelum penerapan

Pemilik atau peninjau harus memeriksa:

1. Hanya isi frontend `site/dist` yang akan diterapkan.
2. Tidak ada foto, data pelanggan, password, token, private key atau secret.
3. Sertifikat HTTPS valid dan URL dapat dibuka di laptop serta HP.
4. Label DEV terlihat pada halaman.
5. Login/logout mempergunakan akun DEV.
6. RPC tetap mengarah ke Supabase DEV.
7. Origin yang diperbolehkan server hanya mencakup URL DEV yang disetujui.
8. APK tidak memuat aplikasi utama atau URL utama.

## Prasyarat pengelola

Pengelola menyediakan:

- URL HTTPS DEV yang valid
- Penerapan frontend yang ditinjau
- Sinkronisasi origin pada layanan DEV
- Akun DEV untuk pengujian
- Informasi host/port hanya bila diperlukan oleh konfigurasi Android

Pengelola tidak perlu membagikan secret atau password di issue, chat,
screenshot atau repository.

## Fallback dan kegagalan

Jika URL belum tersedia atau sertifikat tidak valid:

- preview lokal tetap dapat dipakai di `http://localhost:4174/`
- APK tidak boleh dinyatakan membuka halaman kerja
- tidak boleh mengganti URL DEV dengan URL produksi utama
- jangan mengubah CORS menjadi semua origin sebagai jalan pintas

Jika login gagal di browser atau HP, catat:

- URL yang digunakan
- status HTTP dan nama endpoint yang gagal
- origin browser
- label DEV yang terlihat
- commit frontend dan versi APK

Jangan mencantumkan token, password, QR login atau data pelanggan.

## Uji APK setelah URL tersedia

Setelah pengelola memberikan URL HTTPS DEV yang diverifikasi:

```powershell
cd .\migration\supabase\android
$gdapDevWebUrl = Read-Host "Tempel URL HTTPS DEV yang diberikan pengelola"
$gdapDevWebUrl
.\gradlew.bat assembleDebug lintDebug "-PwoWebUrl=$gdapDevWebUrl" --max-workers=1
```

Pemeriksaan yang wajib dilakukan:

- `output-metadata.json` memiliki `applicationId: id.gdap.woabsensi.dev`
- halaman HTTPS dapat dibuka dari laptop dan HP
- login/logout berhasil memakai akun DEV
- RPC tetap menunjuk ke Supabase DEV
- tidak ada klaim uji audio, GPS, push atau Walkie hanya berdasarkan login
