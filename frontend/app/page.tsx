"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowUpRight, Barcode, Boxes,
  Building2, Check, ChevronRight, ClipboardList, LayoutDashboard, MapPin,
  Package, Plus, Printer, RefreshCw, Search, ShoppingCart, Truck, X
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
type Product = { id:number; sku:string; name:string; category:string; unit:string; barcode:string; factory_barcode?:string; stock:number; min_stock:number; price:number; locations:string[] };
type Location = { id:number; name:string; description:string };
type CartItem = { product:Product; quantity:number; cost?:number };
type Sale = { id:number; invoice:string; customer_name:string; subtotal:number; discount:number; total:number; paid:number; change:number; payment_method:string; created_at:string; items:{product_name:string;quantity:number;price:number;line_total:number}[] };
type Purchase = { id:number; invoice:string; supplier_name:string; total:number; note:string; created_at:string; items:{product_name:string;quantity:number;cost:number;line_total:number}[] };
type Stats = { products:number; locations:number; low_stock:number; total_units:number; revenue_today:number; transactions_today:number; sales_count:number; recent_sales:Sale[] };
type Tab = "overview"|"products"|"pos"|"purchases"|"movements"|"reports"|"locations"|"users";
const money = (n:number) => "Rp " + (n||0).toLocaleString("id-ID");
const dateTime = (s:string) => s ? new Date(s).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"}) : "-";

async function request(path:string, options?:RequestInit) {
  const token = typeof window !== "undefined" ? localStorage.getItem("toko_access_token") : null;\n  const response = await fetch(API+path, { ...options, headers:{ "Content-Type":"application/json", ...(token ? { Authorization: "Bearer "+token } : {}), ...(options?.headers||{}) } });
  const data = await response.json().catch(()=>({detail:"Respons server tidak valid"}));
  if (!response.ok) throw new Error(data.detail || "Permintaan gagal");
  return data;
}

