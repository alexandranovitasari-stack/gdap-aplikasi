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
| URL web HTTPS untuk HP | 5 Desember 2026 | Audit repository 5 Desember 2026 | Masih `https://gdap-team-development.invalid/`; belum dapat dipakai | Pengelola menyiapkan host DEV HTTPS dan mengatur origin |
| API aplikasi | 5 Desember 2026 | Audit dan konfigurasi aplikasi Android | Mengarah ke Supabase DEV, bukan utama | Verifikasi hasil konfigurasi saat URL DEV tersedia |
| Firebase dan push | 5 Desember 2026 | Audit repository 5 Desember 2026 | Konfigurasi Firebase DEV bersifat opsional untuk kompilasi; push belum dapat diuji | Pengelola menyiapkan konfigurasi DEV yang aman bila pengujian diminta |
| Media/Walkie | 5 Desember 2026 | Audit repository 5 Desember 2026 | Provider DEV belum siap; pemeriksaan server mencatat media dan floor belum siap | Pengelola menyiapkan provider DEV dan sinkronisasi gateway/database/klien |
| Pengujian browser lokal | 5 Desember 2026 | [Panduan anak magang](../PANDUAN-ANAK-MAGANG.txt) | Berhasil sebagai web bila build/preview lokal dilaksanakan | Tidak membuktikan audio, GPS atau notifikasi Android berfungsi |

## Status bukti

Bagian bertanda **bukti historis pengelola** berasal dari pemeriksaan pengelola
yang tercatat dalam [hasil audit](audit/HASIL-CEK-REPOSITORY-20261205.txt).
Bagian tersebut tidak boleh ditulis sebagai pengujian pribadi oleh anak magang.

Pemeriksaan anak magang baru dianggap terbukti setelah nama pemeriksaan,
perintah, waktu, hasil dan bukti yang dibersihkan dari data privat dicatat pada
laporan tugas atau PR.
