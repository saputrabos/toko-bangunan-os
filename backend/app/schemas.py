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
