import io, os, uuid
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, func
from barcode import Code128
from barcode.writer import SVGWriter
from .database import Base, engine, get_db
from . import models, schemas

Base.metadata.create_all(bind=engine)
app = FastAPI(title="Toko Bangunan OS API", version="0.1.0")
origins = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(CORSMiddleware, allow_origins=[x.strip() for x in origins], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

def product_dict(p):
    return {"id":p.id,"sku":p.sku,"name":p.name,"category":p.category or "","unit":p.unit,"barcode":p.barcode,"factory_barcode":p.factory_barcode,"stock":p.stock,"min_stock":p.min_stock,"price":p.price,"locations":[f"{x.location.name} ({x.quantity})" for x in p.locations]}

@app.get("/health")
def health(): return {"status":"ok","app":"Toko Bangunan OS"}

@app.get("/dashboard")
def dashboard(db: Session = Depends(get_db)):
    return {"products":db.query(models.Product).filter_by(is_active=True).count(),"locations":db.query(models.Location).count(),"low_stock":db.query(models.Product).filter(models.Product.stock <= models.Product.min_stock, models.Product.is_active == True).count(),"total_units":db.query(func.coalesce(func.sum(models.Product.stock),0)).scalar()}

@app.get("/locations", response_model=list[schemas.LocationOut])
def list_locations(db: Session = Depends(get_db)):
    return db.query(models.Location).order_by(models.Location.name).all()

@app.post("/locations", response_model=schemas.LocationOut)
def create_location(payload: schemas.LocationCreate, db: Session = Depends(get_db)):
    if db.query(models.Location).filter_by(name=payload.name).first(): raise HTTPException(409,"Nama lokasi sudah digunakan")
    row=models.Location(**payload.model_dump()); db.add(row); db.commit(); db.refresh(row); return row

@app.get("/products")
def list_products(search: str = "", db: Session = Depends(get_db)):
    q=db.query(models.Product).options(joinedload(models.Product.locations).joinedload(models.ProductLocation.location)).filter_by(is_active=True)
    if search: q=q.filter(or_(models.Product.name.ilike(f"%{search}%"),models.Product.sku.ilike(f"%{search}%"),models.Product.barcode.ilike(f"%{search}%")))
    return [product_dict(p) for p in q.order_by(models.Product.name).all()]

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

@app.get("/scan/{barcode}")
def scan_product(barcode: str, db: Session = Depends(get_db)):
    p=db.query(models.Product).options(joinedload(models.Product.locations).joinedload(models.ProductLocation.location)).filter(models.Product.is_active==True,or_(models.Product.barcode==barcode,models.Product.factory_barcode==barcode)).first()
    if not p: raise HTTPException(404,"Produk tidak ditemukan")
    return product_dict(p)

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
    if p.locations:
        p.locations[0].quantity=max(0,p.locations[0].quantity+payload.change)
    db.commit(); return product_dict(p)
