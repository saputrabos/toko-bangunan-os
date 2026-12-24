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

## Catatan penggunaan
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

## Status
Fondasi MVP: katalog, lokasi, barcode lookup, penyesuaian stok, dan UI awal. Modul transaksi kasir penuh, autentikasi/role, audit log, dan deployment produksi adalah tahap berikutnya.
