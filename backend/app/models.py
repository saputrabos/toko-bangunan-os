from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship
from .database import Base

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
