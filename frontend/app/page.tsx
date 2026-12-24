"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { Package, MapPin, ScanLine, Boxes, Plus, Search, RefreshCw } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
type Product = {id:number;sku:string;name:string;category:string;unit:string;barcode:string;stock:number;min_stock:number;price:number;locations:string[]};
type Location = {id:number;name:string;description:string};
export default function Home(){
 const [products,setProducts]=useState<Product[]>([]),[locations,setLocations]=useState<Location[]>([]);
 const [stats,setStats]=useState({products:0,locations:0,low_stock:0,total_units:0});
 const [search,setSearch]=useState(""),[message,setMessage]=useState(""),[scanning,setScanning]=useState(false);
 const [name,setName]=useState(""),[sku,setSku]=useState(""),[stock,setStock]=useState("0"),[price,setPrice]=useState("0"),[locationId,setLocationId]=useState("");
 const [newLocation,setNewLocation]=useState("");
 const scannerRef=useRef<HTMLVideoElement>(null);
 async function load(){
  try{const [p,l,s]=await Promise.all([fetch(API+"/products?search="+encodeURIComponent(search)),fetch(API+"/locations"),fetch(API+"/dashboard")]);
   if(!p.ok||!l.ok||!s.ok)throw new Error("API belum siap");
   setProducts(await p.json());setLocations(await l.json());setStats(await s.json());
  }catch{setMessage("Backend belum tersambung. Jalankan FastAPI di port 8000.");}
 }
 useEffect(()=>{load()},[search]);
 async function addProduct(e:React.FormEvent){e.preventDefault();setMessage("");
  try{const r=await fetch(API+"/products",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,sku,stock:Number(stock),price:Number(price),location_id:locationId?Number(locationId):null})});
   const d=await r.json();if(!r.ok)throw new Error(d.detail||"Gagal menyimpan");
   setName("");setSku("");setStock("0");setPrice("0");setMessage("Barang berhasil ditambahkan. Barcode: "+d.barcode);load();
  }catch(e){setMessage(e instanceof Error?e.message:"Terjadi kesalahan");}
 }
 async function addLocation(e:React.FormEvent){e.preventDefault();const r=await fetch(API+"/locations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:newLocation})});const d=await r.json();if(!r.ok){setMessage(d.detail||"Gagal membuat lokasi");return;}setNewLocation("");setMessage("Lokasi berhasil dibuat");load();}
 async function lookup(code:string){try{const r=await fetch(API+"/scan/"+encodeURIComponent(code));const d=await r.json();if(!r.ok)throw new Error(d.detail);setMessage("Ditemukan: "+d.name+" • Stok "+d.stock+" • Lokasi: "+(d.locations.join(", ")||"Belum ditentukan"));}catch(e){setMessage(e instanceof Error?e.message:"Barcode tidak dikenal");}}
 async function startScan(){
  setScanning(true);setMessage("Arahkan kamera ke barcode Code 128.");
  try{const reader=new BrowserMultiFormatReader();const result=await reader.decodeOnceFromVideoDevice(undefined,scannerRef.current!);await lookup(result.getText());setScanning(false);}
  catch{setScanning(false);setMessage("Kamera tidak dapat dibuka. Pastikan izin kamera aktif dan halaman menggunakan HTTPS atau localhost.");}
 }
 const low=useMemo(()=>products.filter(p=>p.stock<=p.min_stock),[products]);
 return <main className="shell">
  <header className="top"><div className="brand"><div className="logo">TB</div><div><h1>Toko Bangunan OS</h1><p>Sistem operasional & inventaris toko</p></div></div><span className="pill">● Sistem inventaris</span></header>
  <section className="hero"><div><h2>Operasional toko lebih tertata.</h2><p>Temukan barang, cek lokasi gudang, dan scan barcode dari satu dashboard.</p></div><button className="btn secondary" onClick={load}><RefreshCw size={15} style={{verticalAlign:"middle",marginRight:6}}/>Refresh data</button></section>
  <section className="stats"><div className="stat"><span>Total jenis barang</span><strong>{stats.products}</strong></div><div className="stat"><span>Lokasi penyimpanan</span><strong>{stats.locations}</strong></div><div className="stat"><span>Total stok (unit)</span><strong>{stats.total_units}</strong></div><div className="stat"><span>Stok menipis</span><strong className="low">{stats.low_stock}</strong></div></section>
  <section className="content"><div className="panel"><div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><h3><Package size={18} style={{verticalAlign:"middle",marginRight:7}}/>Daftar barang</h3><input className="search" placeholder="Cari nama, SKU, barcode..." value={search} onChange={e=>setSearch(e.target.value)}/></div>
   <div className="tablewrap"><table><thead><tr><th>Barang</th><th>SKU / Barcode</th><th>Lokasi</th><th>Stok</th><th>Harga</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td><b>{p.name}</b><div className="muted">{p.category||"Umum"}</div></td><td>{p.sku}<div className="muted">{p.barcode}</div></td><td>{p.locations.join(", ")||"Belum diatur"}</td><td className={p.stock<=p.min_stock?"low":""}><b>{p.stock} {p.unit}</b></td><td>Rp {p.price.toLocaleString("id-ID")}</td></tr>)}</tbody></table>{products.length===0&&<div className="empty">Belum ada barang. Tambahkan barang pertama di formulir.</div>}</div>
  </div><aside style={{display:"grid",gap:18,alignContent:"start"}}><div className="panel"><h3><Plus size={17} style={{verticalAlign:"middle",marginRight:6}}/>Tambah barang</h3><form onSubmit={addProduct}><div className="field"><label>Nama barang</label><input required value={name} onChange={e=>setName(e.target.value)} placeholder="Contoh: Pipa PVC ½ inch"/></div><div className="field"><label>SKU internal</label><input required value={sku} onChange={e=>setSku(e.target.value)} placeholder="Contoh: PIPA-001"/></div><div className="field"><label>Stok awal</label><input type="number" min="0" value={stock} onChange={e=>setStock(e.target.value)}/></div><div className="field"><label>Harga jual (Rp)</label><input type="number" min="0" value={price} onChange={e=>setPrice(e.target.value)}/></div><div className="field"><label>Lokasi gudang</label><select value={locationId} onChange={e=>setLocationId(e.target.value)}><option value="">Pilih lokasi (opsional)</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></div><button className="btn" style={{width:"100%"}}>Simpan barang & buat barcode</button></form></div>
  <div className="panel"><h3><MapPin size={17} style={{verticalAlign:"middle",marginRight:6}}/>Tambah lokasi</h3><form onSubmit={addLocation}><div className="field"><label>Nama lokasi/rak</label><input required value={newLocation} onChange={e=>setNewLocation(e.target.value)} placeholder="Contoh: Gudang B2"/></div><button className="btn secondary" style={{width:"100%"}}>Simpan lokasi</button></form></div>
  <div className="panel"><h3><ScanLine size={17} style={{verticalAlign:"middle",marginRight:6}}/>Scan barcode</h3><button className="btn" style={{width:"100%"}} onClick={startScan} disabled={scanning}>Buka kamera HP</button>{scanning&&<div className="scanner" style={{marginTop:12}}><video ref={scannerRef}/><button className="btn secondary" onClick={()=>setScanning(false)}>Tutup kamera</button></div>}<div className="field"><label>Atau masukkan / scan dengan scanner USB</label><input placeholder="Fokuskan lalu scan barcode..." onKeyDown={e=>{if(e.key==="Enter")lookup(e.currentTarget.value.trim())}}/></div></div></aside></section>
  {message&&<div className="notice" role="status">{message}</div>}
  {low.length>0&&<div className="notice" style={{marginTop:18}}>Perhatian: {low.length} barang berada pada batas stok minimum atau di bawahnya.</div>}
 </main>;
}
