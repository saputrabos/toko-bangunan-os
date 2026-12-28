import csv, io, json, logging, os, uuid
from datetime import date, datetime, timedelta, timezone
from html import escape
from pathlib import Path
from fastapi import BackgroundTasks, FastAPI, Depends, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse, HTMLResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, func, text, inspect
from pydantic import BaseModel, Field
from typing import Optional
from barcode import Code128
from barcode.writer import SVGWriter
from pwdlib import PasswordHash
from pywebpush import WebPushException, webpush
import jwt
from jwt import InvalidTokenError
from .database import BACKEND_DIR, Base, engine, get_db, SessionLocal
from . import models, schemas

logger = logging.getLogger(__name__)

# Tabel baru dibuat satu per satu tanpa menghapus data inventaris yang sudah ada.
for table in Base.metadata.sorted_tables:
    table.create(bind=engine, checkfirst=True)

# Tambahan kolom untuk database lama agar migrasi tetap aman.
if engine.url.get_backend_name() == "sqlite":
    with engine.begin() as connection:
        product_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(products)"))}
        if "cost" not in product_columns:
            connection.execute(text("ALTER TABLE products ADD COLUMN cost INTEGER DEFAULT 0"))
        sale_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(sales)"))}
        for name, definition in (
            ("status", "VARCHAR(20) DEFAULT 'completed'"),
            ("cancelled_at", "DATETIME"),
            ("cancel_reason", "TEXT DEFAULT ''"),
        ):
            if name not in sale_columns:
                connection.execute(text(f"ALTER TABLE sales ADD COLUMN {name} {definition}"))
        sale_item_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(sale_items)"))}
        if "cost" not in sale_item_columns:
            connection.execute(text("ALTER TABLE sale_items ADD COLUMN cost INTEGER DEFAULT 0"))
        purchase_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(purchases)"))}
        if "paid_amount" not in purchase_columns:
            connection.execute(text("ALTER TABLE purchases ADD COLUMN paid_amount INTEGER DEFAULT 0"))
        if "payment_status" not in purchase_columns:
            connection.execute(text("ALTER TABLE purchases ADD COLUMN payment_status VARCHAR(20) DEFAULT 'paid'"))
with engine.begin() as connection:
    user_columns = {column["name"] for column in inspect(connection).get_columns("users")}
    if "profile_description" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN profile_description TEXT NOT NULL DEFAULT ''"))
    if "profile_image" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN profile_image TEXT"))
    purchase_columns = {column["name"] for column in inspect(connection).get_columns("purchases")}
    if "is_hidden" not in purchase_columns:
        connection.execute(text("ALTER TABLE purchases ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT FALSE"))
    sale_columns = {column["name"] for column in inspect(connection).get_columns("sales")}
    if "is_hidden" not in sale_columns:
        connection.execute(text("ALTER TABLE sales ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT FALSE"))
    if "cashier_user_id" not in sale_columns:
        connection.execute(text("ALTER TABLE sales ADD COLUMN cashier_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL"))
    if "cashier_name" not in sale_columns:
        connection.execute(text("ALTER TABLE sales ADD COLUMN cashier_name VARCHAR(120)"))
    if "transaction_type" not in sale_columns:
        connection.execute(text("ALTER TABLE sales ADD COLUMN transaction_type VARCHAR(20) NOT NULL DEFAULT 'sale'"))
app = FastAPI(title="Bangun Jaya Abadi API", version="0.3.0")
origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
app.add_middleware(CORSMiddleware, allow_origins=[x.strip() for x in origins], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# Kunci JWT wajib diganti pada deployment melalui environment variable.
SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-this-secret-key-before-deployment-2026")
TOKEN_MINUTES = int(os.getenv("TOKEN_EXPIRE_MINUTES", "720"))
password_hash = PasswordHash.recommended()

class LoginInput(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=128)

class SetupInput(LoginInput):
    full_name: str = Field(min_length=1, max_length=120)

class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    full_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)

class UserUpdate(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    is_active: bool = True

class ProfileUpdate(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    profile_description: str = Field(default="", max_length=500)
    profile_image: Optional[str] = Field(default=None, max_length=350000)

class PasswordInput(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)

class ResetDataInput(BaseModel):
    confirmation: str

def user_payload(user):
    return {"id": user.id, "username": user.username, "full_name": user.full_name, "profile_description": user.profile_description or "", "profile_image": user.profile_image, "is_owner": user.is_owner, "is_active": user.is_active, "created_at": user.created_at.isoformat() if user.created_at else None}

def create_token(user):
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": str(user.id), "iat": now, "exp": now + timedelta(minutes=TOKEN_MINUTES)}, SECRET_KEY, algorithm="HS256")

@app.middleware("http")
async def require_login(request: Request, call_next):
    # Hanya endpoint kesehatan, login, dan setup pertama yang boleh diakses tanpa token.
    public_paths = {"/health", "/auth/status", "/auth/setup", "/auth/login", "/docs", "/openapi.json", "/redoc"}
    if request.url.path in public_paths or request.url.path.endswith("/barcode.svg") or request.method == "OPTIONS":
        return await call_next(request)
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"detail": "Silakan login terlebih dahulu"})
    db = SessionLocal()
    try:
        payload = jwt.decode(header[7:], SECRET_KEY, algorithms=["HS256"])
        user = db.get(models.User, int(payload["sub"]))
        if not user or not user.is_active:
            return JSONResponse(status_code=401, content={"detail": "Akun tidak aktif atau sesi berakhir"})
        request.state.user_id = user.id
        request.state.is_owner = user.is_owner
        if not user.is_owner and not member_can_access(request.method, request.url.path):
            return JSONResponse(status_code=403, content={"detail": "Akun anggota hanya dapat mengakses Dashboard dan Kasir"})
    except (InvalidTokenError, ValueError, KeyError, TypeError):
        return JSONResponse(status_code=401, content={"detail": "Sesi tidak valid. Silakan login kembali"})
    finally:
        db.close()
    return await call_next(request)

