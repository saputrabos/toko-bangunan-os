from ipaddress import ip_address
from urllib.parse import urlsplit
from pydantic import BaseModel, Field, field_validator
from typing import Literal, Optional

class LocationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""

class LocationOut(LocationCreate):
    id: int
    class Config: from_attributes = True

class PushSubscriptionEndpoint(BaseModel):
    endpoint: str = Field(min_length=1, max_length=4096)

    @field_validator("endpoint")
    @classmethod
    def validate_https_endpoint(cls, value: str) -> str:
        parsed = urlsplit(value)
        hostname = (parsed.hostname or "").rstrip(".").lower()
        if parsed.scheme != "https" or not hostname or parsed.username or parsed.password:
            raise ValueError("Endpoint notifikasi harus berupa URL HTTPS yang valid")
        if hostname == "localhost" or hostname.endswith((".localhost", ".local", ".internal")):
            raise ValueError("Endpoint notifikasi tidak boleh mengarah ke jaringan lokal")
        try:
            address = ip_address(hostname)
        except ValueError:
            pass
        else:
            if not address.is_global:
                raise ValueError("Endpoint notifikasi tidak boleh memakai alamat IP privat")
        return value

class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=256)
    auth: str = Field(min_length=1, max_length=256)

class PushSubscriptionCreate(PushSubscriptionEndpoint):
    keys: PushSubscriptionKeys

class PushSubscriptionDelete(PushSubscriptionEndpoint):
    pass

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
    cost: int = Field(default=0, ge=0)
    location_id: Optional[int] = None

class ProductUpdate(BaseModel):
    sku: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=180)
    category: str = ""
    unit: str = "pcs"
    barcode: str = Field(min_length=1, max_length=100)
    factory_barcode: Optional[str] = None
    min_stock: int = Field(default=0, ge=0)
    price: int = Field(default=0, ge=0)
    cost: int = Field(default=0, ge=0)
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
    unit_price: Optional[int] = Field(default=None, ge=0)

class SaleCreate(BaseModel):
    customer_name: str = "Pelanggan umum"
    discount: int = Field(default=0, ge=0)
    paid: int = Field(ge=0)
    transaction_type: Literal["sale", "nempil"] = "sale"
    payment_method: str = "Tunai"
    items: list[SaleItemCreate] = Field(min_length=1)

class CashierRequestCreate(BaseModel):
    customer_name: str = Field(default="Pelanggan umum", max_length=160)
    items: list[SaleItemCreate] = Field(min_length=1)

class SalePayment(BaseModel):
    amount: int = Field(gt=0)

class PurchaseItemCreate(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)
    cost: int = Field(ge=0)

class PurchaseCreate(BaseModel):
    supplier_name: str = ""
    note: str = ""
    paid_amount: int = Field(default=0, ge=0)
    items: list[PurchaseItemCreate] = Field(min_length=1)

class ExpenseCreate(BaseModel):
    category: str = Field(min_length=1, max_length=100)
    description: str = ""
    amount: int = Field(gt=0)

class CancelSale(BaseModel):
    reason: str = "Pembatalan transaksi"
