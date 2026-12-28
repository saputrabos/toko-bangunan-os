# Bangun Jaya Abadi

Aplikasi operasional toko bangunan: katalog barang, lokasi penyimpanan, barcode Code 128, stok, dan alur kasir.

## Stack
- Frontend: Next.js + TypeScript
- Backend: FastAPI + SQLAlchemy
- Database: SQLite untuk mulai lokal; PostgreSQL didukung lewat DATABASE_URL
- Scanner: kamera HP via ZXing Browser; scanner USB mode keyboard bisa memakai kolom barcode

## Jalankan lokal (Windows PowerShell)

### 1. Backend
```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

### 2. Frontend (terminal baru)
```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like "192.168.*" } | Select-Object -First 1 -ExpandProperty IPAddress)
& "$env:LOCALAPPDATA\mkcert\mkcert-v1.4.4-windows-amd64.exe" -cert-file certificates\dev-lan.pem -key-file certificates\dev-lan-key.pem $ip localhost
npm run dev -- --experimental-https --hostname 0.0.0.0 --experimental-https-key certificates\dev-lan-key.pem --experimental-https-cert certificates\dev-lan.pem
```
Buka https://localhost:3000 di komputer. Untuk membuka dari HP di Wi-Fi yang sama, gunakan `https://<IP komputer>:3000` (contoh `https://192.168.1.14:3000`). API diteruskan oleh frontend, jadi backend tetap hanya perlu berjalan lokal.

Jika browser HP menampilkan peringatan sertifikat, instal sertifikat CA publik dari `%LOCALAPPDATA%\mkcert\rootCA.pem` pada HP, lalu buka ulang alamat HTTPS dan izinkan akses kamera. Jangan bagikan file `rootCA-key.pem`.

## Login dan akun pengguna
- Saat pertama kali membuka aplikasi, buat akun pemilik melalui halaman setup. Akun pemilik hanya dapat dibuat sekali.
- Setelah itu, login menggunakan username dan password. Tidak ada pendaftaran publik.
- Pemilik dapat membuka menu **Akun & pengguna** untuk membuat, menonaktifkan, dan menghapus akun anggota.
- Akun anggota hanya dapat membuka **Dashboard** dan **Kasir**; akses kalender transaksi dan ringkasan laba harian hanya untuk pemilik.
- Setiap transaksi baru mencatat nama akun kasir yang menangani transaksi. Transaksi lama tidak memiliki data kasir.
- Pemilik dapat mengakses seluruh fitur dan mengelola semua akun.
- Password akun disimpan dalam bentuk hash Argon2.
- Sesi login berlaku 12 jam secara default.

## Catatan penggunaan
- Daftarkan lokasi (contoh: Gudang B2), lalu daftarkan barang.
- Sistem membuat barcode internal Code 128 jika barcode pabrik tidak diisi.
- Satu barcode mewakili satu jenis/varian barang, bukan setiap batang/unit stok.
- Saat barang dicari atau dipindai, lokasi penyimpanan dan stok ditampilkan.
- Scanner USB umumnya terbaca seperti keyboard; fokuskan kolom barcode lalu scan.
- Kamera HP membutuhkan HTTPS atau localhost. Untuk akses lintas perangkat, deploy ke hosting HTTPS atau gunakan tunnel HTTPS saat pengembangan.
- SQLite cocok untuk uji coba satu komputer. Untuk penggunaan beberapa perangkat secara bersamaan, atur DATABASE_URL PostgreSQL pada backend dan host backend agar semua perangkat mengakses database yang sama.

## Notifikasi transaksi saat aplikasi tertutup
- Notifikasi memakai Web Push. Memiliki repository saja belum membuat aplikasi berjalan online: frontend harus memakai HTTPS dan backend harus tetap aktif serta dapat diakses melalui internet.
- Siapkan VAPID key di backend:
  ```powershell
  cd backend
  .\.venv\Scripts\vapid.exe --gen
  .\.venv\Scripts\vapid.exe --applicationServerKey
  ```
- Salin hanya nilai setelah tanda `=` dari output `--applicationServerKey` ke `WEB_PUSH_VAPID_PUBLIC_KEY` di `backend/.env`. Atur `WEB_PUSH_VAPID_PRIVATE_KEY=./private_key.pem` dan `WEB_PUSH_VAPID_SUBJECT=mailto:alamat-email-operator@example.com`. Jangan commit `.env` atau `private_key.pem`, dan jangan mengganti pasangan VAPID setelah perangkat berlangganan.
- Atur `CORS_ORIGINS` pada backend ke origin frontend HTTPS dan `NEXT_PUBLIC_API_URL` pada frontend ke URL backend HTTPS. Database produksi harus persisten agar langganan perangkat tidak hilang.
- Login sebagai pemilik dari setiap perangkat, tekan **Aktifkan notif**, lalu izinkan notifikasi browser. Di iPhone/iPad, tambahkan aplikasi ke Home Screen terlebih dahulu. Notifikasi transaksi dikirim melalui layanan push browser; server backend perlu tetap online dan dapat mengakses internet.
- Notifikasi tidak dapat sampai jika hanya menjalankan aplikasi lokal dan komputer/server toko mati atau tidak terhubung ke internet.

## Konfigurasi PostgreSQL
Contoh DATABASE_URL:
`postgresql+psycopg://postgres:password@localhost:5432/toko_bangunan`

## Fitur aplikasi
- Dashboard ringkasan jumlah barang, total unit, omzet dan transaksi harian, serta peringatan stok minimum.
- Katalog barang dengan kategori, satuan, SKU, barcode internal/pabrik, harga jual, stok minimum, dan lokasi penyimpanan.
- Cetak barcode dan QR pada label terpisah, termasuk cetak massal per jenis kode untuk seluruh produk.
- Pencarian barang berdasarkan nama, SKU, kategori, dan barcode.
- Kasir dengan keranjang, diskon, metode pembayaran, validasi pembayaran, dan perhitungan kembalian.
- Lokasi penyimpanan ditampilkan saat memilih barang di kasir, dan nama kasir tercatat di laporan transaksi.
- Jenis transaksi Nempil memungkinkan harga satuan diubah per barang tanpa mengubah harga katalog.
- Scan barcode menggunakan kamera HP atau scanner USB mode keyboard.
- Penerimaan/pembelian barang dari supplier yang otomatis menambah stok.
- Mutasi stok untuk penjualan, barang masuk, dan penyesuaian manual.
- Laporan riwayat penjualan dan pembelian.
- Pengelolaan lokasi gudang/rak.
- Tampilan responsif untuk desktop, tablet, dan ponsel.

## Catatan kesiapan produksi
Aplikasi ini merupakan fondasi operasional lokal. Sebelum digunakan untuk operasional bisnis multi-kasir, siapkan SECRET_KEY yang kuat, PostgreSQL terpusat, HTTPS, backup database terjadwal, serta pengujian transaksi bersamaan. Untuk beberapa perangkat, gunakan PostgreSQL dan satu backend terpusat.