export default function Home() {
  const [tab,setTab] = useState<Tab>("overview");
  const [products,setProducts] = useState<Product[]>([]);
  const [locations,setLocations] = useState<Location[]>([]);
  const [sales,setSales] = useState<Sale[]>([]);
  const [purchases,setPurchases] = useState<Purchase[]>([]);
  const [movements,setMovements] = useState<any[]>([]);
  const [stats,setStats] = useState<Stats>({products:0,locations:0,low_stock:0,total_units:0,revenue_today:0,transactions_today:0,sales_count:0,recent_sales:[]});
  const [search,setSearch] = useState("");
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [camera,setCamera] = useState(false);
  const [scanCode,setScanCode] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);

  const [form,setForm] = useState({name:"",sku:"",category:"",unit:"pcs",stock:"0",min_stock:"0",price:"0",barcode:"",factory_barcode:"",location_id:""});
  const [locationName,setLocationName] = useState("");
  const [cart,setCart] = useState<CartItem[]>([]);
  const [customer,setCustomer] = useState("");
  const [discount,setDiscount] = useState("0");
  const [paid,setPaid] = useState("");
  const [payment,setPayment] = useState("Tunai");
  const [supplier,setSupplier] = useState("");
  const [purchaseCart,setPurchaseCart] = useState<CartItem[]>([]);
  const [purchaseProduct,setPurchaseProduct] = useState("");
  const [purchaseQty,setPurchaseQty] = useState("1");
  const [purchaseCost,setPurchaseCost] = useState("0");
  const [lastSale,setLastSale] = useState<Sale|null>(null);

  const load = useCallback(async () => {
    try {
      const [p,l,s,sa,pu,m] = await Promise.all([
        request("/products?search="+encodeURIComponent(search)), request("/locations"), request("/dashboard"),
        request("/sales"), request("/purchases"), request("/stock-movements")
      ]);
      setProducts(p); setLocations(l); setStats(s); setSales(sa); setPurchases(pu); setMovements(m);
      setError("");
    } catch(e) { setError(e instanceof Error?e.message:"Backend belum tersambung. Jalankan FastAPI di port 8000."); }
  },[search]);
  useEffect(()=>{ void load(); },[load]);

  const lowStock = useMemo(()=>products.filter(p=>p.stock<=p.min_stock),[products]);
  const subtotal = cart.reduce((sum,x)=>sum+x.product.price*x.quantity,0);
  const discountValue = Math.max(0,Number(discount)||0);
  const total = Math.max(0,subtotal-discountValue);
  const paidValue = Math.max(0,Number(paid)||0);
  const change = Math.max(0,paidValue-total);

  function flash(message:string,isError=false){ setNotice(message); setError(isError?message:""); window.setTimeout(()=>setNotice(""),4500); }
  function addToCart(product:Product){
    setCart(old=>{ const found=old.find(x=>x.product.id===product.id); return found?old.map(x=>x.product.id===product.id?{...x,quantity:x.quantity+1}:x):[...old,{product,quantity:1}]; });
  }
  function changeCart(id:number,quantity:number){ setCart(old=>old.map(x=>x.product.id===id?{...x,quantity:Math.max(1,quantity)}:x)); }
  function removeCart(id:number){ setCart(old=>old.filter(x=>x.product.id!==id)); }

  async function addProduct(e:React.FormEvent){
    e.preventDefault(); setBusy(true);
    try {
      const d=await request("/products",{method:"POST",body:JSON.stringify({...form,stock:Number(form.stock),min_stock:Number(form.min_stock),price:Number(form.price),location_id:form.location_id?Number(form.location_id):null,barcode:form.barcode||null,factory_barcode:form.factory_barcode||null})});
      setForm({name:"",sku:"",category:"",unit:"pcs",stock:"0",min_stock:"0",price:"0",barcode:"",factory_barcode:"",location_id:""});
      flash("Barang tersimpan. Barcode internal: "+d.barcode); await load();
    }catch(e){flash(e instanceof Error?e.message:"Gagal menyimpan barang",true);} finally{setBusy(false);}
  }
  async function createLocation(e:React.FormEvent){
    e.preventDefault(); try{await request("/locations",{method:"POST",body:JSON.stringify({name:locationName})});setLocationName("");flash("Lokasi penyimpanan berhasil ditambahkan");await load();}catch(e){flash(e instanceof Error?e.message:"Gagal menambah lokasi",true);}
  }
  async function lookup(code:string){
    if(!code.trim())return;
    try{const p=await request("/scan/"+encodeURIComponent(code.trim())); addToCart(p); setScanCode(""); flash("Barang ditemukan: "+p.name+" — "+p.stock+" "+p.unit+" tersedia");}
    catch(e){flash(e instanceof Error?e.message:"Barcode tidak ditemukan",true);}
  }
  async function startCamera(){
    // Beri waktu React memasang elemen video sebelum kamera diinisialisasi.
    setCamera(true);
    window.setTimeout(async()=>{
      if(!videoRef.current)return;
      try{
        const reader=new BrowserMultiFormatReader();
        const result=await reader.decodeOnceFromVideoDevice(undefined,videoRef.current);
        await lookup(result.getText()); setCamera(false);
      }catch{setCamera(false);flash("Kamera gagal dibuka. Izinkan akses kamera dan gunakan HTTPS/localhost.",true);}
    },180);
  }
  async function checkout(){
    if(!cart.length)return flash("Keranjang masih kosong",true);
    if(paidValue<total)return flash("Uang pembayaran masih kurang",true);
    setBusy(true);
    try{
      const sale=await request("/sales",{method:"POST",body:JSON.stringify({customer_name:customer||"Pelanggan umum",discount:discountValue,paid:paidValue,payment_method:payment,items:cart.map(x=>({product_id:x.product.id,quantity:x.quantity}))})});
      setLastSale(sale);setCart([]);setCustomer("");setDiscount("0");setPaid("");flash("Transaksi berhasil. "+sale.invoice);await load();
    }catch(e){flash(e instanceof Error?e.message:"Transaksi gagal",true);}finally{setBusy(false);}
  }
  function addPurchaseItem(){
    const p=products.find(x=>x.id===Number(purchaseProduct));
    if(!p)return flash("Pilih barang terlebih dahulu",true);
    const qty=Math.max(1,Number(purchaseQty)||1),cost=Math.max(0,Number(purchaseCost)||0);
    setPurchaseCart(old=>{const f=old.find(x=>x.product.id===p.id);return f?old.map(x=>x.product.id===p.id?{...x,quantity:x.quantity+qty,cost}:x):[...old,{product:p,quantity:qty,cost}];});
    setPurchaseProduct("");setPurchaseQty("1");setPurchaseCost("0");
  }
  async function savePurchase(){
    if(!purchaseCart.length)return flash("Tambahkan barang yang akan dibeli",true);
    setBusy(true);
    try{const result=await request("/purchases",{method:"POST",body:JSON.stringify({supplier_name:supplier,note:"Penerimaan stok",items:purchaseCart.map(x=>({product_id:x.product.id,quantity:x.quantity,cost:x.cost||0}))})});setPurchaseCart([]);setSupplier("");flash("Stok masuk berhasil dicatat: "+result.invoice);await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal menyimpan pembelian",true);}finally{setBusy(false);}
  }
  async function adjustStock(p:Product){
    const raw=window.prompt("Masukkan perubahan stok untuk "+p.name+". Gunakan angka positif untuk stok masuk, negatif untuk stok keluar.");
    if(raw===null)return;const amount=Number(raw);
    if(!Number.isInteger(amount)||amount===0)return flash("Masukkan bilangan bulat selain nol",true);
    const note=window.prompt("Keterangan penyesuaian","Penyesuaian stok manual")||"Penyesuaian stok manual";
    try{await request("/products/"+p.id+"/stock",{method:"POST",body:JSON.stringify({change:amount,note})});flash("Stok berhasil diperbarui");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal mengubah stok",true);}
  }

  const nav:{id:Tab;label:string;icon:any}[]=[
    {id:"overview",label:"Ringkasan",icon:LayoutDashboard},{id:"pos",label:"Kasir",icon:ShoppingCart},
    {id:"products",label:"Persediaan",icon:Package},{id:"purchases",label:"Barang masuk",icon:Truck},
    {id:"movements",label:"Mutasi stok",icon:Activity},{id:"reports",label:"Laporan",icon:ClipboardList},
    {id:"locations",label:"Lokasi gudang",icon:MapPin}
  ];

  return <main className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">TB<span>+</span></div><div><b>BangunanOS</b><small>STORE MANAGEMENT</small></div></div>
      <div className="side-label">MENU UTAMA</div>
      <nav>{nav.map(item=>{const Icon=item.icon;return <button key={item.id} className={tab===item.id?"nav-item active":"nav-item"} onClick={()=>setTab(item.id)}><Icon size={18}/><span>{item.label}</span>{tab===item.id&&<ChevronRight size={15}/>}</button>;})}</nav>
      <div className="sidebar-bottom"><div className="online-dot"/> Sistem lokal aktif <small>Versi operasional 1.0</small></div>
    </aside>
    <section className="main-area">
      <header className="topbar"><div><div className="eyebrow">TOKO BANGUNAN / OPERASIONAL</div><h1>{nav.find(x=>x.id===tab)?.label}</h1></div><div className="top-actions"><span className="date-chip">{new Date().toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</span><button className="icon-btn" onClick={()=>void load()} title="Muat ulang"><RefreshCw size={17}/></button><div className="avatar">TB</div></div></header>
      {error&&<div className="alert error"><AlertTriangle size={17}/>{error}<button onClick={()=>void load()}>Coba lagi</button></div>}
      {notice&&!error&&<div className="toast"><Check size={17}/>{notice}</div>}

      {tab==="overview"&&<div className="page-content">
        <section className="welcome"><div><span className="welcome-kicker">PUSAT KENDALI TOKO</span><h2>Semua operasional,<br/>dalam satu kendali.</h2><p>Pantau penjualan, persediaan, dan pergerakan barang toko Anda.</p><button className="button button-light" onClick={()=>setTab("pos")}><ShoppingCart size={16}/> Buka kasir <ArrowUpRight size={15}/></button></div><div className="welcome-art"><div className="art-circle"/><Boxes size={112} strokeWidth={1.15}/><span>INVENTORY<br/>CONTROL</span></div></section>
        <div className="metric-grid">
          <Metric icon={<Package/>} label="Jenis barang aktif" value={stats.products.toLocaleString("id-ID")} hint="Total katalog" tone="green"/>
          <Metric icon={<WalletIcon/>} label="Penjualan hari ini" value={money(stats.revenue_today)} hint={stats.transactions_today+" transaksi hari ini"} tone="blue"/>
          <Metric icon={<Boxes/>} label="Total unit stok" value={stats.total_units.toLocaleString("id-ID")} hint="Di seluruh lokasi" tone="violet"/>
          <Metric icon={<AlertTriangle/>} label="Stok perlu perhatian" value={stats.low_stock.toLocaleString("id-ID")} hint="Mencapai batas minimum" tone="orange"/>
        </div>
        <div className="dashboard-grid">
          <section className="surface"><div className="section-heading"><div><h3>Transaksi terbaru</h3><p>Aktivitas penjualan terakhir</p></div><button className="text-button" onClick={()=>setTab("reports")}>Lihat semua <ChevronRight size={15}/></button></div>
            {stats.recent_sales.length?<div className="activity-list">{stats.recent_sales.map(s=><div className="activity-row" key={s.id}><div className="activity-icon"><ShoppingCart size={17}/></div><div className="activity-main"><b>{s.invoice}</b><small>{s.customer_name} · {dateTime(s.created_at)}</small></div><strong>{money(s.total)}</strong><span className="status-paid">Lunas</span></div>)}</div>:<Empty text="Belum ada transaksi penjualan."/>}
          </section>
          <section className="surface"><div className="section-heading"><div><h3>Perlu restok</h3><p>Barang pada batas minimum</p></div><span className="count-badge">{lowStock.length} barang</span></div>
            {lowStock.slice(0,6).map(p=><div className="stock-alert-row" key={p.id}><div><b>{p.name}</b><small>{p.sku}</small></div><span className="stock-number">{p.stock} / {p.min_stock} {p.unit}</span></div>)}
            {!lowStock.length&&<Empty text="Stok semua barang dalam kondisi aman."/>}
            <button className="wide-link" onClick={()=>setTab("products")}>Kelola persediaan <ChevronRight size={15}/></button>
          </section>
        </div>
      </div>}

      {tab==="products"&&<div className="page-content">
        <div className="page-intro"><div><h2>Persediaan barang</h2><p>Kelola katalog, barcode, harga jual, dan jumlah stok.</p></div><span className="count-badge">{products.length} item</span></div>
        <div className="surface">
          <div className="toolbar"><div className="searchbox"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama barang, SKU, atau barcode..."/></div><button className="button button-primary" onClick={()=>document.getElementById("product-form")?.scrollIntoView({behavior:"smooth"})}><Plus size={16}/> Tambah barang</button></div>
          <ProductTable products={products} onAdjust={adjustStock} onAdd={addToCart}/>
        </div>
        <section className="surface form-surface" id="product-form"><div className="section-heading"><div><h3>Tambah barang baru</h3><p>Barcode internal dibuat otomatis jika dikosongkan.</p></div><span className="form-step">FORM BARANG</span></div>
          <form onSubmit={addProduct} className="form-grid">
            <Field label="Nama barang"><input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Contoh: Pipa PVC AW 1/2 inch"/></Field>
            <Field label="SKU / kode internal"><input required value={form.sku} onChange={e=>setForm({...form,sku:e.target.value})} placeholder="PIPA-PVC-001"/></Field>
            <Field label="Kategori"><input value={form.category} onChange={e=>setForm({...form,category:e.target.value})} placeholder="Pipa, semen, cat..."/></Field>
            <Field label="Satuan"><select value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}>{["pcs","batang","sak","dus","lembar","meter","kg","liter","roll","set"].map(x=><option key={x}>{x}</option>)}</select></Field>
            <Field label="Stok awal"><input type="number" min="0" required value={form.stock} onChange={e=>setForm({...form,stock:e.target.value})}/></Field>
            <Field label="Batas minimum stok"><input type="number" min="0" value={form.min_stock} onChange={e=>setForm({...form,min_stock:e.target.value})}/></Field>
            <Field label="Harga jual (Rp)"><input type="number" min="0" required value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></Field>
            <Field label="Lokasi penyimpanan"><select value={form.location_id} onChange={e=>setForm({...form,location_id:e.target.value})}><option value="">Belum ditentukan</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Barcode internal (opsional)"><input value={form.barcode} onChange={e=>setForm({...form,barcode:e.target.value})} placeholder="Kosongkan untuk otomatis"/></Field>
            <Field label="Barcode pabrik (opsional)"><input value={form.factory_barcode} onChange={e=>setForm({...form,factory_barcode:e.target.value})} placeholder="Barcode dari produsen"/></Field>
            <div className="form-submit"><button className="button button-primary" disabled={busy}><Plus size={16}/> Simpan barang</button></div>
          </form>
        </section>
      </div>}

      {tab==="pos"&&<div className="page-content">
        <div className="page-intro"><div><h2>Kasir penjualan</h2><p>Pindai barcode atau pilih barang, lalu selesaikan pembayaran.</p></div><span className="live-label"><i/> SIAP MELAYANI</span></div>
        <div className="pos-layout"><section className="surface product-picker"><div className="section-heading"><div><h3>Pilih barang</h3><p>Tambahkan produk ke keranjang transaksi.</p></div></div>
          <div className="scan-row"><div className="searchbox"><Barcode size={18}/><input value={scanCode} onChange={e=>setScanCode(e.target.value)} onKeyDown={e=>e.key==="Enter"&&void lookup(scanCode)} placeholder="Scan barcode / ketik kode lalu Enter"/></div><button className="button button-outline" onClick={()=>void startCamera()}><Barcode size={16}/> Kamera</button></div>
          {camera&&<div className="camera-box"><video ref={videoRef}/><button className="icon-btn" onClick={()=>setCamera(false)}><X size={16}/></button></div>}
          <div className="product-grid">{products.map(p=><button key={p.id} className="product-tile" onClick={()=>addToCart(p)} disabled={p.stock<=0}><span className="tile-icon"><Package size={21}/></span><b>{p.name}</b><small>{p.sku} · Stok {p.stock}</small><strong>{money(p.price)}</strong><span className="tile-add"><Plus size={14}/> Tambah</span></button>)}</div>
        </section>
        <section className="surface cart-panel"><div className="section-heading"><div><h3><ShoppingCart size={18}/> Keranjang</h3><p>{cart.reduce((n,x)=>n+x.quantity,0)} item dipilih</p></div><button className="text-button" onClick={()=>setCart([])}>Kosongkan</button></div>
          <Field label="Nama pelanggan"><input value={customer} onChange={e=>setCustomer(e.target.value)} placeholder="Pelanggan umum"/></Field>
          <div className="cart-lines">{cart.map(x=><div className="cart-line" key={x.product.id}><div className="cart-product"><b>{x.product.name}</b><small>{money(x.product.price)} / {x.product.unit}</small></div><div className="qty-control"><button onClick={()=>changeCart(x.product.id,x.quantity-1)}>−</button><span>{x.quantity}</span><button onClick={()=>changeCart(x.product.id,x.quantity+1)}>+</button></div><strong>{money(x.product.price*x.quantity)}</strong><button className="remove-btn" onClick={()=>removeCart(x.product.id)}><X size={15}/></button></div>)}
            {!cart.length&&<Empty text="Keranjang masih kosong. Pilih barang di sebelah kiri."/>}
          </div>
          <div className="bill"><div><span>Subtotal</span><b>{money(subtotal)}</b></div><div className="discount-field"><label>Diskon (Rp)</label><input type="number" min="0" max={subtotal} value={discount} onChange={e=>setDiscount(e.target.value)}/></div><div className="bill-total"><span>Total tagihan</span><strong>{money(total)}</strong></div>
            <Field label="Metode pembayaran"><select value={payment} onChange={e=>setPayment(e.target.value)}><option>Tunai</option><option>Transfer</option><option>QRIS</option><option>Debit</option></select></Field>
            <Field label="Uang diterima (Rp)"><input type="number" min="0" value={paid} onChange={e=>setPaid(e.target.value)} placeholder="Masukkan nominal pembayaran"/></Field>
            <div className="change-row"><span>Kembalian</span><b>{money(change)}</b></div>
            <button className="button button-primary checkout" onClick={()=>void checkout()} disabled={busy||!cart.length||paidValue<total}><Check size={17}/> Proses pembayaran</button>
          </div>
        </section></div>
        {lastSale&&<section className="surface receipt"><div><Check size={19}/><b>Transaksi terakhir: {lastSale.invoice}</b><span>{money(lastSale.total)}</span></div><button className="button button-outline" onClick={()=>window.print()}><Printer size={16}/> Cetak bukti</button></section>}
      </div>}

      {tab==="purchases"&&<div className="page-content"><div className="page-intro"><div><h2>Penerimaan barang</h2><p>Catat pembelian dari supplier dan tambahkan stok secara otomatis.</p></div></div>
        <section className="surface"><div className="section-heading"><div><h3>Input barang masuk</h3><p>Setiap transaksi akan tercatat dalam riwayat pembelian dan mutasi stok.</p></div></div>
          <Field label="Nama supplier"><input value={supplier} onChange={e=>setSupplier(e.target.value)} placeholder="Nama pemasok / distributor"/></Field>
          <div className="purchase-add"><Field label="Pilih barang"><select value={purchaseProduct} onChange={e=>setPurchaseProduct(e.target.value)}><option value="">Pilih barang...</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · stok {p.stock}</option>)}</select></Field><Field label="Jumlah masuk"><input type="number" min="1" value={purchaseQty} onChange={e=>setPurchaseQty(e.target.value)}/></Field><Field label="Harga beli per unit (Rp)"><input type="number" min="0" value={purchaseCost} onChange={e=>setPurchaseCost(e.target.value)}/></Field><button className="button button-primary" onClick={addPurchaseItem}><Plus size={16}/> Tambahkan</button></div>
          {purchaseCart.length>0&&<div className="table-wrap"><table><thead><tr><th>Barang</th><th>Qty</th><th>Harga beli</th><th>Total</th><th/></tr></thead><tbody>{purchaseCart.map(x=><tr key={x.product.id}><td>{x.product.name}</td><td>{x.quantity} {x.product.unit}</td><td>{money(x.cost||0)}</td><td>{money((x.cost||0)*x.quantity)}</td><td><button className="remove-btn" onClick={()=>setPurchaseCart(old=>old.filter(y=>y.product.id!==x.product.id))}><X size={15}/></button></td></tr>)}</tbody></table></div>}
          <div className="purchase-footer"><b>Total pembelian: {money(purchaseCart.reduce((n,x)=>n+(x.cost||0)*x.quantity,0))}</b><button className="button button-primary" disabled={busy||!purchaseCart.length} onClick={()=>void savePurchase()}><ArrowDownToLine size={16}/> Simpan & tambah stok</button></div>
        </section>
        <section className="surface"><div className="section-heading"><div><h3>Riwayat pembelian</h3><p>100 transaksi terakhir</p></div></div><div className="table-wrap"><table><thead><tr><th>No. transaksi</th><th>Supplier</th><th>Tanggal</th><th>Total</th></tr></thead><tbody>{purchases.map(p=><tr key={p.id}><td><b>{p.invoice}</b></td><td>{p.supplier_name||"-"}</td><td>{dateTime(p.created_at)}</td><td><b>{money(p.total)}</b></td></tr>)}</tbody></table>{!purchases.length&&<Empty text="Belum ada pembelian yang dicatat."/>}</div></section>
      </div>}

      {tab==="movements"&&<div className="page-content"><div className="page-intro"><div><h2>Mutasi persediaan</h2><p>Jejak barang masuk, penjualan, dan penyesuaian stok.</p></div></div><section className="surface"><div className="table-wrap"><table><thead><tr><th>Waktu</th><th>Nama barang</th><th>Perubahan</th><th>Keterangan</th></tr></thead><tbody>{movements.map(m=><tr key={m.id}><td>{dateTime(m.created_at)}</td><td><b>{m.product_name}</b></td><td><span className={m.change>0?"movement-in":"movement-out"}>{m.change>0?"+":""}{m.change}</span></td><td>{m.note}</td></tr>)}</tbody></table>{!movements.length&&<Empty text="Belum ada aktivitas mutasi stok."/>}</div></section></div>}

      {tab==="reports"&&<div className="page-content"><div className="page-intro"><div><h2>Laporan penjualan</h2><p>Riwayat transaksi dan ringkasan omzet toko.</p></div><button className="button button-outline" onClick={()=>window.print()}><Printer size={16}/> Cetak laporan</button></div><div className="metric-grid report-metrics"><Metric icon={<ShoppingCart/>} label="Total transaksi" value={String(stats.sales_count)} hint="Seluruh transaksi tersimpan" tone="green"/><Metric icon={<WalletIcon/>} label="Omzet hari ini" value={money(stats.revenue_today)} hint="Berdasarkan transaksi hari ini" tone="blue"/></div><section className="surface"><div className="section-heading"><div><h3>Riwayat transaksi</h3><p>100 transaksi penjualan terakhir</p></div></div><div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Pelanggan</th><th>Tanggal</th><th>Metode</th><th>Total</th><th>Kembalian</th></tr></thead><tbody>{sales.map(s=><tr key={s.id}><td><b>{s.invoice}</b></td><td>{s.customer_name}</td><td>{dateTime(s.created_at)}</td><td><span className="soft-tag">{s.payment_method}</span></td><td><b>{money(s.total)}</b></td><td>{money(s.change)}</td></tr>)}</tbody></table>{!sales.length&&<Empty text="Belum ada transaksi penjualan."/>}</div></section></div>}

      {tab==="users"&&<UserManagement/>}\n\n      {tab==="locations"&&<div className="page-content"><div className="page-intro"><div><h2>Lokasi penyimpanan</h2><p>Atur gudang, rak, lorong, dan area penyimpanan barang.</p></div></div><section className="surface"><div className="section-heading"><div><h3>Tambah lokasi baru</h3><p>Gunakan kode lokasi yang mudah ditemukan oleh staf.</p></div></div><form className="inline-form" onSubmit={createLocation}><input required value={locationName} onChange={e=>setLocationName(e.target.value)} placeholder="Contoh: Gudang B2 / Rak Pipa A"/><button className="button button-primary"><Plus size={16}/> Tambah lokasi</button></form></section><div className="location-grid">{locations.map(l=><div className="surface location-card" key={l.id}><div className="location-icon"><Building2 size={22}/></div><div><b>{l.name}</b><small>{l.description||"Area penyimpanan toko"}</small></div><span className="location-id">#{String(l.id).padStart(3,"0")}</span></div>)}{!locations.length&&<Empty text="Belum ada lokasi penyimpanan."/>}</div></div>}
      <footer className="footer">BangunanOS <span>•</span> Sistem Operasional Toko Bangunan <span>•</span> Data tersimpan di database toko</footer>
    </section>
  </main>;
}

function Metric({icon,label,value,hint,tone}:{icon:React.ReactNode;label:string;value:string;hint:string;tone:string}){
  return <div className="metric-card"><div className={"metric-icon "+tone}>{icon}</div><div className="metric-label">{label}</div><strong>{value}</strong><small>{hint}</small></div>;
}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
function Empty({text}:{text:string}){return <div className="empty-state"><Package size={24}/><span>{text}</span></div>;}
function WalletIcon(){return <ArrowUpRight/>;}
function ProductTable({products,onAdjust,onAdd}:{products:Product[];onAdjust:(p:Product)=>void;onAdd:(p:Product)=>void}){
  return <div className="table-wrap"><table><thead><tr><th>Nama barang</th><th>SKU / Barcode</th><th>Lokasi</th><th>Stok</th><th>Harga jual</th><th>Aksi</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td><b>{p.name}</b><small className="cell-sub">{p.category||"Umum"} · {p.unit}</small></td><td>{p.sku}<small className="cell-sub mono">{p.barcode}</small></td><td>{p.locations.join(", ")||"Belum diatur"}</td><td><span className={p.stock<=p.min_stock?"stock-low":"stock-ok"}>{p.stock} {p.unit}</span></td><td>{money(p.price)}</td><td><div className="row-actions"><button title="Tambah ke kasir" onClick={()=>onAdd(p)}><ShoppingCart size={15}/></button><button title="Penyesuaian stok" onClick={()=>onAdjust(p)}><Activity size={15}/></button><a title="Cetak barcode" href={API+"/products/"+p.id+"/barcode.svg"} target="_blank" rel="noreferrer"><Barcode size={15}/></a></div></td></tr>)}</tbody></table>{!products.length&&<Empty text="Barang belum tersedia. Tambahkan barang pertama."/>}</div>;
}