def require_owner(request: Request):
    if not getattr(request.state, "is_owner", False):
        raise HTTPException(403, "Hanya pemilik yang dapat mengelola pengguna")

def member_can_access(method: str, path: str) -> bool:
    if (method, path) in {
        ("GET", "/auth/me"),
        ("PUT", "/auth/me"),
        ("PUT", "/auth/password"),
        ("GET", "/dashboard"),
        ("GET", "/products"),
        ("POST", "/sales"),
        ("POST", "/cashier/requests"),
    }:
        return True
    return method == "GET" and path.startswith("/scan/")

@app.get("/health")
def health(): return {"status":"ok","app":"Bangun Jaya Abadi"}

@app.get("/auth/status")
def auth_status(db: Session = Depends(get_db)):
    return {"setup_required": db.query(models.User).count() == 0}

@app.post("/auth/setup")
def setup_owner(payload: SetupInput, db: Session = Depends(get_db)):
    if db.query(models.User).count():
        raise HTTPException(409, "Akun pemilik sudah dibuat")
    username = payload.username.strip().lower()
    if db.query(models.User).filter_by(username=username).first():
        raise HTTPException(409, "Username sudah digunakan")
    user = models.User(username=username, full_name=payload.full_name.strip(), password_hash=password_hash.hash(payload.password), is_owner=True, is_active=True)
    db.add(user); db.commit(); db.refresh(user)
    return {"access_token": create_token(user), "token_type": "bearer", "user": user_payload(user)}

