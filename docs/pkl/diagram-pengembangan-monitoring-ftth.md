# Diagram Pengembangan Aplikasi Monitoring dan Manajemen Jaringan FTTH

Dokumen ini memuat flowchart proses pengembangan fitur dan diagram blok sistem berdasarkan rancangan yang diberikan.

## 1. Flowchart Pengembangan Fitur

```mermaid
flowchart TD
    A([Mulai]) --> B[Identifikasi kebutuhan karyawan]
    B --> C[Analisis aplikasi yang tersedia]
    C --> D[Identifikasi fitur yang perlu dikembangkan]
    D --> E[Penambahan dan penyempurnaan fitur]
    E --> F[Pengujian fitur]
    F --> G{Fitur berjalan sesuai kebutuhan?}
    G -- Tidak --> H[Perbaikan fitur]
    H --> F
    G -- Ya --> I[Implementasi fitur]
    I --> J([Selesai])
```

**Penjelasan:** Proses dimulai dengan mengidentifikasi kebutuhan karyawan dan menganalisis aplikasi yang sudah tersedia. Fitur yang perlu dikembangkan kemudian ditambahkan atau disempurnakan, lalu diuji. Jika belum sesuai kebutuhan, fitur diperbaiki dan diuji kembali. Jika sudah sesuai, fitur diimplementasikan ke dalam aplikasi.

## 2. Diagram Blok Sistem

```mermaid
flowchart LR
    A[Karyawan] --> B[Aplikasi Monitoring dan Manajemen FTTH]
    B --> C[Data Jaringan]
    B --> D[GIS]
    B --> E[Auto-Dispatch NOC]
    C --> F[Informasi Monitoring Jaringan]
    D --> F
    E --> F
    F --> G[Pengelolaan Jaringan]
```

**Penjelasan:** Karyawan menggunakan aplikasi Monitoring dan Manajemen Jaringan FTTH. Aplikasi mengelola data jaringan serta komponen GIS dan Auto-Dispatch NOC. Informasi dari komponen tersebut disajikan sebagai informasi monitoring jaringan untuk mendukung pengelolaan jaringan.

## 3. Ruang Lingkup

Diagram ini menggambarkan rancangan alur pengembangan dan hubungan komponen sistem. Detail teknis implementasi, sumber data, integrasi GIS, serta mekanisme Auto-Dispatch NOC perlu disesuaikan dengan fitur yang benar-benar tersedia dan dikembangkan pada aplikasi.