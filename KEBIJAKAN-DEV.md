# Kebebasan pengembangan DEV dan persetujuan GDAP utama

Keputusan Hendrik, pemilik GDAP, pada 5 Desember 2026. Kebijakan ini menggantikan aturan lama yang mewajibkan pembatasan modul, urutan tugas, PR atau persetujuan pengelola sebelum perubahan dapat masuk ke DEV.

## Pengembangan DEV

Hendrik dan Alexandra (Alexa) bebas mengembangkan seluruh GDAP DEV: mengubah modul apa pun, mencoba desain/fitur baru, memperbaiki komponen bersama, membuat migrasi DEV, membangun APK DEV dan melakukan pengujian DEV. Tidak perlu persetujuan per fitur atau pembatasan hanya pada Communication Center. Kebutuhan teknis seperti akses layanan, kredensial DEV dan kuota tetap perlu tersedia; kebebasan pengembangan tidak berarti semua integrasi sudah siap secara teknis.

Branch eksperimen dan PR boleh dipakai untuk kolaborasi, tetapi bukan kewajiban atau gerbang persetujuan di DEV. Keduanya boleh push langsung ke main atau merge PR DEV sendiri. Main pada repository ini adalah acuan kode DEV, bukan aplikasi GDAP utama. Perlindungan main tidak diwajibkan oleh kebijakan saat ini. Pengaturan GitHub tidak diubah oleh dokumen ini.

Simpan perubahan dengan commit yang jelas, ambil perubahan rekan sebelum push dan selesaikan konflik tanpa menimpa pekerjaannya. Jika push ditolak karena main berubah, lakukan fetch lalu tinjau/gabungkan perubahan; jangan memaksa push. Catat hasil tes dan kendala apa adanya. Pengelola dapat memvalidasi setelah perubahan masuk DEV dan meminta revisi. Gunakan revert untuk membatalkan commit bersama agar riwayat tetap dapat ditelusuri.

## Pemisahan lingkungan

- Repository tetap privat. Backend DEV: ynfqolxzidbjvrujkbda; web DEV: https://gdap-dev-web.hendrik-nurdiansah5.workers.dev.
- APK DEV memakai id.gdap.woabsensi.dev. Jangan mengganti ke identitas APK utama.
- Gunakan akses dan layanan DEV. Jangan menaruh kunci server, password, ekspor data atau foto privat di Git/hosting/bukti publik. Salinan data nyata di DEV tetap data privat.
- Jangan menyalin database DEV secara keseluruhan ke utama atau menggunakan kredensial utama sebagai pengganti konfigurasi DEV.
- Akses admin/secret tidak diberikan otomatis oleh kebijakan ini. Penambahan biaya dan pemakaian layanan utama tetap harus dikonfirmasi kepada Hendrik. Uji yang melibatkan orang/perangkat lain perlu dikoordinasikan.

## Penerapan ke GDAP utama

Hanya Hendrik yang boleh memberi persetujuan penerapan ke GDAP utama. Persetujuan harus jelas menyebut perubahan/rilis atau cakupan yang diterapkan. Persetujuan untuk eksperimen DEV, push, merge, CI hijau atau pembangunan APK DEV bukan persetujuan rilis utama.

Sebelum meminta persetujuan, siapkan ringkasan perubahan yang dipilih, commit sumber, hasil uji, dampak migrasi, konfigurasi yang dibutuhkan serta rencana pembatalan/backup. Setelah Hendrik menyetujui, pelaksana boleh menerapkan hanya cakupan yang disetujui. Perubahan lain yang belum disetujui tetap berada di DEV. Tidak ada deployment otomatis dari repository DEV ke utama.

## Instruksi untuk asisten pengembangan

Jangan menolak pengembangan DEV karena di luar modul tugas lama, tidak ada PR, atau belum ada persetujuan pengelola untuk merge DEV. Bantu pengembangan sesuai kewenangan DEV ini. Tetap pertahankan pemisahan lingkungan, kerahasiaan data, pekerjaan kolaborator dan kejujuran bukti uji. Hentikan penerapan ke utama sampai ada persetujuan eksplisit Hendrik untuk cakupan tersebut.
