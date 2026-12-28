import os
from pathlib import Path
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

# DATABASE_URL bisa diganti ke PostgreSQL saat aplikasi dipakai beberapa perangkat.
DATABASE_URL = make_url(os.getenv("DATABASE_URL", "sqlite:///./toko_bangunan.db"))
if DATABASE_URL.get_backend_name() == "sqlite" and DATABASE_URL.database not in (None, "", ":memory:"):
    database_path = Path(DATABASE_URL.database)
    if not database_path.is_absolute():
        DATABASE_URL = DATABASE_URL.set(database=str(BACKEND_DIR / database_path))

connect_args = {"check_same_thread": False} if DATABASE_URL.get_backend_name() == "sqlite" else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

class Base(DeclarativeBase):
    pass

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