function UserManagement(){
  const [users,setUsers]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [username,setUsername]=useState("");
  const [fullName,setFullName]=useState("");
  const [password,setPassword]=useState("");
  const [currentPassword,setCurrentPassword]=useState("");
  const [newPassword,setNewPassword]=useState("");
  const [busy,setBusy]=useState(false);
  async function loadUsers(){
    setLoading(true);
    try{setUsers(await request("/auth/users"));setError("");}
    catch(e){setError(e instanceof Error?e.message:"Gagal memuat pengguna");}
    finally{setLoading(false);}
  }
  useEffect(()=>{void loadUsers();},[]);
  async function addUser(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError("");setMessage("");
    try{await request("/auth/users",{method:"POST",body:JSON.stringify({username,full_name:fullName,password})});setUsername("");setFullName("");setPassword("");setMessage("Akun pengguna berhasil dibuat.");await loadUsers();}
    catch(e){setError(e instanceof Error?e.message:"Gagal membuat akun");}finally{setBusy(false);}
  }
  async function toggleUser(user:any){
    try{await request("/auth/users/"+user.id,{method:"PATCH",body:JSON.stringify({full_name:user.full_name,is_active:!user.is_active})});setMessage("Status akun diperbarui.");await loadUsers();}
    catch(e){setError(e instanceof Error?e.message:"Gagal memperbarui akun");}
  }
  async function removeUser(user:any){
    if(!window.confirm("Hapus akun "+user.username+"?"))return;
    try{await request("/auth/users/"+user.id,{method:"DELETE"});setMessage("Akun berhasil dihapus.");await loadUsers();}
    catch(e){setError(e instanceof Error?e.message:"Gagal menghapus akun");}
  }
  async function changePassword(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError("");setMessage("");
    try{await request("/auth/password",{method:"PUT",body:JSON.stringify({current_password:currentPassword,new_password:newPassword})});setCurrentPassword("");setNewPassword("");setMessage("Password berhasil diganti.");}
    catch(e){setError(e instanceof Error?e.message:"Gagal mengganti password");}finally{setBusy(false);}
  }
  return <div className="page-content">
    <div className="page-intro"><div><h2>Akun & pengguna</h2><p>Kelola akun yang bisa masuk ke dashboard toko.</p></div></div>
    {error&&<div className="user-alert">{error}</div>}{message&&<div className="user-success">{message}</div>}
    <section className="surface"><div className="section-heading"><div><h3>Daftar pengguna</h3><p>Pembuatan dan penghapusan akun hanya dapat dilakukan pemilik.</p></div><button className="button button-outline" onClick={()=>void loadUsers()}>Muat ulang</button></div>
      {loading?<p className="user-muted">Memuat daftar akun...</p>:users.length?<div className="table-wrap"><table><thead><tr><th>Nama</th><th>Username</th><th>Status</th><th>Jenis akun</th><th>Aksi</th></tr></thead><tbody>{users.map(u=><tr key={u.id}><td><b>{u.full_name}</b></td><td>{u.username}</td><td><span className={u.is_active?"stock-ok":"stock-low"}>{u.is_active?"Aktif":"Nonaktif"}</span></td><td>{u.is_owner?"Pemilik":"Pengguna"}</td><td>{u.is_owner?<span className="user-muted">Akun utama</span>:<div className="row-actions"><button onClick={()=>void toggleUser(u)} title={u.is_active?"Nonaktifkan":"Aktifkan"}>{u.is_active?"⏸":"▶"}</button><button onClick={()=>void removeUser(u)} title="Hapus akun">×</button></div>}</td></tr>)}</tbody></table></div>:<p className="user-muted">Belum ada data pengguna atau akun Anda bukan pemilik.</p>}
    </section>
    <div className="user-form-grid">
      <section className="surface"><div className="section-heading"><div><h3>Tambah pengguna</h3><p>Buat username dan password untuk karyawan.</p></div></div><form onSubmit={addUser}><Field label="Nama lengkap"><input required value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Nama karyawan"/></Field><Field label="Username"><input required minLength={3} value={username} onChange={e=>setUsername(e.target.value)} placeholder="contoh: kasir01"/></Field><Field label="Password awal (min. 8 karakter)"><input required minLength={8} type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Buat password"/></Field><button className="button button-primary" disabled={busy}>Buat akun pengguna</button></form></section>
      <section className="surface"><div className="section-heading"><div><h3>Ganti password saya</h3><p>Gunakan password baru minimal 8 karakter.</p></div></div><form onSubmit={changePassword}><Field label="Password saat ini"><input required type="password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)}/></Field><Field label="Password baru"><input required minLength={8} type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></Field><button className="button button-primary" disabled={busy}>Simpan password baru</button></form></section>
    </div>
  </div>;
}
