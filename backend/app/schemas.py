from pydantic import BaseModel, Field
from typing import Optional

class LocationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""

class LocationOut(LocationCreate):
    id: int
    class Config: from_attributes = True

class ProductCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=180)
    category: str = ""
    unit: str = "pcs"
    barcode: Optional[str] = None
    factory_barcode: Optional[str] = None
    stock: int = Field(default=0, ge=0)
    min_stock: int = Field(default=0, ge=0)
    price: int = Field(default=0, ge=0)
    location_id: Optional[int] = None

class ProductOut(BaseModel):
    id: int
    sku: str
    name: str
    category: str
    unit: str
    barcode: str
    factory_barcode: Optional[str]
    stock: int
    min_stock: int
    price: int
    locations: list[str] = []
    class Config: from_attributes = True

class StockAdjustment(BaseModel):
    change: int
    note: str = "Penyesuaian stok"


# Skema transaksi kasir dan pembelian stok.
class SaleItemCreate(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)

class SaleCreate(BaseModel):
    customer_name: str = "Pelanggan umum"
    discount: int = Field(default=0, ge=0)
    paid: int = Field(ge=0)
    payment_method: str = "Tunai"
    items: list[SaleItemCreate] = Field(min_length=1)

class PurchaseItemCreate(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)
    cost: int = Field(ge=0)

class PurchaseCreate(BaseModel):
    supplier_name: str = ""
    note: str = ""
    items: list[PurchaseItemCreate] = Field(min_length=1)