@app.post("/auth/login")
def login(payload: LoginInput, db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    user = db.query(models.User).filter_by(username=username).first()
    if not user or not user.is_active or not password_hash.verify(payload.password, user.password_hash):
        raise HTTPException(401, "Username atau password salah")
    return {"access_token": create_token(user), "token_type": "bearer", "user": user_payload(user)}

@app.get("/auth/me")
def current_user(request: Request, db: Session = Depends(get_db)):
    user = db.get(models.User, request.state.user_id)
    return user_payload(user)

@app.put("/auth/me")
def update_current_user(payload: ProfileUpdate, request: Request, db: Session = Depends(get_db)):
    user = db.get(models.User, request.state.user_id)
    if not user:
        raise HTTPException(404, "Akun tidak ditemukan")
    full_name = payload.full_name.strip()
    if not full_name:
        raise HTTPException(400, "Nama lengkap tidak boleh kosong")
    if payload.profile_image is not None and not payload.profile_image.startswith("data:image/jpeg;base64,"):
        raise HTTPException(400, "Foto profil harus berupa gambar JPEG yang valid")
    user.full_name = full_name
    user.profile_description = payload.profile_description.strip()
    user.profile_image = payload.profile_image
    db.commit()
    db.refresh(user)
    return user_payload(user)

@app.get("/auth/users")
def list_users(request: Request, db: Session = Depends(get_db)):
    require_owner(request)
    return [user_payload(x) for x in db.query(models.User).order_by(models.User.id).all()]

@app.post("/auth/users")
def add_user(payload: UserCreate, request: Request, db: Session = Depends(get_db)):
    require_owner(request)
    username = payload.username.strip().lower()
    if db.query(models.User).filter_by(username=username).first():
        raise HTTPException(409, "Username sudah digunakan")
    user = models.User(username=username, full_name=payload.full_name.strip(), password_hash=password_hash.hash(payload.password), is_owner=False, is_active=True)
    db.add(user); db.commit(); db.refresh(user)
    return user_payload(user)

@app.patch("/auth/users/{user_id}")
def edit_user(user_id: int, payload: UserUpdate, request: Request, db: Session = Depends(get_db)):
    require_owner(request)
    user = db.get(models.User, user_id)
    if not user: raise HTTPException(404, "Pengguna tidak ditemukan")
    if user.is_owner and not payload.is_active: raise HTTPException(400, "Akun pemilik utama tidak dapat dinonaktifkan")
    user.full_name = payload.full_name.strip()
    user.is_active = payload.is_active
    db.commit(); db.refresh(user)
    return user_payload(user)

@app.delete("/auth/users/{user_id}")
def delete_user(user_id: int, request: Request, db: Session = Depends(get_db)):
    require_owner(request)
    user = db.get(models.User, user_id)
    if not user: raise HTTPException(404, "Pengguna tidak ditemukan")
    if user.is_owner: raise HTTPException(400, "Akun pemilik tidak dapat dihapus")
    db.delete(user); db.commit()
    return {"message": "Pengguna berhasil dihapus"}

@app.post("/admin/reset-data")
def reset_business_data(payload: ResetDataInput, request: Request, db: Session = Depends(get_db)):
    require_owner(request)
    if payload.confirmation != "RESET DATA":
        raise HTTPException(400, "Konfirmasi reset tidak sesuai")
    deleted = {
        "push_subscriptions": db.query(models.PushSubscription).delete(synchronize_session=False),
        "sale_items": db.query(models.SaleItem).delete(synchronize_session=False),
        "purchase_items": db.query(models.PurchaseItem).delete(synchronize_session=False),
        "stock_movements": db.query(models.StockMovement).delete(synchronize_session=False),
        "product_locations": db.query(models.ProductLocation).delete(synchronize_session=False),
        "sales": db.query(models.Sale).delete(synchronize_session=False),
        "purchases": db.query(models.Purchase).delete(synchronize_session=False),
        "operational_expenses": db.query(models.OperationalExpense).delete(synchronize_session=False),
        "products": db.query(models.Product).delete(synchronize_session=False),
        "locations": db.query(models.Location).delete(synchronize_session=False),
        "suppliers": db.query(models.Supplier).delete(synchronize_session=False),
    }
    db.commit()
    return {"message": "Semua data usaha berhasil direset. Akun tetap tersimpan.", "deleted": deleted}

@app.put("/auth/password")
def change_password(payload: PasswordInput, request: Request, db: Session = Depends(get_db)):
    user = db.get(models.User, request.state.user_id)
    if not password_hash.verify(payload.current_password, user.password_hash):
        raise HTTPException(400, "Password saat ini tidak sesuai")
    user.password_hash = password_hash.hash(payload.new_password)
    db.commit()
    return {"message": "Password berhasil diganti"}

@app.get("/notifications/push/vapid-public-key")
def get_push_vapid_public_key(request: Request):
    if not getattr(request.state, "is_owner", False):
        raise HTTPException(403, "Hanya pemilik yang dapat mengatur notifikasi")
    public_key = os.getenv("WEB_PUSH_VAPID_PUBLIC_KEY", "").strip()
    if not public_key:
        raise HTTPException(503, "Web Push belum dikonfigurasi pada server")
    return {"public_key": public_key}

@app.post("/notifications/push/subscriptions")
def save_push_subscription(payload: schemas.PushSubscriptionCreate, request: Request, db: Session = Depends(get_db)):
    if not getattr(request.state, "is_owner", False):
        raise HTTPException(403, "Hanya pemilik yang dapat mengatur notifikasi")
    user_id = request.state.user_id
    subscription = db.query(models.PushSubscription).filter_by(endpoint=payload.endpoint).first()
    if subscription and subscription.user_id != user_id:
        raise HTTPException(409, "Perangkat sudah terdaftar pada akun lain")
    if not subscription:
        subscription = models.PushSubscription(endpoint=payload.endpoint, user_id=user_id)
        db.add(subscription)
    subscription.p256dh = payload.keys.p256dh
    subscription.auth = payload.keys.auth
    db.commit()
    return {"message": "Perangkat berhasil didaftarkan untuk notifikasi"}

@app.delete("/notifications/push/subscriptions")
def delete_push_subscription(payload: schemas.PushSubscriptionDelete, request: Request, db: Session = Depends(get_db)):
    if not getattr(request.state, "is_owner", False):
        raise HTTPException(403, "Hanya pemilik yang dapat mengatur notifikasi")
    subscription = db.query(models.PushSubscription).filter_by(endpoint=payload.endpoint, user_id=request.state.user_id).first()
    if subscription:
        db.delete(subscription)
        db.commit()
    return {"message": "Perangkat dihapus dari notifikasi"}

def product_dict(p, include_cost=True):
    return {"id":p.id,"sku":p.sku,"name":p.name,"category":p.category or "","unit":p.unit,"barcode":p.barcode,"factory_barcode":p.factory_barcode,"stock":p.stock,"min_stock":p.min_stock,"price":p.price,"cost":(p.cost or 0) if include_cost else 0,"created_at":p.created_at.isoformat() if p.created_at else None,"locations":[f"{x.location.name} ({x.quantity})" for x in p.locations]}

def sale_dict(s, include_cost=True):
    return {"id":s.id,"invoice":s.invoice,"customer_name":s.customer_name,"cashier_user_id":s.cashier_user_id,"cashier_name":s.cashier_name,"subtotal":s.subtotal,"discount":s.discount,"total":s.total,"paid":s.paid,"change":s.change,"balance":max(0,s.total-(s.paid or 0)),"transaction_type":s.transaction_type or "sale","payment_method":s.payment_method,"status":s.status or "completed","cancel_reason":s.cancel_reason or "","cancelled_at":s.cancelled_at.isoformat() if s.cancelled_at else None,"created_at":s.created_at.isoformat() if s.created_at else None,"items":[{"product_id":i.product_id,"product_name":i.product_name,"quantity":i.quantity,"price":i.price,**({"cost":i.cost or 0} if include_cost else {}),"line_total":i.line_total} for i in s.items]}

def purchase_dict(p):
    paid=p.paid_amount or 0
    return {"id":p.id,"invoice":p.invoice,"supplier_name":p.supplier_name,"total":p.total,"paid_amount":paid,"debt":max(0,p.total-paid),"payment_status":p.payment_status or ("paid" if paid>=p.total else "debt"),"note":p.note,"created_at":p.created_at.isoformat() if p.created_at else None,"items":[{"product_id":i.product_id,"product_name":i.product_name,"quantity":i.quantity,"cost":i.cost,"line_total":i.line_total} for i in p.items]}

def send_sale_push_notifications(sale_id: int):
    private_key_value = os.getenv("WEB_PUSH_VAPID_PRIVATE_KEY", "").strip()
    subject = os.getenv("WEB_PUSH_VAPID_SUBJECT", "").strip()
    if not private_key_value or not subject:
        logger.warning("Web Push skipped because VAPID private key path or subject is not configured")
        return
    private_key_path = Path(private_key_value)
    if not private_key_path.is_absolute():
        private_key_path = BACKEND_DIR / private_key_path
    if not private_key_path.is_file():
        logger.error("Web Push skipped because VAPID private key file does not exist: %s", private_key_path)
        return
    db = SessionLocal()
    try:
        sale = db.get(models.Sale, sale_id)
        if not sale:
            logger.error("Web Push skipped: sale %s no longer exists", sale_id)
            return
        subscriptions = db.query(models.PushSubscription).join(models.User).filter(
            models.User.is_owner.is_(True),
            models.User.is_active.is_(True),
        ).all()
        if not subscriptions:
            return
        payload = json.dumps({
            "title": "Transaksi kasir baru",
            "body": f"{sale.cashier_name or 'Kasir'} · {sale.invoice} · Rp {sale.total:,}",
            "url": "/",
            "tag": f"sale-{sale.id}",
        }, ensure_ascii=False)
        for subscription in subscriptions:
            try:
                webpush(
                    subscription_info={
                        "endpoint": subscription.endpoint,
                        "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                    },
                    data=payload,
                    vapid_private_key=str(private_key_path),
                    vapid_claims={"sub": subject},
                    ttl=86400,
                    timeout=8,
                )
            except WebPushException as exc:
                if exc.status_code in (404, 410):
                    db.delete(subscription)
                    logger.info("Removed expired Web Push subscription %s", subscription.id)
                else:
                    logger.warning("Web Push failed for subscription %s (status %s): %s", subscription.id, exc.status_code, exc)
        db.commit()
    finally:
        db.close()

@app.get("/dashboard")
def dashboard(request: Request, db: Session = Depends(get_db)):
    now = datetime.now()
    today = now.date().isoformat()
    week_start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    sales_today = db.query(models.Sale).filter(func.date(models.Sale.created_at)==today,models.Sale.status!="cancelled",models.Sale.is_hidden==False).all()
    weekly_best_seller = db.query(
        models.SaleItem.product_name,
        func.sum(models.SaleItem.quantity).label("quantity"),
    ).join(models.Sale, models.Sale.id==models.SaleItem.sale_id).filter(
        models.Sale.created_at>=week_start,
        models.Sale.status!="cancelled",
        models.Sale.is_hidden==False,
    ).group_by(
        models.SaleItem.product_id,
        models.SaleItem.product_name,
    ).order_by(
        func.sum(models.SaleItem.quantity).desc(),
        models.SaleItem.product_name.asc(),
    ).first()
    supplier_debt=db.query(func.coalesce(func.sum(models.Purchase.total-models.Purchase.paid_amount),0)).scalar() or 0
    return {
        "products":db.query(models.Product).filter_by(is_active=True).count(),
        "locations":db.query(models.Location).count(),
        "low_stock":db.query(models.Product).filter(models.Product.stock <= models.Product.min_stock, models.Product.is_active == True).count(),
        "total_units":db.query(func.coalesce(func.sum(models.Product.stock),0)).filter(models.Product.is_active==True).scalar(),
        "revenue_today":sum(x.total for x in sales_today),
        "transactions_today":len(sales_today),
        "sales_count":db.query(models.Sale).filter(models.Sale.status!="cancelled",models.Sale.is_hidden==False).count(),
        "supplier_debt":supplier_debt if request.state.is_owner else 0,
        "weekly_best_seller":{"name":weekly_best_seller[0],"quantity":weekly_best_seller[1]} if weekly_best_seller else None,
        "recent_sales":[sale_dict(x,include_cost=request.state.is_owner) for x in db.query(models.Sale).filter_by(is_hidden=False).order_by(models.Sale.id.desc()).limit(6).all()],
    }

@app.get("/locations", response_model=list[schemas.LocationOut])
def list_locations(db: Session = Depends(get_db)):
    return db.query(models.Location).order_by(models.Location.name).all()

@app.post("/locations", response_model=schemas.LocationOut)
def create_location(payload: schemas.LocationCreate, db: Session = Depends(get_db)):
    if db.query(models.Location).filter_by(name=payload.name).first(): raise HTTPException(409,"Nama lokasi sudah digunakan")
    row=models.Location(**payload.model_dump()); db.add(row); db.commit(); db.refresh(row); return row

@app.delete("/locations/{location_id}")
def delete_location(location_id: int, db: Session = Depends(get_db)):
    location=db.get(models.Location,location_id)
    if not location: raise HTTPException(404,"Lokasi tidak ditemukan")
    db.delete(location)
    db.commit()
    return {"message":"Lokasi dihapus; barang tetap ada tanpa penempatan lokasi"}

@app.get("/products")
def list_products(request: Request, search: str = "", db: Session = Depends(get_db)):
    q=db.query(models.Product).options(joinedload(models.Product.locations).joinedload(models.ProductLocation.location)).filter_by(is_active=True)
    if search:
        term=f"%{search}%"
        q=q.filter(or_(models.Product.name.ilike(term),models.Product.sku.ilike(term),models.Product.barcode.ilike(term),models.Product.factory_barcode.ilike(term),models.Product.category.ilike(term)))
    return [product_dict(p,include_cost=request.state.is_owner) for p in q.order_by(models.Product.name).all()]

@app.post("/products")
def create_product(payload: schemas.ProductCreate, db: Session = Depends(get_db)):
    data=payload.model_dump(); location_id=data.pop("location_id")
    barcode=data.get("barcode") or f"TB{uuid.uuid4().hex[:10].upper()}"
    if db.query(models.Product).filter(or_(models.Product.sku==data["sku"],models.Product.barcode==barcode)).first(): raise HTTPException(409,"SKU atau barcode sudah terdaftar")
    row=models.Product(**{**data,"barcode":barcode}); db.add(row); db.flush()
    if location_id:
        loc=db.get(models.Location,location_id)
        if not loc: raise HTTPException(404,"Lokasi tidak ditemukan")
        db.add(models.ProductLocation(product_id=row.id,location_id=location_id,quantity=row.stock))
    db.commit(); db.refresh(row)
    return product_dict(row)

@app.put("/products/{product_id}")
def update_product(product_id: int, payload: schemas.ProductUpdate, db: Session = Depends(get_db)):
    p=db.query(models.Product).filter_by(id=product_id,is_active=True).first()
    if not p: raise HTTPException(404,"Produk tidak ditemukan")
    duplicate=db.query(models.Product).filter(models.Product.id != product_id, or_(models.Product.sku==payload.sku,models.Product.barcode==payload.barcode)).first()
    if duplicate: raise HTTPException(409,"SKU atau barcode sudah digunakan barang lain")
    p.sku=payload.sku.strip(); p.name=payload.name.strip(); p.category=payload.category.strip()
    p.unit=payload.unit; p.barcode=payload.barcode.strip(); p.factory_barcode=payload.factory_barcode
    p.min_stock=payload.min_stock; p.price=payload.price; p.cost=payload.cost
    if "location_id" in payload.model_fields_set:
        if payload.location_id is not None:
            loc=db.get(models.Location,payload.location_id)
            if not loc: raise HTTPException(404,"Lokasi tidak ditemukan")
            if p.locations:
                p.locations[0].location_id=payload.location_id
                p.locations[0].quantity=p.stock
                for extra_location in p.locations[1:]:
                    db.delete(extra_location)
            else:
                db.add(models.ProductLocation(product_id=p.id,location_id=payload.location_id,quantity=p.stock))
        else:
            for product_location in list(p.locations):
                db.delete(product_location)
    db.commit(); db.refresh(p)
    return product_dict(p)

@app.delete("/products/{product_id}")
def delete_product(product_id: int, db: Session = Depends(get_db)):
    p=db.query(models.Product).filter_by(id=product_id,is_active=True).first()
    if not p: raise HTTPException(404,"Produk tidak ditemukan")
    p.is_active=False
    db.commit()
    return {"message":"Barang dihapus dari katalog"}

@app.get("/scan/{barcode}")
def scan_product(barcode: str, request: Request, db: Session = Depends(get_db)):
    p=db.query(models.Product).options(joinedload(models.Product.locations).joinedload(models.ProductLocation.location)).filter(models.Product.is_active==True,or_(models.Product.barcode==barcode,models.Product.factory_barcode==barcode)).first()
    if not p: raise HTTPException(404,"Produk tidak ditemukan")
    return product_dict(p,include_cost=request.state.is_owner)

@app.get("/products/{product_id}/barcode.svg")
def barcode_svg(product_id: int, db: Session = Depends(get_db)):
    p=db.get(models.Product,product_id)
    if not p: raise HTTPException(404,"Produk tidak ditemukan")
    stream=io.BytesIO(); Code128(p.barcode,writer=SVGWriter()).write(stream, options={"write_text":True})
    stream.seek(0); return StreamingResponse(stream,media_type="image/svg+xml")

@app.post("/products/{product_id}/stock")
def adjust_stock(product_id: int, payload: schemas.StockAdjustment, db: Session = Depends(get_db)):
    p=db.query(models.Product).options(joinedload(models.Product.locations)).filter_by(id=product_id).first()
    if not p: raise HTTPException(404,"Produk tidak ditemukan")
    if p.stock + payload.change < 0: raise HTTPException(400,"Stok tidak boleh kurang dari nol")
    p.stock += payload.change
    db.add(models.StockMovement(product_id=product_id,change=payload.change,note=payload.note))
    if p.locations: p.locations[0].quantity=max(0,p.locations[0].quantity+payload.change)
    db.commit(); db.refresh(p); return product_dict(p)

@app.get("/sales")
def list_sales(db: Session = Depends(get_db)):
    return [sale_dict(x) for x in db.query(models.Sale).filter_by(is_hidden=False).order_by(models.Sale.id.desc()).limit(100).all()]

@app.delete("/sales/{sale_id}")
def hide_sale_history(sale_id: int, db: Session = Depends(get_db)):
    sale=db.query(models.Sale).filter_by(id=sale_id,is_hidden=False).first()
    if not sale: raise HTTPException(404,"Riwayat transaksi tidak ditemukan")
    if sale.payment_method=="Hutang" and sale.status!="cancelled" and (sale.paid or 0)<sale.total:
        raise HTTPException(409,"Piutang yang belum lunas tidak dapat disembunyikan dari riwayat")
    sale.is_hidden=True
    db.commit()
    return {"message":"Transaksi disembunyikan; stok dan laporan tidak berubah"}

@app.post("/sales")
def create_sale(payload: schemas.SaleCreate, request: Request, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    cashier = db.get(models.User, request.state.user_id)
    if not cashier:
        raise HTTPException(401, "Akun kasir tidak ditemukan")
    quantities={}
    unit_prices={}
    for item in payload.items:
        if item.unit_price is not None and payload.transaction_type!="nempil":
            raise HTTPException(400,"Harga khusus hanya dapat diatur untuk transaksi nempil")
        if item.unit_price is not None and item.product_id in unit_prices and unit_prices[item.product_id]!=item.unit_price:
            raise HTTPException(400,"Harga barang yang sama harus konsisten dalam satu transaksi")
        quantities[item.product_id]=quantities.get(item.product_id,0)+item.quantity
        if item.unit_price is not None:
            unit_prices[item.product_id]=item.unit_price
    prepared=[]; subtotal=0
    for product_id, quantity in quantities.items():
        p=db.query(models.Product).filter_by(id=product_id,is_active=True).with_for_update().first()
        if not p: raise HTTPException(404,f"Produk ID {product_id} tidak ditemukan")
        if p.stock < quantity: raise HTTPException(400,f"Stok {p.name} tidak mencukupi (tersedia {p.stock})")
        unit_price=unit_prices.get(product_id,p.price)
        line=unit_price*quantity; subtotal+=line; prepared.append((p,quantity,unit_price,line))
    if payload.discount > subtotal: raise HTTPException(400,"Diskon melebihi subtotal")
    total=subtotal-payload.discount
    is_debt=payload.payment_method=="Hutang"
    if is_debt and not payload.customer_name.strip(): raise HTTPException(400,"Nama pelanggan wajib diisi untuk transaksi hutang")
    if is_debt and payload.paid>total: raise HTTPException(400,"Pembayaran awal melebihi total transaksi")
    if not is_debt and payload.paid < total: raise HTTPException(400,"Uang pembayaran kurang")
    sale=models.Sale(invoice="INV-"+uuid.uuid4().hex[:8].upper(),customer_name=payload.customer_name or "Pelanggan umum",cashier_user_id=cashier.id,cashier_name=cashier.full_name,subtotal=subtotal,discount=payload.discount,total=total,paid=payload.paid,change=max(0,payload.paid-total),transaction_type=payload.transaction_type,payment_method=payload.payment_method)
    db.add(sale); db.flush()
    for p,qty,unit_price,line in prepared:
        p.stock-=qty
        db.add(models.SaleItem(sale_id=sale.id,product_id=p.id,product_name=p.name,quantity=qty,price=unit_price,cost=p.cost or 0,line_total=line))
        db.add(models.StockMovement(product_id=p.id,change=-qty,note=f"Penjualan {sale.invoice}"))
        if p.locations: p.locations[0].quantity=max(0,p.locations[0].quantity-qty)
    db.commit(); db.refresh(sale)
    if not cashier.is_owner:
        background_tasks.add_task(send_sale_push_notifications, sale.id)
    return sale_dict(sale,include_cost=request.state.is_owner)

@app.post("/cashier/requests")
def create_cashier_request(payload: schemas.CashierRequestCreate, db: Session = Depends(get_db)):
    quantities={}
    for item in payload.items:
        quantities[item.product_id]=quantities.get(item.product_id,0)+item.quantity
    prepared=[]
    total_cost=0
    for product_id, quantity in quantities.items():
        product=db.query(models.Product).filter_by(id=product_id,is_active=True).with_for_update().first()
        if not product: raise HTTPException(404,f"Produk ID {product_id} tidak ditemukan")
        if product.stock<quantity: raise HTTPException(400,f"Stok {product.name} tidak mencukupi (tersedia {product.stock})")
        unit_cost=product.cost or 0
        total_cost+=unit_cost*quantity
        prepared.append((product,quantity,unit_cost))
    customer_name=payload.customer_name.strip() or "Pelanggan umum"
    item_description=", ".join(f"{product.name} x{quantity} @ Rp {unit_cost:,}" for product,quantity,unit_cost in prepared)
    expense=models.OperationalExpense(
        category="Barang diminta",
        description=f"{customer_name}: {item_description}",
        amount=total_cost,
    )
    db.add(expense)
    for product,quantity,_ in prepared:
        product.stock-=quantity
        db.add(models.StockMovement(product_id=product.id,change=-quantity,note=f"Barang diminta: {customer_name}"))
        if product.locations:
            product.locations[0].quantity=max(0,product.locations[0].quantity-quantity)
    db.commit()
    db.refresh(expense)
    return {"message":"Barang diminta dicatat sebagai pengeluaran dan stok dikurangi"}

@app.get("/customer-debts")
def list_customer_debts(db: Session = Depends(get_db)):
    rows=db.query(models.Sale).filter(
        models.Sale.payment_method=="Hutang",
        models.Sale.status!="cancelled",
        models.Sale.is_hidden==False,
        models.Sale.paid<models.Sale.total,
    ).order_by(models.Sale.created_at.desc()).all()
    total=sum(max(0,sale.total-(sale.paid or 0)) for sale in rows)
    return {"total":total,"items":[sale_dict(sale) for sale in rows]}

@app.post("/sales/{sale_id}/payment")
def pay_customer_debt(sale_id: int, payload: schemas.SalePayment, db: Session = Depends(get_db)):
    sale=db.query(models.Sale).filter_by(id=sale_id,is_hidden=False).with_for_update().first()
    if not sale: raise HTTPException(404,"Transaksi piutang tidak ditemukan")
    if sale.payment_method!="Hutang": raise HTTPException(400,"Transaksi ini bukan piutang pelanggan")
    if sale.status=="cancelled": raise HTTPException(409,"Transaksi yang dibatalkan tidak dapat menerima pembayaran")
    remaining=max(0,sale.total-(sale.paid or 0))
    if remaining<=0: raise HTTPException(409,"Piutang ini sudah lunas")
    if payload.amount>remaining: raise HTTPException(400,"Pembayaran melebihi sisa piutang")
    sale.paid=(sale.paid or 0)+payload.amount
    db.commit()
    db.refresh(sale)
    return sale_dict(sale)

@app.post("/sales/{sale_id}/cancel")
def cancel_sale(sale_id: int, payload: schemas.CancelSale, db: Session = Depends(get_db)):
    sale=db.query(models.Sale).filter_by(id=sale_id).first()
    if not sale: raise HTTPException(404,"Transaksi tidak ditemukan")
    if (sale.status or "completed")=="cancelled": raise HTTPException(409,"Transaksi sudah dibatalkan")
    if sale.payment_method=="Hutang" and (sale.paid or 0)>0:
        raise HTTPException(409,"Piutang yang sudah menerima pembayaran tidak dapat dibatalkan")
    for item in sale.items:
        p=db.get(models.Product,item.product_id)
        if p:
            p.stock += item.quantity
            if p.locations: p.locations[0].quantity=max(0,p.locations[0].quantity+item.quantity)
        db.add(models.StockMovement(product_id=item.product_id,change=item.quantity,note=f"Pembatalan {sale.invoice}: {payload.reason}"))
    sale.status="cancelled"; sale.cancelled_at=datetime.now(timezone.utc); sale.cancel_reason=payload.reason.strip() or "Pembatalan transaksi"
    db.commit(); db.refresh(sale)
    return sale_dict(sale)

@app.get("/purchases")
def list_purchases(db: Session = Depends(get_db)):
    return [purchase_dict(x) for x in db.query(models.Purchase).filter_by(is_hidden=False).order_by(models.Purchase.id.desc()).limit(100).all()]

@app.delete("/purchases/{purchase_id}")
def hide_purchase_history(purchase_id: int, db: Session = Depends(get_db)):
    purchase=db.query(models.Purchase).filter_by(id=purchase_id,is_hidden=False).first()
    if not purchase: raise HTTPException(404,"Riwayat pembelian tidak ditemukan")
    purchase.is_hidden=True
    db.commit()
    return {"message":"Riwayat disembunyikan; stok dan utang supplier tidak berubah"}

@app.post("/purchases")
def create_purchase(payload: schemas.PurchaseCreate, db: Session = Depends(get_db)):
    quantities={}
    for item in payload.items:
        current=quantities.get(item.product_id,{"quantity":0,"cost":item.cost})
        current["quantity"]+=item.quantity; current["cost"]=item.cost; quantities[item.product_id]=current
    prepared=[]; total=0
    for product_id, values in quantities.items():
        p=db.query(models.Product).filter_by(id=product_id,is_active=True).first()
        if not p: raise HTTPException(404,f"Produk ID {product_id} tidak ditemukan")
        line=values["cost"]*values["quantity"]; total+=line; prepared.append((p,values["quantity"],values["cost"],line))
    paid=min(payload.paid_amount,total)
    purchase=models.Purchase(invoice="PO-"+uuid.uuid4().hex[:8].upper(),supplier_name=payload.supplier_name,note=payload.note,total=total,paid_amount=paid,payment_status="paid" if paid>=total else ("partial" if paid>0 else "debt"))
    db.add(purchase); db.flush()
    for p,qty,cost,line in prepared:
        p.stock+=qty
        p.cost=cost
        db.add(models.PurchaseItem(purchase_id=purchase.id,product_id=p.id,product_name=p.name,quantity=qty,cost=cost,line_total=line))
        db.add(models.StockMovement(product_id=p.id,change=qty,note=f"Barang masuk {purchase.invoice}"))
        if p.locations: p.locations[0].quantity+=qty
    db.commit(); db.refresh(purchase); return purchase_dict(purchase)

@app.get("/stock-movements")
def stock_movements(db: Session = Depends(get_db)):
    rows=db.query(models.StockMovement).order_by(models.StockMovement.id.desc()).limit(100).all()
    result=[]
    for x in rows:
        p=db.get(models.Product,x.product_id)
        result.append({"id":x.id,"product_name":p.name if p else "Barang dihapus","change":x.change,"note":x.note,"created_at":x.created_at.isoformat() if x.created_at else None})
    return result

@app.delete("/stock-movements/{movement_id}")
def delete_stock_movement(movement_id: int, db: Session = Depends(get_db)):
    movement=db.get(models.StockMovement,movement_id)
    if not movement: raise HTTPException(404,"Mutasi stok tidak ditemukan")
    db.delete(movement)
    db.commit()
    return {"message":"Catatan mutasi dihapus; stok dan transaksi sumber tidak berubah"}

@app.get("/expenses")
def list_expenses(db: Session = Depends(get_db)):
    rows=db.query(models.OperationalExpense).order_by(models.OperationalExpense.expense_date.desc()).all()
    return [{"id":x.id,"category":x.category,"description":x.description,"amount":x.amount,"expense_date":x.expense_date.isoformat() if x.expense_date else None} for x in rows]

@app.post("/expenses")
def create_expense(payload: schemas.ExpenseCreate, db: Session = Depends(get_db)):
    row=models.OperationalExpense(category=payload.category.strip(),description=payload.description.strip(),amount=payload.amount)
    db.add(row); db.commit(); db.refresh(row)
    return {"id":row.id,"category":row.category,"description":row.description,"amount":row.amount,"expense_date":row.expense_date.isoformat() if row.expense_date else None}

@app.get("/supplier-debt")
def supplier_debt(db: Session = Depends(get_db)):
    rows=db.query(models.Purchase).filter(models.Purchase.paid_amount < models.Purchase.total).order_by(models.Purchase.created_at.desc()).all()
    total=sum(max(0,x.total-(x.paid_amount or 0)) for x in rows)
    return {"total":total,"items":[purchase_dict(x) for x in rows]}

class PurchasePayment(BaseModel):
    amount: int = Field(gt=0)

@app.post("/purchases/{purchase_id}/payment")
def pay_purchase(purchase_id: int, payload: PurchasePayment, db: Session = Depends(get_db)):
    purchase=db.get(models.Purchase,purchase_id)
    if not purchase: raise HTTPException(404,"Pembelian tidak ditemukan")
    remaining=max(0,purchase.total-(purchase.paid_amount or 0))
    if remaining<=0: raise HTTPException(409,"Pembelian ini sudah lunas")
    added=min(payload.amount,remaining)
    purchase.paid_amount=(purchase.paid_amount or 0)+added
    purchase.payment_status="paid" if purchase.paid_amount>=purchase.total else "partial"
    db.commit(); db.refresh(purchase)
    return purchase_dict(purchase)

@app.get("/reports")
def reports(db: Session = Depends(get_db)):
    now=datetime.now()
    starts={"harian":now.replace(hour=0,minute=0,second=0,microsecond=0),"mingguan":now-timedelta(days=now.weekday()),"bulanan":now.replace(day=1,hour=0,minute=0,second=0,microsecond=0),"keseluruhan":datetime.min}
    periods={}
    for name,start in starts.items():
        sales=db.query(models.Sale).filter(models.Sale.status!="cancelled",models.Sale.is_hidden==False)
        if name!="keseluruhan": sales=sales.filter(models.Sale.created_at>=start)
        sales=sales.all()
        revenue=sum(x.total for x in sales)
        cogs=sum((i.cost or 0)*i.quantity for x in sales for i in x.items)
        gross=revenue-cogs
        expenses=db.query(models.OperationalExpense)
        if name!="keseluruhan": expenses=expenses.filter(models.OperationalExpense.expense_date>=start)
        expense_total=sum(x.amount for x in expenses.all())
        periods[name]={ "revenue":revenue,"gross_profit":gross,"expenses":expense_total,"net_profit":gross,"transactions":len(sales)}
    product_sales={}
    for sale in db.query(models.Sale).filter(models.Sale.status!="cancelled",models.Sale.is_hidden==False).all():
        for item in sale.items:
            row=product_sales.setdefault(item.product_id,{"product_id":item.product_id,"name":item.product_name,"quantity":0,"revenue":0,"cost":0})
            row["quantity"]+=item.quantity; row["revenue"]+=item.line_total; row["cost"]+=(item.cost or 0)*item.quantity
    best=sorted(([{**row,"gross_profit":row["revenue"]-row["cost"]}][0] for row in product_sales.values()),key=lambda x:x["quantity"],reverse=True)
    inventory_modal=db.query(func.coalesce(func.sum(models.Product.stock*models.Product.cost),0)).filter(models.Product.is_active==True).scalar() or 0
    customer_debts=db.query(models.Sale).filter(
        models.Sale.payment_method=="Hutang",
        models.Sale.status!="cancelled",
        models.Sale.is_hidden==False,
        models.Sale.paid<models.Sale.total,
    ).all()
    customer_debt_total=sum(max(0,sale.total-(sale.paid or 0)) for sale in customer_debts)
    return {"periods":periods,"per_product":best,"inventory_modal":inventory_modal,"supplier_debt":sum(max(0,x.total-(x.paid_amount or 0)) for x in db.query(models.Purchase).all()),"customer_debt":customer_debt_total}

@app.get("/reports/calendar")
def reports_calendar(month: str, db: Session = Depends(get_db)):
    try:
        month_start=datetime.strptime(month+"-01","%Y-%m-%d")
    except ValueError:
        raise HTTPException(400,"Format bulan harus YYYY-MM")
    month_end=(month_start.replace(day=28)+timedelta(days=4)).replace(day=1)
    sales=db.query(models.Sale).filter(
        models.Sale.created_at>=month_start,
        models.Sale.created_at<month_end,
        models.Sale.status!="cancelled",
        models.Sale.is_hidden==False
    ).all()
    expenses=db.query(models.OperationalExpense).filter(
        models.OperationalExpense.expense_date>=month_start,
        models.OperationalExpense.expense_date<month_end
    ).all()
    days={}
    for sale in sales:
        key=sale.created_at.date().isoformat()
        row=days.setdefault(key,{"transactions":0,"revenue":0,"cost":0,"expenses":0})
        row["transactions"]+=1
        row["revenue"]+=sale.total
        row["cost"]+=sum((item.cost or 0)*item.quantity for item in sale.items)
    for expense in expenses:
        key=expense.expense_date.date().isoformat()
        row=days.setdefault(key,{"transactions":0,"revenue":0,"cost":0,"expenses":0})
        row["expenses"]+=expense.amount
    return {"days":{key:{"transaction_count":row["transactions"],"revenue":row["revenue"],"gross_profit":row["revenue"]-row["cost"],"expenses":row["expenses"],"net_profit":row["revenue"]-row["cost"]} for key,row in days.items()}}

@app.get("/reports/day")
def reports_day(day: date, request: Request, db: Session = Depends(get_db)):
    start=datetime.combine(day,datetime.min.time())
    end=start+timedelta(days=1)
    visible_sales=db.query(models.Sale).filter(
        models.Sale.created_at>=start,
        models.Sale.created_at<end,
        models.Sale.is_hidden==False
    ).order_by(models.Sale.created_at.desc()).all()
    completed=[sale for sale in visible_sales if (sale.status or "completed")!="cancelled"]
    revenue=sum(sale.total for sale in completed)
    cost=sum((item.cost or 0)*item.quantity for sale in completed for item in sale.items)
    expenses=db.query(models.OperationalExpense).filter(
        models.OperationalExpense.expense_date>=start,
        models.OperationalExpense.expense_date<end
    ).all()
    expense_total=sum(expense.amount for expense in expenses)
    gross_profit=revenue-cost
    return {"date":day.isoformat(),"transaction_count":len(completed),"revenue":revenue,"gross_profit":gross_profit,"expenses":expense_total,"net_profit":gross_profit,"sales":[sale_dict(sale,include_cost=request.state.is_owner) for sale in visible_sales]}

@app.get("/reports/export.csv")
def export_csv(db: Session = Depends(get_db)):
    output=io.StringIO(newline="")
    writer=csv.writer(output)
    writer.writerow(["Invoice","Pelanggan","Kasir","Tanggal","Jenis transaksi","Status","Subtotal","Diskon","Total","Metode","Dibayar","Kembalian","Sisa hutang"])
    for s in db.query(models.Sale).filter_by(is_hidden=False).order_by(models.Sale.created_at.desc()).all():
        writer.writerow([s.invoice,s.customer_name or "",s.cashier_name or "Belum tercatat",s.created_at,s.transaction_type or "sale",s.status or "completed",s.subtotal,s.discount,s.total,s.payment_method,s.paid,s.change,max(0,s.total-(s.paid or 0))])
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]),media_type="text/csv",headers={"Content-Disposition":"attachment; filename=laporan-transaksi.csv"})

