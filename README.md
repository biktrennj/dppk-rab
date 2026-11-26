# E-Perencanaan 2027 — Sistem Informasi DPPK & RAB Terintegrasi Google Sheets

Aplikasi web modern berbasis **Vanilla ES6 Modules** (tanpa perlu proses build rumit, siap langsung di-deploy ke **GitHub Pages**) yang terhubung langsung dengan database **Google Spreadsheet** untuk pengelolaan **DPPK (Dokumen Perencanaan Program dan Kegiatan)** serta **RAB (Rencana Anggaran Belanja)** secara multi-user.

---

## Arsitektur Kode Modular (Setiap Fitur Terpisah di Filenya Masing-Masing)

Struktur proyek dirancang modular agar mudah dipelihara dan di-update per fitur tanpa mengubah satu file besar:

```text
perencanaan2027/
├── index.html                          # Shell utama aplikasi (Sidebar, Topbar, Container View)
├── README.md                           # Dokumentasi arsitektur & panduan deployment
├── google-apps-script/
│   └── Code.gs                         # Backend Google Apps Script untuk akses Read/Write Multi-User ke Google Sheets
├── css/
│   ├── variables.css                   # Design tokens (palet warna, font, shadow, radius)
│   ├── layout.css                      # Tata letak responsif (Sidebar, Topbar, Main Content)
│   └── components.css                  # Komponen UI (Tabel, Kartu KPI, Modal, Date Keeper, Toast)
└── js/
    ├── app.js                          # Entry point & Router navigasi antar tab
    ├── config/
    │   └── constants.js                # Konfigurasi ID Google Sheet & Seed Data awal dari Spreadsheet
    ├── state/
    │   └── store.js                    # State management terpusat & rumus otomatis DPPK <-> RAB
    ├── services/
    │   └── googleSheetsService.js      # Integrasi 2 arah Google Sheets (JSONP Public Read & Apps Script Write + CSV Export)
    ├── utils/
    │   └── formatters.js               # Pemformatan Rupiah, angka, dan parser tanggal Bahasa Indonesia
    ├── components/
    │   ├── modal.js                    # Komponen dialog modal reusable
    │   ├── datePicker.js               # Komponen Multi-Date Picker (Date Keeper) untuk jadwal kegiatan
    │   └── toast.js                    # Komponen notifikasi toast
    └── features/
        ├── dashboardView.js            # Fitur 1: Ringkasan KPI, grafik proporsi anggaran, & alur kerja
        ├── dppkView.js                 # Fitur 2: Tabel & Form DPPK (Satker -> Sub Satker -> Program -> Kegiatan + Multi-Date)
        ├── rabView.js                  # Fitur 3: Tabel & Form RAB (Semua Waktu, Beberapa Tanggal, atau 1 Tanggal Spesifik)
        ├── masterDataView.js           # Fitur 4: Pengelolaan Master Satker, Sub Satker, & Katalog Harga Item Belanja
        └── syncSettingsView.js         # Fitur 5: Konfigurasi koneksi Google Sheets & panduan instalasi Apps Script
```

---

## Rumus & Logika Bisnis yang Diimplementasikan

1. **DPPK (Dokumen Perencanaan Program dan Kegiatan)**:
   - Pilih **Satuan Kerja** $\rightarrow$ otomatis memfilter pilihan **Sub Satuan Kerja**.
   - Tambah **Program** induk.
   - Tambah **Kegiatan** (1 Program dapat memiliki banyak Kegiatan) beserta **Indikator Capaian** dan **Sasaran**.
   - **Multi-Date Keeper (`Waktu Pelaksanaan`)**: Dapat memilih 1 tanggal, banyak tanggal sekaligus, atau menggunakan generator jadwal rutin bulanan. Jumlah tanggal ini otomatis menjadi acuan **Frekuensi** di RAB.
   - **Anggaran DPPK**: Dihitung otomatis (`SUMIFS`) dari seluruh rincian item belanja kegiatan tersebut di RAB.

2. **RAB (Rencana Anggaran Belanja)**:
   - Pilih **Detail Kegiatan** dari DPPK.
   - Pilih **Mode Waktu Pelaksanaan**:
     - **Semua Waktu Pelaksanaan**: Jika setiap tanggal pelaksanaan menggunakan item belanja yang sama, cukup buat 1 baris RAB untuk seluruh tanggal (Frekuensi otomatis = jumlah seluruh tanggal kegiatan).
     - **Pilih Beberapa Tanggal**: Jika dari $N$ kali pelaksanaan hanya beberapa tanggal yang itemnya sama, centang tanggal-tanggal tersebut (Frekuensi otomatis = jumlah tanggal yang dicentang).
     - **1 Tanggal Spesifik**: Jika pada salah satu waktu pelaksanaan terdapat item belanja yang berbeda sendiri (Frekuensi otomatis = `1 Kali`).
   - Rumus otomatis:
     $$\text{Volume} = \text{Kuantitas} \times \text{Frekuensi}$$
     $$\text{Jumlah} = \text{Volume} \times \text{Harga Satuan}$$

---

## Cara Deploy ke GitHub Pages & Menghubungkan Google Sheets

1. **Push ke Repository GitHub**:
   - Upload seluruh isi folder ini ke repository GitHub Anda.
   - Buka **Settings** $\rightarrow$ **Pages** $\rightarrow$ pilih branch `main` (root `/`) lalu klik **Save**.
2. **Aktifkan Multi-User Write di Google Spreadsheet**:
   - Buka Google Spreadsheet Anda: `https://docs.google.com/spreadsheets/d/10iq3XGGjIlgOYo08WsIVDma_EdIo_V4_3Mn8vlfrsyg/edit`
   - Klik **Extensions** $\rightarrow$ **Apps Script**.
   - Salin kode dari file `google-apps-script/Code.gs` (atau salin langsung dari menu **Koneksi Google Sheet** di website).
   - Klik **Deploy** $\rightarrow$ **New deployment** $\rightarrow$ pilih **Web app** (`Execute as: Me`, `Who has access: Anyone`).
   - Tempel **Web App URL** ke menu **Koneksi Google Sheet** di website.
