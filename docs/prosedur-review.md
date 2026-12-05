# Validasi DEV dan persetujuan penerapan utama

Kebijakan aktif: [Kebebasan pengembangan DEV](../KEBIJAKAN-DEV.md), keputusan Hendrik tanggal 5 Desember 2026.

Hendrik dan Alexa bebas mengembangkan semua modul di DEV. Branch/PR bersifat pilihan; push langsung dan self-merge ke main DEV diperbolehkan. Tidak perlu menunggu review pengelola sebelum melanjutkan pengembangan DEV. Review tetap berguna untuk validasi dan revisi sesudahnya.

Jika memakai PR, jelaskan perubahan, hasil pengujian dan bagian yang belum diuji. Jika push langsung, gunakan commit yang jelas dan ringkas hasil uji dalam catatan pekerjaan. Jangan menimpa pekerjaan rekan atau memaksa riwayat bersama. Checks hijau bukan bukti semua fungsi HP/media/push sudah teruji.

Hanya Hendrik menyetujui penerapan ke GDAP utama. Sebelum penerapan, siapkan cakupan perubahan, commit, hasil uji, migrasi, konfigurasi dan rencana pembatalan. Merge DEV tidak berarti rilis utama disetujui. Tidak ada deployment otomatis ke utama.

Catatan audit sebelumnya tentang PR yang self-merge tanpa approval adalah fakta historis, bukan pelanggaran kebijakan DEV yang sekarang berlaku. Penilaian kualitas kode dan bukti pengujian tetap dilakukan terpisah.
