# Status aturan branch main

Tanggal pemeriksaan: 5 Desember 2026

Repository: `hendriknurdiansah5-pixel/gdap-workspace`

Branch yang dicakup: `main`

## Ringkasan

Pemeriksaan sampai checkpoint ini belum membuktikan bahwa branch `main`
memiliki aturan perlindungan GitHub yang aktif. Hasil pemeriksaan awal
mencatat `protected=false` dan endpoint detail aturan tidak dapat dibaca
dengan akses yang digunakan saat itu.

## Bukti yang dapat diperiksa

| Bukti | Status |
|---|---|
| Audit awal | Mengindikasikan `protected=false`; detail aturan mengalami HTTP 403 |
| PR `#11` Tugas 01 | Merged ke `main` |
| PR `#12` Tugas 02 | Merged ke `main`; CI Android 3/3 lulus |
| PR `#13` Tugas 03 | Merged ke `main` |
| PR `#14` Tugas 04 | Merged ke `main` |
| Reviewer pada PR historis | Tidak ada approval atau reviewer yang tercatat pada snapshot awal |
| Pemeriksaan pengaturan admin | Belum diselesaikan karena akun yang membuka browser tidak memiliki akses pengaturan yang dapat dibaca |

## Pemeriksaan yang perlu dilakukan admin

Pemilik/Hendrik sebagai admin repository perlu memeriksa:

1. Repository tetap privat.
2. Rules/Rulesets atau Branches mencakup pola `main`.
3. Apakah pull request wajib.
4. Minimal jumlah reviewer yang berbeda dari pembuat PR.
5. Pemeriksaan GitHub Actions yang diwajibkan, bukan nama tebakan.
6. Check Android yang akan muncul pada PR yang mengubah Android/workflow.
7. Pencegahan force-push dan penghapusan `main`.
8. Bypass/admin exception yang berlaku.
9. Keterbatasan paket jika ruleset tidak tersedia.

Pemeriksaan Android harus membedakan workflow yang selalu berjalan dan
workflow yang hanya berjalan untuk PR perubahan Android. Jangan mewajibkan
check path-filtered sebagai check wajib pada PR yang tidak memicu jalurnya.

## Verifikasi tanpa percobaan destruktif

Gunakan PR dokumentasi uji yang sudah ditinjau. Jangan mencoba force push atau
penghapusan `main`. Periksa halaman PR untuk persetujuan, check dan status
merge. Jika aturan membutuhkan perilaku lebih lanjut, gunakan repository atau
branch uji yang ditinjau pemilik.

## Hasil sementara

- Tidak ada bukti yang cukup untuk menyebut `main` terlindungi saat ini.
- Tidak ada approval reviewer yang dapat digunakan sebagai bukti perlindungan
  review pada snapshot awal.
- Proses merge PR yang sudah dilakukan tidak otomatis membuktikan aturan
  branch yang aktif.
- Dokumen ini tidak mengubah pengaturan GitHub.

## Langkah penutup

Admin perlu mencatat tanggal, nama aturan, target `main`, reviewer/check wajib,
bypass, batas paket dan hasil PR uji. Screenshot tidak boleh memuat token atau
akun privat.
