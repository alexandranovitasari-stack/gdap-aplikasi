# Tugas 05 — Konfirmasi aturan branch main dan review

**Penanggung jawab:** Hendrik sebagai admin repository. Alexandra membantu mencatat hasil dan mencoba alur PR. Ini bukan tugas yang membutuhkan pemberian kredensial pemilik kepada anak magang.

## Temuan dan tujuannya

Audit mengembalikan `protected=false`; endpoint detail aturan memberi HTTP 403. Karena itu audit tidak menyimpulkan seluruh aturan efektif tersedia/terbaca. Tujuannya memastikan kebijakan review yang dipilih pemilik benar-benar berlaku pada repository privat.

## Langkah pengelola

1. Login GitHub sebagai pemilik, buka repository GDAP yang benar dan pastikan tetap **Private**.
2. Buka Settings dan periksa Rules/Rulesets atau Branches sesuai tampilan akun. Cari aturan yang mencakup `main`. Catat aturan yang aktif, bukan hanya formulir yang belum disimpan.
3. Jika fitur tersedia dalam paket saat ini, tinjau aturan berikut dengan mempertimbangkan dua orang yang bekerja: wajib PR, minimal satu reviewer yang berbeda dari pembuat PR, pemeriksaan yang disyaratkan, serta pencegahan force push/penghapusan main. Pilih nama check yang benar-benar ada di run Actions, bukan nama tebakan.
4. CI Android dari Tugas 02 memakai filter path. Jangan langsung mewajibkan check yang tidak berjalan pada PR dokumen karena PR dapat tertahan menunggu check yang tidak akan muncul. Tentukan workflow/check yang selalu terbit, atau sesuaikan pemicu/status agregat terlebih dahulu.
5. Jika fitur tidak tersedia pada paket privat yang dipakai, catat batas itu. **Jangan mengubah repository menjadi publik atau menaikkan paket berbayar tanpa keputusan pemilik.** Gunakan review manual dan catat bahwa pengaman teknis belum ditegakkan, bukan mengklaim protected.
6. Catat pengecualian/bypass admin jika ada. Jangan menghapus akses anggota tim atau membuat aturan yang tidak dimengerti hanya untuk mengubah indikator menjadi hijau.

## Verifikasi tanpa mengganggu pekerjaan

Gunakan PR dokumentasi uji yang disepakati. Periksa persyaratan review/check pada halaman PR. Jangan melakukan percobaan force push atau penghapusan main untuk menguji larangan. Jika aturan membutuhkan pengujian perilaku lebih jauh, lakukan pada repository/branch uji yang ditinjau pengelola.

Alexandra dapat membuka PR dan Hendrik meninjau. Bila Hendrik membuat PR, jangan menganggap approval sendiri memenuhi syarat reviewer berbeda. Aturan harus cocok dengan workflow tim sebenarnya.

## Hasil yang dikirim

Buat PR dokumentasi `docs/aturan-main.md` pada branch `dokumentasi/aturan-main-hendrik`, mencatat:

- Tanggal pemeriksaan, repository dan branch yang dicakup.
- Nama aturan/status aktif, reviewer/check yang diwajibkan.
- Tautan PR uji dan hasil yang diamati.
- Batas akses/paket, bypass yang memang ada, dan bagian yang belum terbukti.
- Jika hanya prosedur manual: tuliskan itu secara eksplisit.

Screenshot tidak memuat token atau informasi akun privat. Perubahan aturan GitHub tidak otomatis tercatat dalam commit, jadi bukti pengaturan dan PR dokumentasi perlu dibedakan.

Selesai berarti kebijakan terkonfirmasi dan dilaporkan jujur; bukan sekadar dokumen mengatakan main terlindungi.

Rujukan: [protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
