# Ringkasan status GDAP DEV

Dokumen ini diperbarui secara manual. Setiap status perlu menunjuk pada bukti
yang dapat diperiksa dan tanggal bukti tersebut. Status yang tercatat di sini
tidak otomatis berubah ketika kode baru dibuat.

| Komponen | Tanggal bukti | Sumber bukti | Status | Langkah berikutnya |
|---|---|---|---|---|
| Identitas Android | 5 Desember 2026 | Dokumentasi repository dan konfigurasi Android | `id.gdap.woabsensi.dev`, label GDAP DEV | Pastikan ID tidak berubah menjadi paket utama |
| Sumber Android | 5 Desember 2026 | Struktur repository pada pemeriksaan 5 Desember 2026 | Java/Kotlin, manifest, resource dan Gradle Wrapper tersedia | Pertahankan hanya konfigurasi DEV yang nonrahasia |
| Build APK dan lint Android | 4 Desember 2026 | Bukti historis pengelola pada checkout DEV | Pengelola berhasil menjalankan `assembleDebug` dan `lintDebug` | Anak magang harus mencatat sendiri bila nanti menjalankan build/lint |
| Uji pemasangan dan uji fisik APK | 5 Desember 2026 | Audit repository 5 Desember 2026 | Belum ada bukti pemasangan atau uji HP pada checkpoint audit | Pasang APK pada HP uji dan catat hasil login serta fitur yang diuji |
| URL web HTTPS untuk HP | 5 Desember 2026 | [Bukti penerapan web DEV](hosting-dev-20261205.md) | HTTPS DEV tersedia, login API berhasil; login APK fisik belum diuji | Alexa melanjutkan Tugas 03 tahap B pada URL DEV |
| API aplikasi | 5 Desember 2026 | Audit dan konfigurasi aplikasi Android | Mengarah ke Supabase DEV, bukan utama | Verifikasi hasil konfigurasi saat URL DEV tersedia |
| Firebase dan push | 5 Desember 2026 | [Pemisahan konfigurasi DEV](hosting-dev-20261205.md) | Push browser DEV dinonaktifkan; Firebase DEV belum siap, inbox tetap mengikuti hak akun | Pengelola menyiapkan Firebase DEV bila pengujian push diminta |
| Media/Walkie | 5 Desember 2026 | Audit repository 5 Desember 2026 | Provider DEV belum siap; pemeriksaan server mencatat media dan floor belum siap | Pengelola menyiapkan provider DEV dan sinkronisasi gateway/database/klien |
| Pengujian browser lokal | 5 Desember 2026 | [Laporan PR Alexa #11](https://github.com/hendriknurdiansah5-pixel/gdap-workspace/pull/11) | Preview HTTP 200 dilaporkan; login browser belum dibuktikan pada laporan tersebut | Uji login/logout terpisah dari keberhasilan server preview |

## Status bukti

Bagian bertanda **bukti historis pengelola** berasal dari pemeriksaan pengelola
yang tercatat dalam [hasil audit](audit/HASIL-CEK-REPOSITORY-20261205.txt).
Bagian tersebut tidak boleh ditulis sebagai pengujian pribadi oleh anak magang.

Pemeriksaan anak magang baru dianggap terbukti setelah nama pemeriksaan,
perintah, waktu, hasil dan bukti yang dibersihkan dari data privat dicatat pada
laporan tugas atau PR.
