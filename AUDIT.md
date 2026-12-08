# Audit repository — axxcalender

> **Pembaruan: 8 Desember 2026.** Audit ini menggantikan catatan historis di bawah. Pemeriksaan dilakukan pada checkout lokal; status GitHub Pages, konfigurasi repository, dan situs publik tidak diverifikasi dalam audit ini.

## Ringkasan

Aplikasi kalender statis dengan fitur kalender, agenda lokal, daftar agenda mendatang dan pencarian, ekspor ICS, cadangan/pemulihan JSON, tema, dan PWA. Build untuk root dan GitHub Pages subpath berhasil. Perbaikan audit terbaru telah memperbarui dependensi rentan, membatasi pembersihan cache service worker, dan mengonfigurasi metadata sesuai target hosting.

### Status pemeriksaan

| Pemeriksaan                            | Hasil                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm audit` setelah pembaruan lockfile | 0 kerentanan                                                                              |
| ESLint                                 | Lulus                                                                                     |
| Prettier check                         | Lulus                                                                                     |
| Unit test                              | 20/20 lulus                                                                               |
| Build root (`npm run build`)           | Lulus                                                                                     |
| Build Pages (`npm run build:pages`)    | Lulus                                                                                     |
| Browser tests (`npm run test:e2e`)     | 24 test terdaftar; belum dapat dijalankan lokal karena executable Chromium tidak tersedia |

## Perbaikan yang dilakukan

1. **Pembaruan dependensi rentan.** `npm audit fix` memperbarui lockfile, termasuk `eslint` 10.13.0 → 10.16.0, `cross-spawn` 7.0.6 → 7.1.2, `@eslint/config-array` 0.23.5 → 0.23.7, serta `minimatch` 10.2.6 → 11.0.11. Hasil audit sesudahnya: 0 kerentanan.
2. **Pembersihan cache service worker dibatasi.** Saat aktivasi, worker hanya menghapus cache lama dengan prefix `axxcalender-`; cache milik aplikasi lain pada origin yang sama dibiarkan.
3. **Regresi cache ditambahkan.** Unit test memastikan filter cache tersebut tetap ada.
4. **Metadata deployment dibuat konfigurabel.** Build GitHub Pages menghasilkan canonical dan social image ke alamat Pages. Hosting lain dapat mengatur `VITE_SITE_URL`; jika kosong, URL canonical/social dihilangkan alih-alih menunjuk ke host yang salah.
5. **Cadangan dan pemulihan agenda ditambahkan.** Cadangan JSON berversi dapat digabung (ID yang sama dilewati) atau mengganti agenda lokal. File dibatasi 5 MB, dan format/versi/tanggal/waktu/jumlah agenda divalidasi sebelum diproses.
6. **Daftar agenda mendatang dan pencarian ditambahkan.** Agenda diurutkan berdasarkan tanggal/waktu, agenda lampau dikecualikan, pencarian mencakup judul dan catatan, dan memilih item membuka tanggalnya di kalender.

## Hal yang masih perlu dipertimbangkan

### P1 — Validasi di browser/CI

Browser test belum berjalan pada mesin audit karena binary Chromium Playwright belum tersedia. Instalasi melalui `npx playwright install chromium` juga gagal karena koneksi ke CDN Playwright terputus. Jalankan `npm run test:e2e` di mesin yang memiliki Chromium atau pastikan workflow CI berhasil untuk branch ini. Build berhasil tidak menggantikan verifikasi interaksi browser, service worker, dan offline.

### Catatan produk — Agenda tetap lokal

Agenda dan preferensi disimpan di `localStorage`; backup JSON memungkinkan pemulihan manual, tetapi belum ada sinkronisasi otomatis antarperangkat. Data tetap dapat hilang jika browser dibersihkan sebelum pengguna membuat cadangan. README dan pengaturan mengingatkan pengguna bahwa file backup dapat berisi catatan pribadi.

### Operasional — Pemutakhiran data libur

Data libur lengkap tersedia untuk 2026 dan 2027. Tahun lain sengaja menampilkan daftar tetap yang parsial; pertahankan disclaimer tersebut dan tambahkan dataset tahun baru saat ketetapan resmi tersedia.

## Bagian yang sudah baik

- Build root dan build subpath GitHub Pages lulus.
- Jalur manifest/service worker diuji agar tetap relatif terhadap scope PWA.
- Kalender memiliki unit test untuk tanggal lokal, tahun kabisat, batas tanggal, hari libur, urutan agenda mendatang, ekspor ICS, dan format cadangan JSON.
- Agenda lokal dan cadangan impor melakukan validasi data; konten pengguna di-escape sebelum dirender.
- CI mencakup lint, format, unit test, build/e2e melalui konfigurasi Playwright.
