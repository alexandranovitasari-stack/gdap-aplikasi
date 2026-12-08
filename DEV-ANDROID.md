> Pembaruan 6 Desember 2026: [Walkie DEV 0.9.20 dan petunjuk uji awal](docs/walkie-uji-dev-20261206.md). Mode uji DEV sudah aktif; bukti HP/audio nyata tetap menunggu pengujian.

# APK GDAP DEV

Identitas paket DEV adalah `id.gdap.woabsensi.dev` dengan nama aplikasi **GDAP DEV**.
Aplikasi utama memakai identitas yang terpisah; jangan mengganti atau menyalin
konfigurasi utama ke paket DEV.

## Status yang sudah terbukti

| Bagian | Status |
|---|---|
| Sumber Android | Java/Kotlin dan Gradle Wrapper tersedia di repository |
| Build/lint Android | Pengelola berhasil menjalankan `assembleDebug` dan `lintDebug` pada checkout DEV tanggal 4 Desember 2026 |
| API | `woApiUrl` mengarah ke proyek Supabase DEV, bukan proyek utama |
| Firebase | Opsional untuk kompilasi; konfigurasi Firebase DEV diperlukan untuk menguji push |
| Sumber bukti terbaru | [Ringkasan status DEV](docs/status-dev.md) |

## Kesiapan yang belum terbukti

- Web DEV tersedia di https://gdap-dev-web.hendrik-nurdiansah5.workers.dev dan
  `woWebUrl` pada sumber sudah diperbarui. [Panduan uji APK DEV Cloudflare](docs/tugas-magang/PANDUAN-TAYANG-GDAP-DEV.md)
  mencatat pemeriksaan halaman login dan API; instalasi/login APK fisik
  dengan URL baru masih perlu diuji oleh Alexa.
- Provider media/Walkie DEV belum siap pada pemeriksaan 5 Desember 2026.
- APK belum dibuktikan dipasang pada HP fisik dalam pemeriksaan checkpoint
  tersebut.
- Login APK, GPS, notifikasi, audio dan giliran Walkie belum dinyatakan lulus
  sampai dilakukan pengujian perangkat nyata.

## Cara membangun di laptop

Persiapan Android dilakukan melalui Android Studio dan SDK Platform 37.
Gradle Wrapper sudah disertakan, sehingga Gradle global tidak diperlukan.

```powershell
cd .\migration\supabase\android
.\gradlew.bat assembleDebug --max-workers=1
.\gradlew.bat lintDebug --max-workers=1
```

APK universal dihasilkan pada
`app/build/outputs/apk/debug/app-universal-debug.apk` relatif terhadap folder
Android.

Keberhasilan build atau lint membuktikan bahwa sumber dapat dikompilasi.
Keberhasilan itu belum membuktikan URL web dapat dibuka, login berfungsi,
Firebase menerima push, atau provider audio siap digunakan.

Untuk status bagian lain dan bukti terverifikasi terbaru, lihat
[Ringkasan status DEV](docs/status-dev.md).