@app.get("/reports/print")
def print_report(db: Session = Depends(get_db)):
    report=reports(db)
    period_rows="".join(f"<tr><td>{name.title()}</td><td>Rp {v['revenue']:,}</td><td>Rp {v['gross_profit']:,}</td><td>Rp {v['expenses']:,}</td></tr>" for name,v in report["periods"].items())
    product_rows="".join(f"<tr><td>{x['name']}</td><td>{x['quantity']}</td><td>Rp {x['revenue']:,}</td><td>Rp {x['gross_profit']:,}</td></tr>" for x in report["per_product"])
    sales_rows="".join(f"<tr><td>{escape(s.invoice)}</td><td>{escape(s.customer_name or 'Pelanggan umum')}</td><td>{escape(s.cashier_name or 'Belum tercatat')}</td><td>{s.created_at.strftime('%d-%m-%Y %H:%M') if s.created_at else '-'}</td><td>Rp {s.total:,}</td></tr>" for s in db.query(models.Sale).filter_by(is_hidden=False).order_by(models.Sale.created_at.desc()).all())
    html=f"""<!doctype html><html><head><meta charset='utf-8'><title>Laporan Bangun Jaya Abadi</title><style>@page{{size:A4;margin:14mm}}body{{font-family:Arial;color:#222;font-size:12px}}h1{{font-size:18px}}table{{width:100%;border-collapse:collapse;margin:10px 0}}th,td{{border:1px solid #bbb;padding:7px;text-align:left}}th{{background:#eee}}@media print{{button{{display:none}}}}</style></head><body><button onclick='window.print()'>Cetak / Simpan PDF</button><h1>Laporan Bangun Jaya Abadi</h1><p>Tanggal cetak: {datetime.now().strftime('%d-%m-%Y %H:%M')}</p><h2>Ringkasan omzet & laba (pengeluaran tidak mengurangi laba)</h2><table><thead><tr><th>Periode</th><th>Omzet</th><th>Laba setelah modal barang</th><th>Pengeluaran tercatat (tidak memengaruhi laba)</th></tr></thead><tbody>{period_rows}</tbody></table><p><b>Total modal barang:</b> Rp {report['inventory_modal']:,} &nbsp; <b>Utang supplier:</b> Rp {report['supplier_debt']:,} &nbsp; <b>Piutang pelanggan:</b> Rp {report['customer_debt']:,}</p><h2>Transaksi dan kasir</h2><table><thead><tr><th>Invoice</th><th>Pelanggan</th><th>Kasir</th><th>Tanggal</th><th>Total</th></tr></thead><tbody>{sales_rows}</tbody></table><h2>Barang paling laris</h2><table><thead><tr><th>Barang</th><th>Terjual</th><th>Omzet</th><th>Laba kotor</th></tr></thead><tbody>{product_rows}</tbody></table></body></html>"""
    return HTMLResponse(html)
