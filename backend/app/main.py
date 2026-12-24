import io, os, uuid
from datetime import date
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, func
from barcode import Code128
from barcode.writer import SVGWriter
from .database import Base, engine, get_db
from . import models, schemas

# create_all menambahkan tabel baru dan mempertahankan data inventaris yang sudah ada.
Base.metadata.create_all(bind=engine)
app = FastAPI(title="Toko Bangunan OS API", version="0.2.0")
origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
app.add_middleware(CORSMiddleware, allow_origins=[x.strip() for x in origins], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

def product_dict(p):
    return {"id":p.id,"sku":p.sku,"name":p.name,"category":p.category or "","unit":p.unit,"barcode":p.barcode,"factory_barcode":p.factory_barcode,"stock":p.stock,"min_stock":p.min_stock,"price":p.price,"locations":[f"{x.location.name} ({x.quantity})" for x in p.locations]}

def sale_dict(s):
    return {"id":s.id,"invoice":s.invoice,"customer_name":s.customer_name,"subtotal":s.subtotal,"discount":s.discount,"total":s.total,"paid":s.paid,"change":s.change,"payment_method":s.payment_method,"created_at":s.created_at.isoformat() if s.created_at else None,"items":[{"product_id":i.product_id,"product_name":i.product_name,"quantity":i.quantity,"price":i.price,"line_total":i.line_total} for i in s.items]}

def purchase_dict(p):
    return {"id":p.id,"invoice":p.invoice,"supplier_name":p.supplier_name,"total":p.total,"note":p.note,"created_at":p.created_at.isoformat() if p.created_at else None,"items":[{"product_id":i.product_id,"product_name":i.product_name,"quantity":i.quantity,"cost":i.cost,"line_total":i.line_total} for i in p.items]}

@app.get("/health")
def health(): return {"status":"ok","app":"Toko Bangunan OS"}

@app.get("/dashboard")
def dashboard(db: Session = Depends(get_db)):
    today = date.today().isoformat()
    sales_today = db.query(models.Sale).filter(func.date(models.Sale.created_at)==today).all()
    return {"products":db.query(models.Product).filter_by(is_active=True).count(),"locations":db.query(models.Location).count(),"low_stock":db.query(models.Product).filter(models.Product.stock <= models.Product.min_stock, models.Product.is_active == True).count(),"total_units":db.query(func.coalesce(func.sum(models.Product.stock),0)).scalar(),"revenue_today":sum(x.total for x in sales_today),"transactions_today":len(sales_today),"sales_count":db.query(models.Sale).count(),"recent_sales":[sale_dict(x) for x in db.query(models.Sale).order_by(models.Sale.id.desc()).limit(6).all()]}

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
    if search:
        term=f"%{search}%"
        q=q.filter(or_(models.Product.name.ilike(term),models.Product.sku.ilike(term),models.Product.barcode.ilike(term),models.Product.factory_barcode.ilike(term),models.Product.category.ilike(term)))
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
    if p.locations: p.locations[0].quantity=max(0,p.locations[0].quantity+payload.change)
    db.commit(); db.refresh(p); return product_dict(p)

@app.get("/sales")
def list_sales(db: Session = Depends(get_db)):
    return [sale_dict(x) for x in db.query(models.Sale).order_by(models.Sale.id.desc()).limit(100).all()]

@app.post("/sales")
def create_sale(payload: schemas.SaleCreate, db: Session = Depends(get_db)):
    # Gabungkan baris produk yang sama agar stok tidak lolos validasi saat item duplikat dikirim.
    quantities={}
    for item in payload.items:
        quantities[item.product_id]=quantities.get(item.product_id,0)+item.quantity
    prepared=[]; subtotal=0
    for product_id, quantity in quantities.items():
        p=db.query(models.Product).filter_by(id=product_id,is_active=True).with_for_update().first()
        if not p: raise HTTPException(404,f"Produk ID {product_id} tidak ditemukan")
        if p.stock < quantity: raise HTTPException(400,f"Stok {p.name} tidak mencukupi (tersedia {p.stock})")
        line=p.price*quantity; subtotal+=line; prepared.append((p,quantity,line))
    if payload.discount > subtotal: raise HTTPException(400,"Diskon melebihi subtotal")
    total=subtotal-payload.discount
    if payload.paid < total: raise HTTPException(400,"Uang pembayaran kurang")
    sale=models.Sale(invoice="INV-"+uuid.uuid4().hex[:8].upper(),customer_name=payload.customer_name or "Pelanggan umum",subtotal=subtotal,discount=payload.discount,total=total,paid=payload.paid,change=payload.paid-total,payment_method=payload.payment_method)
    db.add(sale); db.flush()
    for p,qty,line in prepared:
        p.stock-=qty
        db.add(models.SaleItem(sale_id=sale.id,product_id=p.id,product_name=p.name,quantity=qty,price=p.price,line_total=line))
        db.add(models.StockMovement(product_id=p.id,change=-qty,note=f"Penjualan {sale.invoice}"))
        if p.locations: p.locations[0].quantity=max(0,p.locations[0].quantity-qty)
    db.commit(); db.refresh(sale); return sale_dict(sale)

@app.get("/purchases")
def list_purchases(db: Session = Depends(get_db)):
    return [purchase_dict(x) for x in db.query(models.Purchase).order_by(models.Purchase.id.desc()).limit(100).all()]

@app.post("/purchases")
def create_purchase(payload: schemas.PurchaseCreate, db: Session = Depends(get_db)):
    # Gabungkan produk yang sama agar mutasi stok dan rincian pembelian konsisten.
    quantities={}
    for item in payload.items:
        current=quantities.get(item.product_id,{"quantity":0,"cost":item.cost})
        current["quantity"]+=item.quantity
        current["cost"]=item.cost
        quantities[item.product_id]=current
    prepared=[]; total=0
    for product_id, values in quantities.items():
        p=db.query(models.Product).filter_by(id=product_id,is_active=True).first()
        if not p: raise HTTPException(404,f"Produk ID {product_id} tidak ditemukan")
        line=values["cost"]*values["quantity"]; total+=line; prepared.append((p,values["quantity"],values["cost"],line))
    purchase=models.Purchase(invoice="PO-"+uuid.uuid4().hex[:8].upper(),supplier_name=payload.supplier_name,note=payload.note,total=total)
    db.add(purchase); db.flush()
    for p,qty,cost,line in prepared:
        p.stock+=qty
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
