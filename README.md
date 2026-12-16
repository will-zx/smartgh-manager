# Smart Greenhouse Manager

Dashboard web untuk monitoring dan kendali Smart Greenhouse. Data sensor dan catatan pertumbuhan dibaca dari Firebase Realtime Database. Kontrol aktuator, setpoint fase, dan pencatatan pertumbuhan hanya bisa dilakukan oleh admin.

Firmware ESP32-nya ada di repo terpisah: [smartgh-firmware](https://github.com/will-zx/smartgh-firmware). Setup RTDB, rules, akun, dan alur kontrol dijelaskan di [`docs/rtdb.md`](docs/rtdb.md).

## Fitur

- Monitoring metrik sensor: suhu, kelembapan, kadar air tanah, VPD, ETc, dosis irigasi, dan air terpakai.
- Grafik tren iklim mikro 6 jam / 24 jam.
- Kendali aktuator: misting dan irigasi dengan mode `ON` / `AUTO` / `OFF`; blower memakai input duty 0-100% + tombol Set.
- Pengaturan fase dan setpoint VPD dalam satu form.
- Pencatatan mingguan enam tanaman: tinggi, diameter batang, jumlah daun, foto, dan grafik pertumbuhan.
- Multi-zone greenhouse dengan label yang bisa diubah admin.
- Log sensor dengan pencarian, pagination, dan export CSV.
- Dark/light mode dan layout responsif untuk mobile/desktop.
- Login admin menggunakan Firebase Authentication (REST API).

## Stack

- Vue 3 + Vite
- Tailwind CSS v4
- Chart.js
- vue-router
- Firebase Realtime Database + Authentication via REST API

## Menjalankan

```bash
npm ci
npm run dev
```

Build production:

```bash
npm run build
npm run preview
```

## Konfigurasi

Konfigurasi default ada di `src/config.js`:

- `DB_URL`: URL Firebase Realtime Database
- `ZONES`: daftar unit greenhouse (`id` device dan nama default)
- `ADMIN_EMAIL`: akun yang dianggap admin di UI
- `PLANT_GROWTH_SCRIPT_URL`: URL Web App Google Apps Script untuk upload dan preview foto pertumbuhan
- `firebaseConfig`: `apiKey`, `projectId`, `authDomain`

Untuk menimpa konfigurasi tanpa mengubah bundle, isi `public/config.js` dengan format seperti `public/config.example.js`. File tersebut dimuat sebelum bundle utama.

Label zona disimpan di RTDB pada path `labels/{deviceId}`. Penulisan label memerlukan login admin dan aturan Firebase yang mengizinkan UID admin.

## Tracking pertumbuhan tanaman

Catatan mingguan disimpan di RTDB pada `zones/{deviceId}/plant_growth`; foto disimpan di Google Drive melalui Google Apps Script.

1. Deploy `docs/plant-growth-apps-script.gs` sebagai Web App dan salin URL deploy ke `PLANT_GROWTH_SCRIPT_URL`.
2. Atur properti script `ADMIN_UID` ke UID admin Firebase.
3. Jalankan `testDriveAccess()` sekali dari editor Apps Script untuk memberikan izin akses Drive.
4. Pastikan RTDB rules mengizinkan admin menulis ke `plant_growth`; lihat [`docs/rtdb.md`](docs/rtdb.md).

Untuk project lain, sesuaikan `FOLDER_ID` dan `FIREBASE_API_KEY` di script Apps Script.

## Deploy

Project ini disiapkan untuk Cloudflare Pages dengan Git integration. Setiap push ke branch `main` akan memicu build dan deploy otomatis.

Pengaturan project di Cloudflare Pages:

- Production branch: `main`
- Framework preset: `Vite`
- Build command: `npm ci && npm run build`
- Build output directory: `dist`
- Deploy command: tidak ada di project Pages
- Node.js: `22` (lihat `.nvmrc`)

Pastikan project dibuat lewat jalur **Pages → Connect to Git**, bukan **Worker → Connect to Git**. Jika dashboard meminta **Deploy command**, berarti yang dibuat adalah project Worker, bukan Pages.

`public/_redirects` menangani fallback SPA agar route seperti `/log` tidak 404. `public/_headers` berisi header keamanan dan ikut tersalin ke `dist` saat build.

Untuk deploy manual via Wrangler:

```bash
npm run build
npx wrangler pages deploy
```

Pastikan domain hasil deploy, misalnya `smartgh-manager.pages.dev`, sudah ditambahkan ke **Firebase Authentication → Authorized domains** agar login admin berfungsi.

## Struktur Singkat

```text
src/
  components/   komponen UI
  lib/          Firebase client, store reaktif, formatter
  views/        halaman dashboard dan log
  config.js     konfigurasi publik
public/         asset statis, runtime config, header keamanan
```

## Lisensi

GNU General Public License v2.0. Lihat `LICENSE`.
