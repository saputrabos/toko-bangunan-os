"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader, BrowserQRCodeSvgWriter, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { useAuthProfile } from "./auth-profile-context";
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowUpRight, Barcode, Boxes,
  Building2, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardList, LayoutDashboard, MapPin,
  Package, Plus, Printer, QrCode, RefreshCw, Search, ShoppingCart, Trash2, Truck, Users, X
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
type Product = { id:number; sku:string; name:string; category:string; unit:string; barcode:string; factory_barcode?:string; stock:number; min_stock:number; price:number; cost:number; created_at:string|null; locations:string[] };
type Location = { id:number; name:string; description:string };
type CartItem = { product:Product; quantity:number; cost?:number; unit_price?:number };
type Sale = { id:number; invoice:string; customer_name:string; cashier_user_id?:number|null; cashier_name?:string|null; subtotal:number; discount:number; total:number; paid:number; change:number; balance:number; transaction_type?:"sale"|"nempil"; payment_method:string; status:string; cancel_reason:string; created_at:string; items:{product_name:string;quantity:number;price:number;line_total:number}[] };
type Purchase = { id:number; invoice:string; supplier_name:string; total:number; paid_amount:number; debt:number; payment_status:string; note:string; created_at:string; items:{product_id:number;product_name:string;quantity:number;cost:number;line_total:number}[] };
type Stats = { products:number; locations:number; low_stock:number; total_units:number; revenue_today:number; transactions_today:number; sales_count:number; supplier_debt:number; weekly_best_seller:{name:string;quantity:number}|null; recent_sales:Sale[] };
type DaySummary = { transaction_count:number; revenue:number; gross_profit:number; expenses:number; net_profit:number };
type DayDetails = DaySummary & { date:string; sales:Sale[] };
type Tab = "overview"|"products"|"pos"|"purchases"|"movements"|"reports"|"debt"|"customer-debt"|"finance"|"locations"|"users"|"reset-data";
const money = (n:number) => "Rp " + (n||0).toLocaleString("id-ID");
const dateTime = (s:string) => s ? new Date(s).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"}) : "-";
const weekdayDate = (s:string|null) => s ? new Date(s).toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric"}) : "-";
const dateKey = (d:Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const salePaymentStatus = (sale:Sale) => `${sale.transaction_type==="nempil"?"Nempil · ":""}${sale.status==="cancelled"?"Dibatalkan":sale.balance>0?(sale.paid>0?"Sebagian":"Belum lunas"):"Lunas"}`;
const salePaymentTone = (sale:Sale) => sale.status==="cancelled"||sale.balance>0 ? "stock-low" : "stock-ok";

async function request(path:string, options?:RequestInit) {
  const token = typeof window !== "undefined" ? localStorage.getItem("toko_access_token") : null;
  const response = await fetch(API+path, { ...options, headers:{ "Content-Type":"application/json", ...(token ? { Authorization: "Bearer "+token } : {}), ...(options?.headers||{}) } });
  const data = await response.json().catch(()=>({detail:"Respons server tidak valid"}));
  if (!response.ok) throw new Error(data.detail || "Permintaan gagal");
  return data;
}

async function requestReport(path:string) {
  const token=localStorage.getItem("toko_access_token");
  const response=await fetch(API+path,{headers:token?{Authorization:"Bearer "+token}:{}});
  if(!response.ok){
    const data=await response.json().catch(()=>({detail:"Permintaan laporan gagal"}));
    throw new Error(typeof data.detail==="string"?data.detail:"Permintaan laporan gagal");
  }
  return response;
}

export default function Home() {
  const {user} = useAuthProfile();
  const [tab,setTab] = useState<Tab>("overview");
  const [products,setProducts] = useState<Product[]>([]);
  const [locations,setLocations] = useState<Location[]>([]);
  const [sales,setSales] = useState<Sale[]>([]);
  const [purchases,setPurchases] = useState<Purchase[]>([]);
  const [movements,setMovements] = useState<any[]>([]);
  const [stats,setStats] = useState<Stats>({products:0,locations:0,low_stock:0,total_units:0,revenue_today:0,transactions_today:0,sales_count:0,supplier_debt:0,weekly_best_seller:null,recent_sales:[]});
  const [search,setSearch] = useState("");
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [sidebarCollapsed,setSidebarCollapsed] = useState(false);
  const [camera,setCamera] = useState(false);
  const [scanCode,setScanCode] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerControlsRef = useRef<IScannerControls|null>(null);
  const scannerCancelledRef = useRef(false);
  const scannerCompleteRef = useRef(false);

  const [form,setForm] = useState({name:"",sku:"",category:"",unit:"pcs",stock:"0",min_stock:"0",price:"0",cost:"0",barcode:"",factory_barcode:"",location_id:""});
  const [locationName,setLocationName] = useState("");
  const [cart,setCart] = useState<CartItem[]>([]);
  const [customer,setCustomer] = useState("");
  const [checkoutMode,setCheckoutMode] = useState<"sale"|"debt"|"request"|"nempil">("sale");
  const [discount,setDiscount] = useState("0");
  const [paid,setPaid] = useState("");
  const [payment,setPayment] = useState("Tunai");
  const [supplier,setSupplier] = useState("");
  const [purchaseCart,setPurchaseCart] = useState<CartItem[]>([]);
  const [purchaseProduct,setPurchaseProduct] = useState("");
  const [purchaseQty,setPurchaseQty] = useState("1");
  const [purchaseCost,setPurchaseCost] = useState("0");
  const [purchasePaid,setPurchasePaid] = useState("0");
  const [lastSale,setLastSale] = useState<Sale|null>(null);
  const [report,setReport] = useState<any>(null);
  const [supplierDebt,setSupplierDebt] = useState<{total:number;items:Purchase[]}>({total:0,items:[]});
  const [customerDebt,setCustomerDebt] = useState<{total:number;items:Sale[]}>({total:0,items:[]});
  const [expenses,setExpenses] = useState<any[]>([]);
  const [expenseCategory,setExpenseCategory]=useState("Operasional");
  const [expenseDescription,setExpenseDescription]=useState("");
  const [expenseAmount,setExpenseAmount]=useState("");
  const [calendarMonth,setCalendarMonth]=useState(()=>{const now=new Date();return new Date(now.getFullYear(),now.getMonth(),1);});
  const [selectedDate,setSelectedDate]=useState(()=>dateKey(new Date()));
  const [calendarDays,setCalendarDays]=useState<Record<string,DaySummary>>({});
  const [dayDetails,setDayDetails]=useState<DayDetails|null>(null);
  const [calendarError,setCalendarError]=useState("");

  const stopCamera=useCallback(()=>{
    scannerCancelledRef.current=true;
    scannerControlsRef.current?.stop();
    scannerControlsRef.current=null;
    setCamera(false);
  },[]);

  const load = useCallback(async () => {
    try {
      if(!user.is_owner){
        const [p,s] = await Promise.all([
          request("/products?search="+encodeURIComponent(search)),
          request("/dashboard")
        ]);
        setProducts(p); setStats(s); setError("");
        return;
      }
      const [p,l,s,sa,pu,m,r,d,cd,e] = await Promise.all([
        request("/products?search="+encodeURIComponent(search)), request("/locations"), request("/dashboard"),
        request("/sales"), request("/purchases"), request("/stock-movements"), request("/reports"), request("/supplier-debt"), request("/customer-debts"), request("/expenses")
      ]);
      setProducts(p); setLocations(l); setStats(s); setSales(sa); setPurchases(pu); setMovements(m); setReport(r); setSupplierDebt(d); setCustomerDebt(cd); setExpenses(e);
      setError("");
    } catch(e) { setError(e instanceof Error?e.message:"Backend belum tersambung. Jalankan FastAPI di port 8000."); }
  },[search,user.is_owner]);
  useEffect(()=>{ void load(); },[load]);
  useEffect(()=>()=>{scannerCancelledRef.current=true;scannerControlsRef.current?.stop();scannerControlsRef.current=null;},[]);
  useEffect(()=>{if(tab!=="pos"&&camera)stopCamera();},[tab,camera,stopCamera]);
  useEffect(()=>{
    if(localStorage.getItem("toko_sidebar_collapsed")==="true")setSidebarCollapsed(true);
  },[]);
  function toggleSidebar(){
    setSidebarCollapsed(old=>{
      const next=!old;
      localStorage.setItem("toko_sidebar_collapsed",String(next));
      return next;
    });
  }

  const monthKey=`${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth()+1).padStart(2,"0")}`;
  useEffect(()=>{
    if(tab!=="overview"||!user.is_owner)return;
    let active=true;
    request("/reports/calendar?month="+monthKey)
      .then(data=>{if(active){setCalendarDays(data.days||{});setCalendarError("");}})
      .catch(e=>{if(active)setCalendarError(e instanceof Error?e.message:"Gagal memuat kalender transaksi");});
    return ()=>{active=false;};
  },[monthKey,tab,user.is_owner]);
  useEffect(()=>{
    if(tab!=="overview"||!user.is_owner)return;
    let active=true;
    setDayDetails(null);
    request("/reports/day?day="+selectedDate)
      .then((data:DayDetails)=>{if(!Array.isArray(data.sales))throw new Error("Data transaksi harian dari server tidak valid");if(active)setDayDetails(data);})
      .catch(e=>{if(active)setCalendarError(e instanceof Error?e.message:"Gagal memuat transaksi tanggal ini");});
    return ()=>{active=false;};
  },[selectedDate,tab,user.is_owner]);

  const lowStock = useMemo(()=>products.filter(p=>p.stock<=p.min_stock),[products]);
  const purchaseTotal = useMemo(()=>purchaseCart.reduce((n,x)=>n+(x.cost||0)*x.quantity,0),[purchaseCart]);
  const purchasePaidNumber = Math.max(0,Math.min(Number(purchasePaid)||0,purchaseTotal));
  const purchaseDebt = Math.max(0,purchaseTotal-purchasePaidNumber);
  const calendarCells=useMemo(()=>{
    const weekdayOffset=(calendarMonth.getDay()+6)%7;
    const daysInMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,0).getDate();
    return Array.from({length:weekdayOffset+daysInMonth},(_,index)=>index<weekdayOffset?null:index-weekdayOffset+1);
  },[calendarMonth]);
  const maxDailyRevenue=useMemo(()=>Math.max(0,...Object.values(calendarDays).map(day=>day.revenue)),[calendarDays]);
  const subtotal = cart.reduce((sum,x)=>sum+(checkoutMode==="nempil"?(x.unit_price??x.product.price):x.product.price)*x.quantity,0);
  const discountValue = Math.max(0,Number(discount)||0);
  const total = Math.max(0,subtotal-discountValue);
  const paidValue = Math.max(0,Number(paid)||0);
  const change = Math.max(0,paidValue-total);
  const totalExpenses = expenses.reduce((sum,x)=>sum+(Number(x.amount)||0),0);

  const flash=useCallback((message:string,isError=false)=>{ setNotice(message); setError(isError?message:""); window.setTimeout(()=>setNotice(""),4500); },[]);
  function addToCart(product:Product){
    setCart(old=>{ const found=old.find(x=>x.product.id===product.id); return found?old.map(x=>x.product.id===product.id?{...x,quantity:x.quantity+1}:x):[...old,{product,quantity:1,unit_price:product.price}]; });
  }
  function changeCart(id:number,quantity:number){ setCart(old=>old.map(x=>x.product.id===id?{...x,quantity:Math.max(1,quantity)}:x)); }
  function changeCartUnitPrice(id:number,unit_price:number){const price=Number.isFinite(unit_price)?Math.max(0,Math.round(unit_price)):0;setCart(old=>old.map(x=>x.product.id===id?{...x,unit_price:price}:x));}
  function removeCart(id:number){ setCart(old=>old.filter(x=>x.product.id!==id)); }

  async function addProduct(e:React.FormEvent){
    e.preventDefault(); setBusy(true);
    try {
      const d=await request("/products",{method:"POST",body:JSON.stringify({...form,stock:Number(form.stock),min_stock:Number(form.min_stock),price:Number(form.price),cost:Number(form.cost),location_id:form.location_id?Number(form.location_id):null,barcode:form.barcode||null,factory_barcode:form.factory_barcode||null})});
      setForm({name:"",sku:"",category:"",unit:"pcs",stock:"0",min_stock:"0",price:"0",cost:"0",barcode:"",factory_barcode:"",location_id:""});
      flash("Barang tersimpan. Barcode internal: "+d.barcode); await load();
    }catch(e){flash(e instanceof Error?e.message:"Gagal menyimpan barang",true);} finally{setBusy(false);}
  }
  async function createLocation(e:React.FormEvent){
    e.preventDefault(); try{await request("/locations",{method:"POST",body:JSON.stringify({name:locationName})});setLocationName("");flash("Lokasi penyimpanan berhasil ditambahkan");await load();}catch(e){flash(e instanceof Error?e.message:"Gagal menambah lokasi",true);}
  }
  async function deleteLocation(location:Location){
    if(!window.confirm(`Hapus lokasi "${location.name}"? Barang yang terkait tetap ada, tetapi lokasi penyimpanannya akan dikosongkan.`))return;
    try{await request("/locations/"+location.id,{method:"DELETE"});flash("Lokasi dihapus; barang terkait tetap tersimpan tanpa lokasi");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal menghapus lokasi",true);}
  }
  async function lookup(code:string){
    if(!code.trim())return;
    try{const p=await request("/scan/"+encodeURIComponent(code.trim())); addToCart(p); setScanCode(""); flash("Barang ditemukan: "+p.name+" — "+p.stock+" "+p.unit+" tersedia");}
    catch(e){flash(e instanceof Error?e.message:"Barcode tidak ditemukan",true);}
  }
  async function startCamera(){
    scannerControlsRef.current?.stop();
    scannerControlsRef.current=null;
    scannerCancelledRef.current=false;
    scannerCompleteRef.current=false;
    setCamera(true);
    window.setTimeout(async()=>{
      const video=videoRef.current;
      if(!video||scannerCancelledRef.current)return;
      try{
        const hints=new Map<DecodeHintType,boolean|BarcodeFormat[]>([
          [DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.CODE_128,BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,BarcodeFormat.UPC_A,BarcodeFormat.UPC_E,BarcodeFormat.CODE_39,BarcodeFormat.ITF,BarcodeFormat.QR_CODE]],
          [DecodeHintType.TRY_HARDER,true],
        ]);
        const reader=new BrowserMultiFormatReader(hints);
        const controls=await reader.decodeFromConstraints({
          audio:false,
          video:{
            facingMode:{ideal:"environment"},
            width:{ideal:1920},
            height:{ideal:1080},
          },
        },video,(result,_error,activeControls)=>{
          if(!result||scannerCancelledRef.current||scannerCompleteRef.current)return;
          scannerCompleteRef.current=true;
          activeControls.stop();
          scannerControlsRef.current=null;
          setCamera(false);
          void lookup(result.getText());
        });
        if(scannerCancelledRef.current||scannerCompleteRef.current)controls.stop();
        else scannerControlsRef.current=controls;
      }catch(e){
        if(scannerCancelledRef.current)return;
        stopCamera();
        const message=e instanceof Error&&e.name==="NotAllowedError"
          ?"Izin kamera ditolak. Aktifkan izin kamera di browser."
          :"Kamera gagal dibuka. Pastikan kamera tidak dipakai aplikasi lain dan gunakan HTTPS/localhost.";
        flash(message,true);
      }
    },180);
  }
  async function checkout(){
    if(!cart.length)return flash("Keranjang masih kosong",true);
    if(checkoutMode==="debt"&&!customer.trim())return flash("Nama pelanggan wajib diisi untuk transaksi hutang",true);
    if((checkoutMode==="sale"||checkoutMode==="nempil")&&paidValue<total)return flash("Uang pembayaran masih kurang",true);
    if(checkoutMode==="debt"&&paidValue>total)return flash("Pembayaran awal melebihi total transaksi",true);
    setBusy(true);
    try{
      if(checkoutMode==="request"){
        const result=await request("/cashier/requests",{method:"POST",body:JSON.stringify({customer_name:customer.trim()||"Pelanggan umum",items:cart.map(x=>({product_id:x.product.id,quantity:x.quantity}))})});
        setCart([]);setCustomer("");setCheckoutMode("sale");setDiscount("0");setPaid("");setLastSale(null);
        flash(result.message||"Barang diminta dicatat sebagai pengeluaran dan stok dikurangi");
        await load();
        return;
      }
      const sale=await request("/sales",{method:"POST",body:JSON.stringify({customer_name:customer.trim()||"Pelanggan umum",discount:discountValue,paid:paidValue,transaction_type:checkoutMode==="nempil"?"nempil":"sale",payment_method:checkoutMode==="debt"?"Hutang":payment,items:cart.map(x=>({product_id:x.product.id,quantity:x.quantity,...(checkoutMode==="nempil"?{unit_price:x.unit_price??x.product.price}:{})}))})});
      setLastSale(sale);setCart([]);setCustomer("");setCheckoutMode("sale");setDiscount("0");setPaid("");flash(checkoutMode==="debt"?"Piutang pelanggan dicatat. "+sale.invoice:"Transaksi berhasil. "+sale.invoice);await load();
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
    if(!supplier.trim())return flash("Isi nama supplier terlebih dahulu",true);
    setBusy(true);
    try{
      const result:Purchase=await request("/purchases",{method:"POST",body:JSON.stringify({supplier_name:supplier.trim(),note:"Penerimaan stok",paid_amount:purchasePaidNumber,items:purchaseCart.map(x=>({product_id:x.product.id,quantity:x.quantity,cost:x.cost||0}))})});
      setProducts(old=>old.map(product=>{
        const item=result.items.find(x=>x.product_id===product.id);
        return item?{...product,stock:product.stock+item.quantity,cost:item.cost}:product;
      }));
      setPurchases(old=>[result,...old.filter(p=>p.id!==result.id)].slice(0,100));
      setPurchaseCart([]);setSupplier("");setPurchasePaid("0");flash("Stok masuk berhasil dicatat: "+result.invoice);await load();
    }
    catch(e){flash(e instanceof Error?e.message:"Gagal menyimpan pembelian",true);}finally{setBusy(false);}
  }
  async function deleteProduct(p:Product){
    if(!window.confirm(`Hapus ${p.name} dari katalog? Riwayat transaksi lama tetap disimpan.`))return;
    try{
      await request("/products/"+p.id,{method:"DELETE"});
      setCart(old=>old.filter(item=>item.product.id!==p.id));
      setPurchaseCart(old=>old.filter(item=>item.product.id!==p.id));
      flash("Barang dihapus dari katalog"); await load();
    }catch(e){flash(e instanceof Error?e.message:"Gagal menghapus barang",true);}
  }
  async function editProduct(p:Product){
    const name=window.prompt("Nama barang",p.name); if(name===null)return;
    const sku=window.prompt("SKU / kode barang",p.sku); if(sku===null)return;
    const category=window.prompt("Kategori",p.category||""); if(category===null)return;
    const priceRaw=window.prompt("Harga jual",String(p.price)); if(priceRaw===null)return;
    const costRaw=window.prompt("Harga modal / beli",String(p.cost||0)); if(costRaw===null)return;
    const minRaw=window.prompt(`Batas minimum stok untuk ${p.name} saja`,String(p.min_stock)); if(minRaw===null)return;
    const barcode=window.prompt("Barcode",p.barcode); if(barcode===null)return;
    const price=Number(priceRaw),cost=Number(costRaw),min_stock=Number(minRaw);
    if(!name.trim()||!sku.trim()||!barcode.trim()||!Number.isFinite(price)||!Number.isFinite(cost)||!Number.isInteger(min_stock))return flash("Data barang tidak valid",true);
    try{
      const locationId=locations.find(location=>p.locations.some(value=>value.startsWith(location.name+" (")))?.id??null;
      await request("/products/"+p.id,{method:"PUT",body:JSON.stringify({name:name.trim(),sku:sku.trim(),category:category?.trim()||"",unit:p.unit,barcode:barcode.trim(),factory_barcode:p.factory_barcode||null,min_stock,price,cost,location_id:locationId})});
      flash("Informasi barang berhasil diperbarui"); await load();
    }catch(e){flash(e instanceof Error?e.message:"Gagal mengubah barang",true);}
  }
  async function updateProductLocation(product:Product,locationId:number|null){
    const currentLocationId=locations.find(location=>product.locations.some(value=>value.startsWith(location.name+" (")))?.id??null;
    if(currentLocationId===locationId)return;
    setBusy(true);
    try{
      await request("/products/"+product.id,{method:"PUT",body:JSON.stringify({name:product.name,sku:product.sku,category:product.category,unit:product.unit,barcode:product.barcode,factory_barcode:product.factory_barcode||null,min_stock:product.min_stock,price:product.price,cost:product.cost,location_id:locationId})});
      flash("Lokasi penyimpanan barang diperbarui");await load();
    }catch(e){flash(e instanceof Error?e.message:"Gagal mengubah lokasi barang",true);await load();}
    finally{setBusy(false);}
  }
  function writeCodeLabels(win:Window,items:Product[],codeType:"barcode"|"qr"|"both"){
    const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]||char));
    const codeTypes=codeType==="both"?["barcode","qr"] as const:[codeType];
    const codeName=codeType==="both"?"Barcode dan QR":codeType==="barcode"?"Barcode 1D":"QR Code";
    const labels=items.flatMap(p=>codeTypes.map(type=>{
      const name=escapeHtml(p.name),barcode=escapeHtml(p.barcode);
      const code=type==="barcode"
        ?`<img class="barcode" src="${API}/products/${p.id}/barcode.svg" alt="Barcode ${barcode}">`
        :`<img class="qr" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(new BrowserQRCodeSvgWriter().write(p.barcode,240,240)))}" alt="QR code ${barcode}">`;
      return `<section class="label"><div class="name">${name}</div><div class="code-kind">${type==="barcode"?"Barcode 1D":"QR Code"}</div>${code}<div class="code-value">${barcode}</div><div class="price">${money(p.price)}</div></section>`;
    })).join("");
    win.document.write(`<html><head><title>Cetak ${codeName}</title><style>@page{size:58mm auto;margin:2mm}body{width:54mm;margin:0;font-family:Arial;text-align:center}.label{border:1px dashed #777;padding:3mm 1mm;margin-bottom:2mm;break-after:page;page-break-after:always}.label:last-child{break-after:auto;page-break-after:auto}.name{font-size:11px;font-weight:bold}.price{font-size:15px;font-weight:bold;margin-top:3mm}.code-kind{font-size:7px;margin:2mm 0 1mm}.barcode{width:50mm;height:18mm;object-fit:contain}.code-value{font-size:7px;letter-spacing:.5px}.qr{display:block;width:20mm;height:20mm;object-fit:contain;margin:1mm auto}@media print{body{width:54mm}}</style></head><body>${labels}<script>onload=()=>print()</script></body></html>`);
    win.document.close();
  }
  function printLabel(p:Product){
    const win=window.open("", "_blank","width=420,height=520");
    if(!win)return;
    writeCodeLabels(win,[p],"both");
  }
  async function printAllCodes(codeType:"barcode"|"qr"){
    const win=window.open("", "_blank","width=420,height=520");
    if(!win)return flash("Izinkan pop-up untuk mencetak kode barang",true);
    try{
      const allProducts:Product[]=await request("/products");
      if(!allProducts.length){win.close();return flash("Belum ada barang untuk dicetak",true);}
      writeCodeLabels(win,allProducts,codeType);
    }catch(e){
      win.close();
      flash(e instanceof Error?e.message:"Gagal memuat daftar barang untuk dicetak",true);
    }
  }
  function printReceipt(s:Sale){
    const win=window.open("", "_blank","width=420,height=650");
    if(!win)return;
    const rows=s.items.map(i=>`<div class="row"><span>${i.quantity}x ${i.product_name}${s.transaction_type==="nempil"?` @ ${money(i.price)}`:""}</span><b>${money(i.line_total)}</b></div>`).join("");
    win.document.write(`<html><head><title>${s.invoice}</title><style>@page{size:58mm auto;margin:3mm}body{width:52mm;margin:0;font-family:'Courier New',monospace;font-size:10px}.center{text-align:center}.name{font-size:16px;font-weight:bold}.line{border-top:1px dashed #000;margin:6px 0}.row{display:flex;justify-content:space-between;gap:6px;margin:3px 0}.row span{max-width:34mm}.total{font-size:13px;font-weight:bold}@media print{button{display:none}}</style></head><body><div class="center"><div class="name">UD. BANGUN JAYA</div><small>Jual: kayu, semen, pasir & bahan bangunan</small><div>Jl. Atletik (depan) SDN Tasikmadu II</div><div>Telp: 0898-0535-906</div></div><div class="line"></div><div>${dateTime(s.created_at)}</div><div>${s.invoice}</div>${s.transaction_type==="nempil"?'<div>Jenis transaksi: Nempil</div>':""}<div>Pelanggan: ${s.customer_name}</div><div class="line"></div>${rows}<div class="line"></div><div class="row"><span>Subtotal</span><b>${money(s.subtotal)}</b></div><div class="row"><span>Diskon</span><b>${money(s.discount)}</b></div><div class="row total"><span>Total</span><b>${money(s.total)}</b></div><div class="row"><span>Bayar</span><b>${money(s.paid)}</b></div><div class="row"><span>Kembali</span><b>${money(s.change)}</b></div>${s.payment_method==="Hutang"?`<div class="row"><span>Sisa hutang</span><b>${money(s.balance)}</b></div>`:""}<div class="line"></div><div class="center">Terima kasih<br/>Barang yang sudah dibeli tidak dapat dikembalikan</div><script>onload=()=>print()</script></body></html>`);
    win.document.close();
  }
  async function downloadSalesReport(){
    try{
      const response=await requestReport("/reports/export.csv");
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");
      link.href=url;
      link.download="laporan-transaksi.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){flash(e instanceof Error?e.message:"Gagal mengunduh laporan",true);}
  }
  async function printReport(){
    const win=window.open("","_blank");
    if(!win)return flash("Izinkan pop-up untuk membuka laporan PDF",true);
    try{
      const response=await requestReport("/reports/print");
      win.document.open();
      win.document.write(await response.text());
      win.document.close();
    }catch(e){
      win.close();
      flash(e instanceof Error?e.message:"Gagal membuka laporan",true);
    }
  }
  async function cancelSale(s:Sale){
    if(s.status==="cancelled")return;
    const reason=window.prompt("Alasan pembatalan transaksi "+s.invoice,"Dibatalkan oleh kasir");
    if(reason===null)return;
    try{await request("/sales/"+s.id+"/cancel",{method:"POST",body:JSON.stringify({reason})});flash("Transaksi dibatalkan dan stok dikembalikan");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal membatalkan transaksi",true);}
  }
  async function deleteSaleHistory(s:Sale){
    if(!window.confirm(`Sembunyikan transaksi ${s.invoice} dari riwayat? Stok, mutasi, omzet, dan laba tidak berubah.`))return;
    try{await request("/sales/"+s.id,{method:"DELETE"});flash("Transaksi disembunyikan dari riwayat; laporan tetap menghitungnya");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal menyembunyikan transaksi",true);}
  }
  async function saveExpense(e:React.FormEvent){
    e.preventDefault();
    const amount=Number(expenseAmount);
    if(amount<=0)return flash("Nominal pengeluaran harus lebih dari nol",true);
    try{await request("/expenses",{method:"POST",body:JSON.stringify({category:expenseCategory,description:expenseDescription,amount})});setExpenseDescription("");setExpenseAmount("");flash("Pengeluaran operasional tersimpan");await load();}
    catch(err){flash(err instanceof Error?err.message:"Gagal menyimpan pengeluaran",true);}
  }
  async function resetAllData(){
    if(!window.confirm("Semua data usaha, termasuk barang, transaksi, stok, utang, piutang, dan pengeluaran akan dihapus. Akun pengguna tetap disimpan. Lanjutkan?"))return;
    const confirmation=window.prompt('Untuk konfirmasi, ketik "RESET DATA".');
    if(confirmation===null)return;
    if(confirmation.trim()!=="RESET DATA")return flash("Konfirmasi tidak sesuai. Data tidak diubah.",true);
    setBusy(true);
    try{
      const result=await request("/admin/reset-data",{method:"POST",body:JSON.stringify({confirmation:"RESET DATA"})});
      await load();
      setTab("overview");
      flash(result.message||"Semua data usaha berhasil direset. Akun tetap tersimpan.");
    }catch(e){flash(e instanceof Error?e.message:"Gagal mereset data",true);}
    finally{setBusy(false);}
  }
  async function paySupplier(p:Purchase){
    const raw=window.prompt("Nominal pembayaran untuk "+p.invoice+" (sisa "+money(p.debt)+")");
    if(raw===null)return;
    const amount=Number(raw);
    if(!Number.isFinite(amount)||amount<=0)return flash("Nominal pembayaran tidak valid",true);
    if(amount>p.debt)return flash("Pembayaran tidak boleh melebihi sisa utang "+money(p.debt),true);
    try{await request("/purchases/"+p.id+"/payment",{method:"POST",body:JSON.stringify({amount})});flash("Pembayaran utang supplier tersimpan");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal mencatat pembayaran",true);}
  }
  async function payCustomerDebt(s:Sale){
    const raw=window.prompt("Nominal pembayaran untuk "+s.invoice+" (sisa "+money(s.balance)+")");
    if(raw===null)return;
    const amount=Number(raw);
    if(!Number.isFinite(amount)||amount<=0)return flash("Nominal pembayaran tidak valid",true);
    if(amount>s.balance)return flash("Pembayaran tidak boleh melebihi sisa piutang "+money(s.balance),true);
    try{await request("/sales/"+s.id+"/payment",{method:"POST",body:JSON.stringify({amount})});flash("Pembayaran piutang pelanggan tersimpan");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal mencatat pembayaran piutang",true);}
  }
  async function deletePurchaseHistory(p:Purchase){
    if(!window.confirm(`Hapus riwayat barang masuk ${p.invoice}? Stok dan utang supplier tidak berubah.`))return;
    try{await request("/purchases/"+p.id,{method:"DELETE"});flash("Riwayat barang masuk disembunyikan; stok dan utang tetap");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal menghapus riwayat barang masuk",true);}
  }
  async function deleteMovement(m:any){
    if(!window.confirm(`Hapus catatan mutasi "${m.note}"? Stok dan transaksi sumber tidak berubah.`))return;
    try{await request("/stock-movements/"+m.id,{method:"DELETE"});flash("Catatan mutasi dihapus; stok tidak berubah");await load();}
    catch(e){flash(e instanceof Error?e.message:"Gagal menghapus catatan mutasi",true);}
  }
  function moveCalendarMonth(offset:number){
    const next=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+offset,1);
    setCalendarMonth(next);setSelectedDate(dateKey(next));setCalendarError("");
  }
  function selectCalendarDay(day:number){
    setSelectedDate(dateKey(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth(),day)));
    setCalendarError("");
  }

  const nav:{id:Tab;label:string;icon:any}[]=[
    {id:"overview",label:"Dashboard",icon:LayoutDashboard},{id:"pos",label:"Kasir",icon:ShoppingCart},
    {id:"products",label:"Persediaan",icon:Package},{id:"purchases",label:"Barang masuk",icon:Truck},
    {id:"movements",label:"Mutasi stok",icon:Activity},{id:"reports",label:"Laporan",icon:ClipboardList},{id:"debt",label:"Utang supplier",icon:Building2},{id:"customer-debt",label:"Piutang pelanggan",icon:WalletIcon},{id:"finance",label:"Keuangan",icon:WalletIcon},
    {id:"locations",label:"Lokasi gudang",icon:MapPin},{id:"users",label:"Akun & pengguna",icon:Users},{id:"reset-data",label:"Reset semua data",icon:Trash2}
  ];
  const visibleNav=user.is_owner?nav:nav.filter(item=>item.id==="overview"||item.id==="pos");

  return <main className={`app-shell${sidebarCollapsed?" sidebar-collapsed":""}`}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-copy"><b>Bangun Jaya Abadi</b><small> COMAPANY MANAGEMENT</small></div><button type="button" className="sidebar-toggle" onClick={toggleSidebar} title={sidebarCollapsed?"Buka menu":"Tutup menu"} aria-label={sidebarCollapsed?"Buka menu":"Tutup menu"}>{sidebarCollapsed?<ChevronRight size={17}/>:<ChevronLeft size={17}/>}</button></div>
      <div className="side-label">MENU UTAMA</div>
      <nav>{visibleNav.map(item=>{const Icon=item.icon;return <button key={item.id} className={tab===item.id?"nav-item active":"nav-item"} onClick={()=>setTab(item.id)}><Icon size={18}/><span>{item.label}</span>{tab===item.id&&<ChevronRight size={15}/>}</button>;})}</nav>
      <div className="sidebar-bottom"><div className="online-dot"/> Sistem lokal aktif <small>Versi operasional 1.0</small></div>
    </aside>
    <section className="main-area">
      <header className="topbar"><div><div className="eyebrow">BANGUN JAYA ABADI </div><h1>{nav.find(x=>x.id===tab)?.label}</h1></div><div className="top-actions"><span className="date-chip">{new Date().toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</span><button className="icon-btn" onClick={()=>void load()} title="Muat ulang"><RefreshCw size={17}/></button></div></header>
      {error&&<div className="alert error"><AlertTriangle size={17}/>{error}<button onClick={()=>void load()}>Coba lagi</button></div>}
      {notice&&!error&&<div className="toast"><Check size={17}/>{notice}</div>}

      {tab==="customer-debt"&&<div className="page-content"><div className="page-intro"><div><h2>Piutang pelanggan</h2><p>Transaksi hutang yang belum lunas. Catat pembayaran sebagian atau pelunasan.</p></div><span className="count-badge">Sisa piutang {money(customerDebt.total)}</span></div><section className="surface"><div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Pelanggan</th><th>Barang</th><th>Tanggal</th><th>Total</th><th>Dibayar</th><th>Sisa piutang</th><th>Aksi</th></tr></thead><tbody>{customerDebt.items.map(s=><tr key={s.id}><td><b>{s.invoice}</b><small className="cell-sub">{s.paid>0?"Sebagian":"Belum dibayar"}</small></td><td>{s.customer_name}</td><td>{s.items.map(item=>`${item.product_name} ×${item.quantity}`).join(", ")}</td><td>{dateTime(s.created_at)}</td><td>{money(s.total)}</td><td>{money(s.paid)}</td><td><b>{money(s.balance)}</b></td><td><button className="button button-outline" onClick={()=>void payCustomerDebt(s)}>Catat pembayaran</button></td></tr>)}</tbody></table>{!customerDebt.items.length&&<Empty text="Tidak ada piutang pelanggan yang belum lunas."/>}</div></section></div>}

      {tab==="overview"&&<div className="page-content">
        <section className="welcome"><div><span className="welcome-kicker">PUSAT KENDALI TOKO</span><h2>Semua operasional,<br/>dalam satu kendali.</h2><p>Pantau penjualan, persediaan, dan pergerakan barang toko Anda.</p><button className="button button-light" onClick={()=>setTab("pos")}><ShoppingCart size={16}/> Buka kasir <ArrowUpRight size={15}/></button></div><div className="welcome-art"><div className="art-circle"/><Boxes size={112} strokeWidth={1.15}/><span>INVENTORY<br/>CONTROL</span></div></section>
        <div className="metric-grid">
          <Metric icon={<Package/>} label="Jenis barang aktif" value={stats.products.toLocaleString("id-ID")} hint="Total katalog" tone="green"/>
          <Metric icon={<WalletIcon/>} label="Penjualan hari ini" value={money(stats.revenue_today)} hint={stats.transactions_today+" transaksi hari ini"} tone="blue"/>
          <Metric icon={<Boxes/>} label="Barang terlaris minggu ini" value={stats.weekly_best_seller?.name||"Belum ada"} hint={stats.weekly_best_seller?`${stats.weekly_best_seller.quantity.toLocaleString("id-ID")} unit terjual`:"Belum ada penjualan minggu ini"} tone="violet" title={stats.weekly_best_seller?.name}/>
          <Metric icon={<AlertTriangle/>} label="Stok perlu perhatian" value={stats.low_stock.toLocaleString("id-ID")} hint="Stok ≤ batas minimum per barang" tone="orange"/>
        </div>
        <div className="dashboard-grid">
          <section className="surface"><div className="section-heading"><div><h3>Transaksi terbaru</h3><p>Aktivitas penjualan terakhir</p></div>{user.is_owner&&<button className="text-button" onClick={()=>setTab("reports")}>Lihat semua <ChevronRight size={15}/></button>}</div>
            {stats.recent_sales.length?<div className="activity-list">{stats.recent_sales.map(s=><div className="activity-row" key={s.id}><div className="activity-icon"><ShoppingCart size={17}/></div><div className="activity-main"><b>{s.items.map(item=>`${item.product_name} ×${item.quantity}`).join(", ")||"Barang tidak tersedia"}</b><small>{s.invoice} · {s.customer_name} · Kasir: {s.cashier_name||"Belum tercatat"} · {dateTime(s.created_at)}</small></div><strong>{money(s.total)}</strong><span className={salePaymentTone(s)}>{salePaymentStatus(s)}</span></div>)}</div>:<Empty text="Belum ada transaksi penjualan."/>}
          </section>
          <section className="surface"><div className="section-heading"><div><h3>Perlu restok</h3><p>Barang pada batas minimum</p></div><span className="count-badge">{lowStock.length} barang</span></div>
            {lowStock.slice(0,6).map(p=><div className="stock-alert-row" key={p.id}><div><b>{p.name}</b><small>{p.sku}</small></div><span className="stock-number">{p.stock} / {p.min_stock} {p.unit}</span></div>)}
            {!lowStock.length&&<Empty text="Stok semua barang dalam kondisi aman."/>}
            {user.is_owner&&<button className="wide-link" onClick={()=>setTab("products")}>Kelola persediaan <ChevronRight size={15}/></button>}
          </section>
        </div>
        {user.is_owner&&<><section className="surface calendar-surface">
          <div className="calendar-heading">
            <div className="section-heading"><div><h3><CalendarDays size={17}/> Riwayat transaksi per tanggal</h3><p>Pilih tanggal untuk melihat transaksi, omzet, dan laba harian.</p></div></div>
            <div className="calendar-navigation">
              <button className="icon-btn" onClick={()=>moveCalendarMonth(-1)} aria-label="Bulan sebelumnya"><ChevronLeft size={17}/></button>
              <strong>{calendarMonth.toLocaleDateString("id-ID",{month:"long",year:"numeric"})}</strong>
              <button className="icon-btn" onClick={()=>moveCalendarMonth(1)} aria-label="Bulan berikutnya"><ChevronRight size={17}/></button>
            </div>
          </div>
          {calendarError&&<div className="calendar-error">{calendarError}</div>}
          <div className="calendar-grid" role="grid" aria-label="Kalender transaksi">
            {["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map(day=><div className="calendar-weekday" role="columnheader" key={day}>{day}</div>)}
            {calendarCells.map((day,index)=>{
              if(day===null)return <div className="calendar-empty" role="gridcell" key={"empty-"+index}/>;
              const key=dateKey(new Date(calendarMonth.getFullYear(),calendarMonth.getMonth(),day));
              const summary=calendarDays[key];
              const level=summary&&summary.revenue>0&&maxDailyRevenue>0?Math.max(1,Math.ceil(summary.revenue/maxDailyRevenue*4)):0;
              return <button type="button" role="gridcell" aria-pressed={selectedDate===key} title={`${weekdayDate(key)} · ${money(summary?.revenue||0)} omzet · ${summary?.transaction_count||0} transaksi`} className={`calendar-day heat-${level}${selectedDate===key?" selected":""}`} key={key} onClick={()=>selectCalendarDay(day)}>
                <span>{day}</span>{summary?.transaction_count>0&&<small>{summary.transaction_count} trx</small>}
              </button>;
            })}
          </div>
          <div className="calendar-legend"><span>Omzet rendah</span><i className="heat-0"/><i className="heat-1"/><i className="heat-2"/><i className="heat-3"/><i className="heat-4"/><span>Omzet tinggi</span></div>
        </section>
        <section className="surface">
          <div className="section-heading"><div><h3>{new Date(selectedDate+"T00:00:00").toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</h3><p>{dayDetails?dayDetails.transaction_count+" transaksi selesai":"Memuat ringkasan tanggal..."}</p></div></div>
          {dayDetails&&<div className="metric-grid daily-metrics">
            <Metric icon={<WalletIcon/>} label="Omzet hari itu" value={money(dayDetails.revenue)} hint="Transaksi selesai" tone="blue"/>
            <Metric icon={<ArrowUpRight/>} label="Laba kotor" value={money(dayDetails.gross_profit)} hint="Omzet dikurangi modal barang terjual" tone="green"/>
            <Metric icon={<ArrowDownToLine/>} label="Beban operasional" value={money(dayDetails.expenses)} hint="Pengeluaran pada tanggal ini" tone="orange"/>
            <Metric icon={<WalletIcon/>} label="Total piutang pelanggan" value={money(customerDebt.total)} hint="Sisa piutang yang belum lunas" tone="orange"/>
            <Metric icon={<Building2/>} label="Total utang supplier" value={money(supplierDebt.total)} hint="Sisa pembayaran pembelian" tone="orange"/>
          </div>}
          {dayDetails?.sales.length?<div className="table-wrap"><table><thead><tr><th>Barang dibeli</th><th>Pelanggan</th><th>Kasir</th><th>Status</th><th>Omzet</th></tr></thead><tbody>{dayDetails.sales.map(s=><tr key={s.id}><td><b>{s.items.map(item=>`${item.product_name} ×${item.quantity}`).join(", ")||"Barang tidak tersedia"}</b><small className="cell-sub">{s.invoice}</small></td><td>{s.customer_name}</td><td>{s.cashier_name||"Belum tercatat"}</td><td><span className={salePaymentTone(s)}>{salePaymentStatus(s)}</span></td><td><b>{money(s.total)}</b></td></tr>)}</tbody></table></div>:dayDetails&&<Empty text="Tidak ada transaksi pada tanggal ini."/>}
        </section></>}
      </div>}

      {tab==="products"&&<div className="page-content">
        <div className="page-intro"><div><h2>Persediaan barang</h2><p>Kelola katalog, barcode, harga jual, dan jumlah stok.</p></div><span className="count-badge">{products.length} item</span></div>
        <div className="surface">
          <div className="toolbar"><div className="searchbox"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama barang, SKU, atau barcode..."/></div><div className="bulk-print-actions"><button className="button button-outline" onClick={()=>void printAllCodes("barcode")}><Barcode size={16}/> Cetak semua barcode</button><button className="button button-outline" onClick={()=>void printAllCodes("qr")}><QrCode size={16}/> Cetak semua QR</button></div><button className="button button-primary" onClick={()=>document.getElementById("product-form")?.scrollIntoView({behavior:"smooth"})}><Plus size={16}/> Tambah barang</button></div>
          <ProductTable products={products} locations={locations} onDelete={deleteProduct} onEdit={editProduct} onLocationChange={updateProductLocation} onPrintLabel={printLabel}/>
        </div>
        <section className="surface form-surface" id="product-form"><div className="section-heading"><div><h3>Tambah barang baru</h3><p>Jika kode dikosongkan, barcode dibuat otomatis. Barcode dan QR dicetak pada label terpisah.</p></div><span className="form-step">FORM BARANG</span></div>
          <form onSubmit={addProduct} className="form-grid">
            <Field label="Nama barang"><input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Contoh: Pipa PVC AW 1/2 inch"/></Field>
            <Field label="SKU / kode internal"><input required value={form.sku} onChange={e=>setForm({...form,sku:e.target.value})} placeholder="PIPA-PVC-001"/></Field>
            <Field label="Kategori"><input value={form.category} onChange={e=>setForm({...form,category:e.target.value})} placeholder="Pipa, semen, cat..."/></Field>
            <Field label="Satuan"><select value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}>{["pcs","batang","sak","dus","lembar","meter","kg","liter","roll","set"].map(x=><option key={x}>{x}</option>)}</select></Field>
            <Field label="Stok awal"><input type="number" min="0" required value={form.stock} onChange={e=>setForm({...form,stock:e.target.value})}/></Field>
            <Field label="Batas minimum stok barang ini"><input type="number" min="0" value={form.min_stock} onChange={e=>setForm({...form,min_stock:e.target.value})}/></Field>
            <Field label="Harga jual (Rp)"><input type="number" min="0" required value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></Field>
            <Field label="Harga modal / beli (Rp)"><input type="number" min="0" required value={form.cost} onChange={e=>setForm({...form,cost:e.target.value})}/></Field>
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
          <div className="scan-row"><div className="searchbox"><Barcode size={18}/><input value={scanCode} onChange={e=>setScanCode(e.target.value)} onKeyDown={e=>e.key==="Enter"&&void lookup(scanCode)} placeholder="Scan barcode / ketik kode lalu Enter"/></div><button className="button button-outline" onClick={()=>void startCamera()} disabled={camera}><Barcode size={16}/> Kamera</button></div>
          {camera&&<div className="camera-box"><video ref={videoRef} autoPlay muted playsInline/><button className="icon-btn" onClick={stopCamera} aria-label="Tutup kamera"><X size={16}/></button><small className="camera-hint">Arahkan barcode agar terlihat jelas dan fokus di kamera.</small></div>}
          <div className="product-grid">{products.map(p=><button key={p.id} className="product-tile" onClick={()=>addToCart(p)} disabled={p.stock<=0}><span className="tile-icon"><Package size={21}/></span><b>{p.name}</b><small>{p.sku} · Stok {p.stock}</small><small className="tile-location"><MapPin size={12}/>{p.locations.length?p.locations.map(location=>location.replace(/ \(\d+\)$/,"")).join(", "):"Lokasi belum ditentukan"}</small><strong>{money(p.price)}</strong><span className="tile-add"><Plus size={14}/> Tambah</span></button>)}</div>
        </section>
        <section className="surface cart-panel"><div className="section-heading"><div><h3><ShoppingCart size={18}/> Keranjang</h3><p>{cart.reduce((n,x)=>n+x.quantity,0)} item dipilih</p></div><button className="text-button" onClick={()=>setCart([])}>Kosongkan</button></div>
          <Field label="Jenis transaksi"><select value={checkoutMode} onChange={e=>setCheckoutMode(e.target.value as "sale"|"debt"|"request"|"nempil")}><option value="sale">Penjualan</option><option value="debt">Hutang pelanggan</option><option value="request">Barang diminta (gratis)</option><option value="nempil">Nempil</option></select></Field>
          <Field label="Nama pelanggan"><input required={checkoutMode==="debt"} value={customer} onChange={e=>setCustomer(e.target.value)} placeholder={checkoutMode==="debt"?"Wajib diisi untuk piutang":"Pelanggan umum"}/></Field>
          <div className="cart-lines">{cart.map(x=><div className="cart-line" key={x.product.id}><div className="cart-product"><b>{x.product.name}</b>{checkoutMode==="nempil"?<label className="nempil-price"><span>Harga satuan (Rp)</span><input aria-label={`Harga nempil ${x.product.name}`} type="number" min="0" step="1" value={x.unit_price??x.product.price} onChange={e=>changeCartUnitPrice(x.product.id,Number(e.target.value))}/></label>:<small>{checkoutMode==="request"?"Barang diberikan gratis":`${money(x.product.price)} / ${x.product.unit}`}</small>}</div><div className="qty-control"><button onClick={()=>changeCart(x.product.id,x.quantity-1)}>−</button><span>{x.quantity}</span><button onClick={()=>changeCart(x.product.id,x.quantity+1)}>+</button></div><strong>{checkoutMode==="request"?"Gratis":money((checkoutMode==="nempil"?(x.unit_price??x.product.price):x.product.price)*x.quantity)}</strong><button className="remove-btn" onClick={()=>removeCart(x.product.id)}><X size={15}/></button></div>)}
            {!cart.length&&<Empty text="Keranjang masih kosong. Pilih barang di sebelah kiri."/>}
          </div>
          <div className="bill">
            {checkoutMode==="request"?<><div className="bill-total"><span>Tagihan pelanggan</span><strong>Gratis</strong></div><small className="field-help">Stok akan berkurang dan biaya harga modal dicatat sebagai pengeluaran.</small></>:<>
              <div><span>Subtotal</span><b>{money(subtotal)}</b></div><div className="discount-field"><label>Diskon (Rp)</label><input type="number" min="0" max={subtotal} value={discount} onChange={e=>setDiscount(e.target.value)}/></div><div className="bill-total"><span>Total tagihan</span><strong>{money(total)}</strong></div>
              {(checkoutMode==="sale"||checkoutMode==="nempil")&&<Field label="Metode pembayaran"><select value={payment} onChange={e=>setPayment(e.target.value)}><option>Tunai</option><option>Transfer</option><option>QRIS</option><option>Debit</option></select></Field>}
              <Field label={checkoutMode==="debt"?"Pembayaran awal (Rp)":"Uang diterima (Rp)"}><input type="number" min="0" max={checkoutMode==="debt"?total:undefined} value={paid} onChange={e=>setPaid(e.target.value)} placeholder={checkoutMode==="debt"?"0 bila belum membayar":"Masukkan nominal pembayaran"}/></Field>
              {checkoutMode==="debt"?<div className="change-row"><span>Sisa piutang</span><b>{money(Math.max(0,total-paidValue))}</b></div>:<div className="change-row"><span>Kembalian</span><b>{money(change)}</b></div>}
            </>}
            <button className="button button-primary checkout" onClick={()=>void checkout()} disabled={busy||!cart.length||((checkoutMode==="sale"||checkoutMode==="nempil")&&paidValue<total)||(checkoutMode==="debt"&&paidValue>total)}><Check size={17}/>{checkoutMode==="request"?"Catat barang diminta":checkoutMode==="debt"?"Simpan sebagai hutang":"Proses pembayaran"}</button>
          </div>
        </section></div>
        {lastSale&&<section className="surface receipt"><div><Check size={19}/><b>Transaksi terakhir: {lastSale.invoice}</b><span>{money(lastSale.total)}</span></div><button className="button button-outline" onClick={()=>printReceipt(lastSale)}><Printer size={16}/> Cetak struk</button></section>}
      </div>}

      {tab==="purchases"&&<div className="page-content"><div className="page-intro"><div><h2>Penerimaan barang</h2><p>Catat pembelian dari supplier dan tambahkan stok secara otomatis.</p></div></div>
        <section className="surface"><div className="section-heading"><div><h3>Input barang masuk</h3><p>Setiap transaksi akan tercatat dalam riwayat pembelian dan mutasi stok.</p></div></div>
          <div className="supplier-fields"><Field label="Nama supplier"><input required value={supplier} onChange={e=>setSupplier(e.target.value)} placeholder="Nama pemasok / distributor"/></Field><Field label="Sudah dibayar sekarang (Rp)"><input type="number" min="0" max={purchaseTotal||undefined} value={purchasePaid} onChange={e=>setPurchasePaid(e.target.value)} placeholder="0 = belum ada pembayaran"/><small className="field-help">Isi angka yang sudah dibayar supplier saat barang diterima.</small></Field></div>
          <div className="purchase-add"><Field label="Pilih barang"><select value={purchaseProduct} onChange={e=>setPurchaseProduct(e.target.value)}><option value="">Pilih barang...</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · stok {p.stock}</option>)}</select></Field><Field label="Jumlah masuk"><input type="number" min="1" value={purchaseQty} onChange={e=>setPurchaseQty(e.target.value)}/></Field><Field label="Harga beli per unit (Rp)"><input type="number" min="0" value={purchaseCost} onChange={e=>setPurchaseCost(e.target.value)}/></Field><button className="button button-primary" onClick={addPurchaseItem}><Plus size={16}/> Tambahkan</button></div>
          {purchaseCart.length>0&&<div className="table-wrap"><table><thead><tr><th>Barang</th><th>Qty</th><th>Harga beli</th><th>Total</th><th/></tr></thead><tbody>{purchaseCart.map(x=><tr key={x.product.id}><td>{x.product.name}</td><td>{x.quantity} {x.product.unit}</td><td>{money(x.cost||0)}</td><td>{money((x.cost||0)*x.quantity)}</td><td><button className="remove-btn" onClick={()=>setPurchaseCart(old=>old.filter(y=>y.product.id!==x.product.id))}><X size={15}/></button></td></tr>)}</tbody></table></div>}
          <div className="purchase-footer"><div className="purchase-summary"><div><span>Total pembelian</span><b>{money(purchaseTotal)}</b></div><div><span>Sudah dibayar</span><b>{money(purchasePaidNumber)}</b></div><div><span>Sisa menjadi utang</span><b className={purchaseDebt>0?"debt-value":""}>{money(purchaseDebt)}</b></div></div><button className="button button-primary" disabled={busy||!purchaseCart.length} onClick={()=>void savePurchase()}><ArrowDownToLine size={16}/> Simpan & tambah stok</button></div>
        </section>
        <section className="surface"><div className="section-heading"><div><h3>Riwayat pembelian</h3><p>100 transaksi terakhir</p></div></div><div className="table-wrap"><table><thead><tr><th>Barang dibeli</th><th>Supplier</th><th>Tanggal</th><th>Total</th><th>Aksi</th></tr></thead><tbody>{purchases.map(p=><tr key={p.id}><td><b>{p.items.map(item=>`${item.product_name} ×${item.quantity}`).join(", ")||"Barang tidak tersedia"}</b><small className="cell-sub">{p.invoice}</small></td><td>{p.supplier_name||"-"}</td><td>{dateTime(p.created_at)}</td><td><b>{money(p.total)}</b></td><td><button className="remove-btn" title="Hapus riwayat saja; stok dan utang tidak berubah" onClick={()=>void deletePurchaseHistory(p)}><Trash2 size={16}/></button></td></tr>)}</tbody></table>{!purchases.length&&<Empty text="Belum ada pembelian yang dicatat."/>}</div></section>
      </div>}

      {tab==="movements"&&<div className="page-content"><div className="page-intro"><div><h2>Mutasi persediaan</h2><p>Jejak barang masuk, penjualan, dan penyesuaian stok.</p></div></div><section className="surface"><div className="table-wrap"><table><thead><tr><th>Waktu</th><th>Nama barang</th><th>Perubahan</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody>{movements.map(m=><tr key={m.id}><td>{dateTime(m.created_at)}</td><td><b>{m.product_name}</b></td><td><span className={m.change>0?"movement-in":"movement-out"}>{m.change>0?"+":""}{m.change}</span></td><td>{m.note}</td><td><button className="remove-btn" title="Hapus catatan saja; stok tidak berubah" onClick={()=>void deleteMovement(m)}><Trash2 size={16}/></button></td></tr>)}</tbody></table>{!movements.length&&<Empty text="Belum ada aktivitas mutasi stok."/>}</div></section></div>}

      {tab==="reports"&&<div className="page-content"><div className="page-intro"><div><h2>Laporan penjualan</h2><p>Riwayat transaksi, barang laris, dan pembatalan transaksi.</p></div><div className="row-actions"><button className="button button-outline" onClick={()=>void downloadSalesReport()}><ArrowDownToLine size={16}/>Excel</button><button className="button button-primary" onClick={()=>void printReport()}><Printer size={16}/>PDF</button></div></div><div className="metric-grid report-metrics"><Metric icon={<ShoppingCart/>} label="Total transaksi" value={String(sales.length)} hint="Jumlah transaksi yang tampil di bawah" tone="green"/><Metric icon={<WalletIcon/>} label="Omzet hari ini" value={money(stats.revenue_today)} hint="Berdasarkan transaksi hari ini" tone="blue"/></div><section className="surface"><div className="section-heading"><div><h3>Riwayat transaksi</h3><p>100 transaksi penjualan terakhir</p></div></div><div className="table-wrap"><table><thead><tr><th>Barang dibeli</th><th>Pelanggan</th><th>Kasir</th><th>Tanggal</th><th>Metode</th><th>Status</th><th>Total</th><th>Dibayar</th><th>Sisa hutang</th><th>Kembalian</th><th>Aksi</th></tr></thead><tbody>{sales.map(s=><tr key={s.id}><td><b>{s.items.map(item=>`${item.product_name} ×${item.quantity}`).join(", ")||"Barang tidak tersedia"}</b><small className="cell-sub">{s.invoice}</small></td><td>{s.customer_name}</td><td>{s.cashier_name||"Belum tercatat"}</td><td>{dateTime(s.created_at)}</td><td><span className="soft-tag">{s.payment_method}</span></td><td><span className={salePaymentTone(s)}>{salePaymentStatus(s)}</span></td><td><b>{money(s.total)}</b></td><td>{money(s.paid)}</td><td>{money(s.balance)}</td><td>{money(s.change)}</td><td><div className="row-actions"><button title="Cetak struk" onClick={()=>printReceipt(s)} disabled={s.status==="cancelled"}><Printer size={15}/></button><button title="Batalkan transaksi" onClick={()=>void cancelSale(s)} disabled={s.status==="cancelled"}>×</button><button title="Sembunyikan dari riwayat; laporan tetap menghitung" onClick={()=>void deleteSaleHistory(s)}><Trash2 size={15}/></button></div></td></tr>)}</tbody></table>{!sales.length&&<Empty text="Belum ada transaksi penjualan."/>}</div></section></div>}

      {tab==="debt"&&<div className="page-content"><div className="page-intro"><div><h2>Utang kepada supplier</h2><p>Cara mengisi: buka Barang masuk, tambah barang, lalu isi nominal yang sudah dibayar sekarang. Bagian sisanya akan otomatis masuk ke halaman ini.</p></div><span className="count-badge">Total utang {money(supplierDebt.total)}</span></div><section className="surface"><div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Supplier</th><th>Tanggal</th><th>Total</th><th>Sudah dibayar</th><th>Sisa utang</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{supplierDebt.items.map(p=><tr key={p.id}><td><b>{p.invoice}</b></td><td>{p.supplier_name||"-"}</td><td>{dateTime(p.created_at)}</td><td>{money(p.total)}</td><td>{money(p.paid_amount)}</td><td><b>{money(p.debt)}</b></td><td><span className={p.payment_status==="paid"?"stock-ok":"stock-low"}>{p.payment_status==="paid"?"Lunas":p.payment_status==="partial"?"Sebagian":"Belum bayar"}</span></td><td><button className="button button-outline" onClick={()=>void paySupplier(p)}>Catat pembayaran</button></td></tr>)}</tbody></table>{!supplierDebt.items.length&&<Empty text="Tidak ada utang supplier."/>}</div></section></div>}

      {tab==="finance"&&<div className="page-content"><div className="page-intro"><div><h2>Keuangan & laba</h2><p>Laba dihitung dari omzet dikurangi modal barang terjual. Utang, piutang, dan pengeluaran hanya ditampilkan terpisah.</p></div><button className="button button-outline" onClick={()=>void printReport()}><Printer size={16}/> Cetak/PDF</button></div>
        {report&&<><div className="metric-grid">{Object.entries(report.periods||{}).map(([name,v]:[string,any])=><Metric key={name} icon={<WalletIcon/>} label={"Laba (pengeluaran terpisah) "+name} value={money(v.gross_profit)} hint={"Omzet dikurangi modal: "+money(v.gross_profit)+" · Pengeluaran tercatat: "+money(v.expenses)} tone={v.gross_profit>=0?"green":"orange"}/>)}</div><div className="metric-grid finance-summary-grid"><Metric icon={<Boxes/>} label="Total modal barang" value={money(report.inventory_modal)} hint="Stok saat ini × harga modal" tone="violet"/><Metric icon={<Building2/>} label="Utang supplier" value={money(report.supplier_debt)} hint="Sisa pembayaran pembelian" tone="orange"/><Metric icon={<WalletIcon/>} label="Total piutang pelanggan" value={money(customerDebt.total)} hint="Saldo seluruh transaksi hutang yang belum lunas" tone="orange"/><Metric icon={<ArrowDownToLine/>} label="Total seluruh pengeluaran" value={money(totalExpenses)} hint="Akumulasi semua catatan pengeluaran" tone="orange"/></div></>}
        <div className="dashboard-grid"><section className="surface"><div className="section-heading"><div><h3>Tambah pengeluaran operasional</h3><p>Contoh: bensin, piket, listrik, atau ongkos.</p></div></div><form onSubmit={saveExpense}><Field label="Kategori"><select value={expenseCategory} onChange={e=>setExpenseCategory(e.target.value)}>{["Operasional","Bensin","Piket","Listrik","Air","Transport","Perawatan","Lainnya"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Keterangan"><input value={expenseDescription} onChange={e=>setExpenseDescription(e.target.value)} placeholder="Contoh: beli bensin delivery"/></Field><Field label="Nominal (Rp)"><input type="number" min="1" value={expenseAmount} onChange={e=>setExpenseAmount(e.target.value)} /></Field><button className="button button-primary">Simpan pengeluaran</button></form></section><section className="surface"><div className="section-heading"><div><h3>Pengeluaran terbaru</h3><p>Catatan biaya operasional · Total seluruhnya {money(totalExpenses)}</p></div></div><div className="table-wrap"><table><thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th>Jumlah</th></tr></thead><tbody>{expenses.map(x=><tr key={x.id}><td>{dateTime(x.expense_date)}</td><td>{x.category}</td><td>{x.description||"-"}</td><td><b>{money(x.amount)}</b></td></tr>)}</tbody></table>{!expenses.length&&<Empty text="Belum ada pengeluaran."/>}</div></section></div>
        {report&&<section className="surface"><div className="section-heading"><div><h3>Keuntungan & penjualan per barang</h3><p>Diurutkan berdasarkan jumlah barang paling laris.</p></div></div><div className="table-wrap"><table><thead><tr><th>Barang</th><th>Terjual</th><th>Omzet</th><th>Laba kotor</th></tr></thead><tbody>{report.per_product.map((p:any)=><tr key={p.product_id}><td><b>{p.name}</b></td><td>{p.quantity}</td><td>{money(p.revenue)}</td><td>{money(p.gross_profit)}</td></tr>)}</tbody></table>{!report.per_product?.length&&<Empty text="Belum ada penjualan yang dapat dilaporkan."/>}</div></section>}
      </div>}

      {tab==="users"&&<UserManagement/>}

      {tab==="reset-data"&&<div className="page-content"><div className="page-intro"><div><h2>Reset semua data</h2><p>Hapus seluruh data operasional dan mulai kembali dari awal.</p></div></div><section className="surface reset-warning"><div className="section-heading"><div><h3>Perhatian: tindakan ini tidak dapat dibatalkan</h3><p>Data berikut akan dihapus permanen dari database.</p></div></div><ul><li>Barang, stok, lokasi, dan mutasi persediaan</li><li>Transaksi penjualan dan pembelian, termasuk utang dan piutang</li><li>Catatan pengeluaran dan langganan notifikasi perangkat</li></ul><p>Akun pemilik dan akun anggota, termasuk password dan profilnya, tetap dipertahankan.</p><button className="button button-danger" disabled={busy} onClick={()=>void resetAllData()}><Trash2 size={16}/> Reset semua data</button></section></div>}

      {tab==="locations"&&<div className="page-content"><div className="page-intro"><div><h2>Lokasi penyimpanan</h2><p>Atur gudang, rak, lorong, dan area penyimpanan barang.</p></div></div><section className="surface"><div className="section-heading"><div><h3>Tambah lokasi baru</h3><p>Gunakan kode lokasi yang mudah ditemukan oleh staf.</p></div></div><form className="inline-form" onSubmit={createLocation}><input required value={locationName} onChange={e=>setLocationName(e.target.value)} placeholder="Contoh: Gudang B2 / Rak Pipa A"/><button className="button button-primary"><Plus size={16}/> Tambah lokasi</button></form></section><div className="location-grid">{locations.map(l=><div className="surface location-card" key={l.id}><div className="location-icon"><Building2 size={22}/></div><div><b>{l.name}</b><small>{l.description||"Area penyimpanan toko"}</small></div><span className="location-id">#{String(l.id).padStart(3,"0")}</span><button className="location-delete" title="Hapus lokasi" aria-label={`Hapus lokasi ${l.name}`} onClick={()=>void deleteLocation(l)}><Trash2 size={16}/></button></div>)}{!locations.length&&<Empty text="Belum ada lokasi penyimpanan."/>}</div></div>}
      <footer className="footer">© powered by bangun jaya company.</footer>
    </section>
  </main>;
}

function Metric({icon,label,value,hint,tone,title}:{icon:React.ReactNode;label:string;value:string;hint:string;tone:string;title?:string}){
  return <div className="metric-card"><div className={"metric-icon "+tone}>{icon}</div><div className="metric-label">{label}</div><strong title={title}>{value}</strong><small>{hint}</small></div>;
}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
function Empty({text}:{text:string}){return <div className="empty-state"><Package size={24}/><span>{text}</span></div>;}
function WalletIcon(){return <ArrowUpRight/>;}
function ProductTable({products,locations,onDelete,onEdit,onLocationChange,onPrintLabel}:{products:Product[];locations:Location[];onDelete:(p:Product)=>void;onEdit:(p:Product)=>void;onLocationChange:(p:Product,locationId:number|null)=>void;onPrintLabel:(p:Product)=>void}){
  return <div className="table-wrap"><table><thead><tr><th>Nama barang</th><th>SKU / Barcode</th><th>Lokasi</th><th>Stok / batas minimum</th><th>Modal</th><th>Harga jual</th><th>Ditambahkan</th><th>Aksi</th></tr></thead><tbody>{products.map(p=>{const currentLocationId=locations.find(location=>p.locations.some(value=>value.startsWith(location.name+" (")))?.id??"";return <tr key={p.id}><td><b>{p.name}</b><small className="cell-sub">{p.category||"Umum"} · {p.unit}</small></td><td>{p.sku}<small className="cell-sub mono">{p.barcode}</small></td><td><select className="location-select" aria-label={`Lokasi ${p.name}`} value={currentLocationId} onChange={e=>void onLocationChange(p,e.target.value?Number(e.target.value):null)}><option value="">Belum diatur</option>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select>{p.locations.length>0&&<small className="cell-sub">{p.locations.join(", ")}</small>}</td><td><span className={p.stock<=p.min_stock?"stock-low":"stock-ok"}>{p.stock} {p.unit}</span><small className="cell-sub">Minimum {p.min_stock} {p.unit}</small></td><td>{money(p.cost||0)}</td><td>{money(p.price)}</td><td>{weekdayDate(p.created_at)}</td><td><div className="row-actions"><button title="Edit informasi barang" onClick={()=>onEdit(p)}>✎</button><button title="Hapus barang dari katalog" onClick={()=>onDelete(p)}><Trash2 size={15}/></button><button title="Cetak label nama & harga" onClick={()=>onPrintLabel(p)}><Barcode size={15}/></button></div></td></tr>;})}</tbody></table>{!products.length&&<Empty text="Barang belum tersedia. Tambahkan barang pertama."/>}</div>;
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
      {loading?<p className="user-muted">Memuat daftar akun...</p>:users.length?<div className="table-wrap"><table><thead><tr><th>Nama</th><th>Username</th><th>Status</th><th>Jenis akun</th><th>Aksi</th></tr></thead><tbody>{users.map(u=><tr key={u.id}><td><b>{u.full_name}</b></td><td>{u.username}</td><td><span className={u.is_active?"stock-ok":"stock-low"}>{u.is_active?"Aktif":"Nonaktif"}</span></td><td>{u.is_owner?"Pemilik":"Anggota — Dashboard & Kasir"}</td><td>{u.is_owner?<span className="user-muted">Akun utama</span>:<div className="row-actions"><button onClick={()=>void toggleUser(u)} title={u.is_active?"Nonaktifkan":"Aktifkan"}>{u.is_active?"⏸":"▶"}</button><button onClick={()=>void removeUser(u)} title="Hapus akun">×</button></div>}</td></tr>)}</tbody></table></div>:<p className="user-muted">Belum ada data pengguna atau akun Anda bukan pemilik.</p>}
    </section>
    <div className="user-form-grid">
      <section className="surface"><div className="section-heading"><div><h3>Tambah akun anggota</h3><p>Akun anggota hanya dapat membuka Dashboard dan Kasir.</p></div></div><form onSubmit={addUser}><Field label="Nama lengkap"><input required value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Nama anggota"/></Field><Field label="Username"><input required minLength={3} value={username} onChange={e=>setUsername(e.target.value)} placeholder="contoh: kasir01"/></Field><Field label="Password awal (min. 8 karakter)"><input required minLength={8} type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Buat password"/></Field><button className="button button-primary" disabled={busy}>Buat akun anggota</button></form></section>
      <section className="surface"><div className="section-heading"><div><h3>Ganti password saya</h3><p>Gunakan password baru minimal 8 karakter.</p></div></div><form onSubmit={changePassword}><Field label="Password saat ini"><input required type="password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)}/></Field><Field label="Password baru"><input required minLength={8} type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></Field><button className="button button-primary" disabled={busy}>Simpan password baru</button></form></section>
    </div>
  </div>;
}
