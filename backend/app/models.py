from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship
from .database import Base

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(80), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False)
    profile_description = Column(Text, default="", nullable=False)
    profile_image = Column(Text, nullable=True)
    password_hash = Column(String(255), nullable=False)
    is_owner = Column(Boolean, default=False, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    push_subscriptions = relationship("PushSubscription", back_populates="user", cascade="all, delete-orphan")

class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    endpoint = Column(Text, nullable=False, unique=True)
    p256dh = Column(Text, nullable=False)
    auth = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    user = relationship("User", back_populates="push_subscriptions")

class Location(Base):
    __tablename__ = "locations"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), unique=True, nullable=False)
    description = Column(Text, default="")
    products = relationship("ProductLocation", back_populates="location", cascade="all, delete-orphan")

class Product(Base):
    __tablename__ = "products"
    id = Column(Integer, primary_key=True, index=True)
    sku = Column(String(60), unique=True, nullable=False, index=True)
    name = Column(String(180), nullable=False, index=True)
    category = Column(String(100), default="")
    unit = Column(String(30), default="pcs")
    barcode = Column(String(100), unique=True, nullable=False, index=True)
    factory_barcode = Column(String(100), nullable=True)
    stock = Column(Integer, default=0)
    min_stock = Column(Integer, default=0)
    price = Column(Integer, default=0)
    cost = Column(Integer, default=0)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    locations = relationship("ProductLocation", back_populates="product", cascade="all, delete-orphan")

class ProductLocation(Base):
    __tablename__ = "product_locations"
    id = Column(Integer, primary_key=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    location_id = Column(Integer, ForeignKey("locations.id"), nullable=False)
    quantity = Column(Integer, default=0)
    product = relationship("Product", back_populates="locations")
    location = relationship("Location", back_populates="products")

class StockMovement(Base):
    __tablename__ = "stock_movements"
    id = Column(Integer, primary_key=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    change = Column(Integer, nullable=False)
    note = Column(String(255), default="")
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class Sale(Base):
    __tablename__ = "sales"
    id = Column(Integer, primary_key=True, index=True)
    invoice = Column(String(40), unique=True, nullable=False, index=True)
    customer_name = Column(String(160), default="Pelanggan umum")
    subtotal = Column(Integer, default=0)
    discount = Column(Integer, default=0)
    total = Column(Integer, default=0)
    paid = Column(Integer, default=0)
    change = Column(Integer, default=0)
    transaction_type = Column(String(20), default="sale", nullable=False, server_default="sale")
    payment_method = Column(String(30), default="Tunai")
    cashier_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    cashier_name = Column(String(120), nullable=True)
    status = Column(String(20), default="completed")
    cancelled_at = Column(DateTime(timezone=True), nullable=True)
    cancel_reason = Column(Text, default="")
    is_hidden = Column(Boolean, default=False, nullable=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    items = relationship("SaleItem", back_populates="sale", cascade="all, delete-orphan")

class SaleItem(Base):
    __tablename__ = "sale_items"
    id = Column(Integer, primary_key=True)
    sale_id = Column(Integer, ForeignKey("sales.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    product_name = Column(String(180), nullable=False)
    quantity = Column(Integer, nullable=False)
    price = Column(Integer, nullable=False)
    cost = Column(Integer, default=0)
    line_total = Column(Integer, nullable=False)
    sale = relationship("Sale", back_populates="items")

class Supplier(Base):
    __tablename__ = "suppliers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(160), nullable=False)
    phone = Column(String(40), default="")
    address = Column(Text, default="")

class Purchase(Base):
    __tablename__ = "purchases"
    id = Column(Integer, primary_key=True, index=True)
    invoice = Column(String(40), unique=True, nullable=False, index=True)
    supplier_name = Column(String(160), default="")
    total = Column(Integer, default=0)
    note = Column(Text, default="")
    paid_amount = Column(Integer, default=0)
    payment_status = Column(String(20), default="paid")
    is_hidden = Column(Boolean, default=False, nullable=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    items = relationship("PurchaseItem", back_populates="purchase", cascade="all, delete-orphan")

class PurchaseItem(Base):
    __tablename__ = "purchase_items"
    id = Column(Integer, primary_key=True)
    purchase_id = Column(Integer, ForeignKey("purchases.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    product_name = Column(String(180), nullable=False)
    quantity = Column(Integer, nullable=False)
    cost = Column(Integer, nullable=False)
    line_total = Column(Integer, nullable=False)
    purchase = relationship("Purchase", back_populates="items")

class OperationalExpense(Base):
    __tablename__ = "operational_expenses"
    id = Column(Integer, primary_key=True)
    category = Column(String(100), nullable=False)
    description = Column(Text, default="")
    amount = Column(Integer, nullable=False)
    expense_date = Column(DateTime(timezone=True), server_default=func.now())
    created_at = Column(DateTime(timezone=True), server_default=func.now())
