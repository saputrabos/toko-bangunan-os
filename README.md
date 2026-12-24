# Toko Bangunan OS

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
npm run dev
```
Buka http://localhost:3000

## Login dan akun pengguna\n- Saat pertama kali membuka aplikasi, buat akun pemilik melalui halaman setup. Akun pemilik hanya dapat dibuat sekali.\n- Setelah itu, login menggunakan username dan password. Tidak ada pendaftaran publik.\n- Pemilik dapat membuka menu **Akun & pengguna** untuk membuat, menonaktifkan, dan menghapus akun karyawan.\n- Semua pengguna yang login dapat menggunakan dashboard; hanya pemilik yang dapat mengelola akun pengguna.\n- Setiap pengguna dapat mengganti password dari menu **Akun & pengguna**. Password disimpan dalam bentuk hash Argon2.\n- Sesi login berlaku 12 jam secara default.\n\n## Catatan penggunaan
- Daftarkan lokasi (contoh: Gudang B2), lalu daftarkan barang.
- Sistem membuat barcode internal Code 128 jika barcode pabrik tidak diisi.
- Satu barcode mewakili satu jenis/varian barang, bukan setiap batang/unit stok.
- Saat barang dicari atau dipindai, lokasi penyimpanan dan stok ditampilkan.
- Scanner USB umumnya terbaca seperti keyboard; fokuskan kolom barcode lalu scan.
- Kamera HP membutuhkan HTTPS atau localhost. Untuk akses lintas perangkat, deploy ke hosting HTTPS atau gunakan tunnel HTTPS saat pengembangan.
- SQLite cocok untuk uji coba satu komputer. Untuk penggunaan beberapa perangkat secara bersamaan, atur DATABASE_URL PostgreSQL pada backend dan host backend agar semua perangkat mengakses database yang sama.

## Konfigurasi PostgreSQL
Contoh DATABASE_URL:
`postgresql+psycopg://postgres:password@localhost:5432/toko_bangunan`

## Fitur aplikasi
- Dashboard ringkasan jumlah barang, total unit, omzet dan transaksi harian, serta peringatan stok minimum.
- Katalog barang dengan kategori, satuan, SKU, barcode internal/pabrik, harga jual, stok minimum, dan lokasi penyimpanan.
- Pencarian barang berdasarkan nama, SKU, kategori, dan barcode.
- Kasir dengan keranjang, diskon, metode pembayaran, validasi pembayaran, dan perhitungan kembalian.
- Scan barcode menggunakan kamera HP atau scanner USB mode keyboard.
- Penerimaan/pembelian barang dari supplier yang otomatis menambah stok.
- Mutasi stok untuk penjualan, barang masuk, dan penyesuaian manual.
- Laporan riwayat penjualan dan pembelian.
- Pengelolaan lokasi gudang/rak.
- Tampilan responsif untuk desktop, tablet, dan ponsel.

## Catatan kesiapan produksi
Aplikasi ini merupakan fondasi operasional lokal. Sebelum digunakan untuk operasional bisnis multi-kasir, siapkan SECRET_KEY yang kuat, PostgreSQL terpusat, HTTPS, backup database terjadwal, serta pengujian transaksi bersamaan. Untuk beberapa perangkat, gunakan PostgreSQL dan satu backend terpusat.
