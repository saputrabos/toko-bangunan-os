"use client";
import { FormEvent, useEffect, useState } from "react";
import { Bell, Camera, LogOut, Save, Store, UserRound, X } from "lucide-react";
import { AuthProfileContext } from "./auth-profile-context";
import type { AuthUser } from "./auth-profile-context";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

function base64UrlToUint8Array(value:string){
  const base64=(value+"=".repeat((4-value.length%4)%4)).replace(/-/g,"+").replace(/_/g,"/");
  const binary=window.atob(base64);
  const bytes=new Uint8Array(binary.length);
  for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
  return bytes;
}

async function pushRequest<T>(path:string,options?:RequestInit):Promise<T>{
  const token=localStorage.getItem("toko_access_token");
  const response=await fetch(API+path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...(options?.headers||{})}});
  const data=await response.json().catch(()=>({detail:"Respons server tidak valid"}));
  if(!response.ok)throw new Error(typeof data.detail==="string"?data.detail:"Permintaan notifikasi gagal");
  return data as T;
}

async function compressProfileImage(file:File){
  if(!file.type.startsWith("image/"))throw new Error("Pilih file gambar untuk foto profil");
  if(file.size>10*1024*1024)throw new Error("Ukuran foto maksimal 10 MB");
  const objectUrl=URL.createObjectURL(file);
  try{
    const image=new window.Image();
    image.src=objectUrl;
    await new Promise<void>((resolve,reject)=>{
      image.onload=()=>resolve();
      image.onerror=()=>reject(new Error("Foto tidak dapat dibaca"));
    });
    const scale=Math.min(1,384/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext("2d");
    if(!context)throw new Error("Foto tidak dapat diproses di browser ini");
    context.fillStyle="#fff";
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const result=canvas.toDataURL("image/jpeg",0.78);
    if(result.length>350000)throw new Error("Foto terlalu besar setelah diproses. Pilih foto yang lebih kecil");
    return result;
  }finally{
    URL.revokeObjectURL(objectUrl);
  }
}

export default function AuthGate({children}:{children:React.ReactNode}){
  const [user,setUser]=useState<AuthUser|null>(null);
  const [checking,setChecking]=useState(true);
  const [setup,setSetup]=useState(false);
  const [username,setUsername]=useState("");
  const [fullName,setFullName]=useState("");
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [profileOpen,setProfileOpen]=useState(false);
  const [profileBusy,setProfileBusy]=useState(false);
  const [profileName,setProfileName]=useState("");
  const [profileDescription,setProfileDescription]=useState("");
  const [profileImage,setProfileImage]=useState<string|null>(null);
  const [profileError,setProfileError]=useState("");
  const [profileMessage,setProfileMessage]=useState("");
  const [pushEnabled,setPushEnabled]=useState(false);
  const [pushSupported,setPushSupported]=useState(true);
  const [pushBusy,setPushBusy]=useState(false);
  const [pushMessage,setPushMessage]=useState("");
  const [pushMessageError,setPushMessageError]=useState(false);

  useEffect(()=>{
    let active=true;
    async function check(){
      const token=localStorage.getItem("toko_access_token");
      if(token){
        try{
          const res=await fetch(API+"/auth/me",{headers:{Authorization:"Bearer "+token}});
          if(res.ok){const data=await res.json();if(active)setUser(data);}
          else localStorage.removeItem("toko_access_token");
        }catch{if(active)setError("Backend belum tersambung. Pastikan server FastAPI berjalan.");}
      }
      try{
        const res=await fetch(API+"/auth/status");
        const data=await res.json();
        if(active)setSetup(Boolean(data.setup_required));
      }catch{if(active)setError("Backend belum tersambung. Pastikan server FastAPI berjalan.");}
      if(active)setChecking(false);
    }
    void check();
    return ()=>{active=false;};
  },[]);

  useEffect(()=>{
    if(!user?.is_owner){setPushEnabled(false);return;}
    const supported=window.isSecureContext&&"Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;
    setPushSupported(supported);
    if(!supported)return;
    let active=true;
    navigator.serviceWorker.getRegistration()
      .then(registration=>registration?.pushManager.getSubscription())
      .then(subscription=>{if(active)setPushEnabled(Boolean(subscription)&&Notification.permission==="granted");})
      .catch(error=>{if(active){setPushMessage(error instanceof Error?error.message:"Status notifikasi tidak dapat diperiksa");setPushMessageError(true);}});
    return ()=>{active=false;};
  },[user?.id,user?.is_owner]);

  async function submit(e:FormEvent){
    e.preventDefault();setBusy(true);setError("");
    try{
      const endpoint=setup?"/auth/setup":"/auth/login";
      const body=setup?{username,password,full_name:fullName}:{username,password};
      const res=await fetch(API+endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await res.json().catch(()=>({detail:"Respons server tidak valid"}));
      if(!res.ok)throw new Error(data.detail||"Tidak dapat masuk");
      localStorage.setItem("toko_access_token",data.access_token);
      setUser(data.user);
    }catch(e){setError(e instanceof Error?e.message:"Login gagal");}
    finally{setBusy(false);}
  }
  function logout(){localStorage.removeItem("toko_access_token");setUser(null);setPassword("");setUsername("");}

  function openProfile(){
    if(!user)return;
    setProfileName(user.full_name);
    setProfileDescription(user.profile_description||"");
    setProfileImage(user.profile_image);
    setProfileError("");
    setProfileMessage("");
    setProfileOpen(true);
  }

  async function changeProfileImage(file:File|undefined){
    if(!file)return;
    setProfileError("");
    setProfileMessage("");
    try{setProfileImage(await compressProfileImage(file));}
    catch(e){setProfileError(e instanceof Error?e.message:"Foto profil gagal diproses");}
  }

  async function saveProfile(e:FormEvent){
    e.preventDefault();
    if(!profileName.trim())return setProfileError("Nama lengkap tidak boleh kosong");
    setProfileBusy(true);
    setProfileError("");
    try{
      const token=localStorage.getItem("toko_access_token");
      const res=await fetch(API+"/auth/me",{method:"PUT",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify({full_name:profileName.trim(),profile_description:profileDescription.trim(),profile_image:profileImage})});
      const data=await res.json().catch(()=>({detail:"Respons server tidak valid"}));
      if(!res.ok)throw new Error(data.detail||"Profil tidak dapat disimpan");
      setUser(data);
      setProfileMessage("Profil berhasil diperbarui.");
      setProfileOpen(false);
    }catch(e){setProfileError(e instanceof Error?e.message:"Profil gagal disimpan");}
    finally{setProfileBusy(false);}
  }

  async function togglePushNotifications(){
    if(!user?.is_owner)return;
    setPushBusy(true);
    setPushMessage("");
    try{
      if(pushEnabled){
        const registration=await navigator.serviceWorker.getRegistration();
        const subscription=await registration?.pushManager.getSubscription();
        if(subscription){
          await pushRequest("/notifications/push/subscriptions",{method:"DELETE",body:JSON.stringify({endpoint:subscription.endpoint})});
          if(!await subscription.unsubscribe())throw new Error("Notifikasi tidak berhasil dinonaktifkan di perangkat ini");
        }
        setPushEnabled(false);
        setPushMessage("Notifikasi transaksi dinonaktifkan di perangkat ini.");
        setPushMessageError(false);
        return;
      }
      if(!pushSupported)throw new Error("Push notification memerlukan browser yang mendukung dan koneksi HTTPS");
      if(Notification.permission==="denied")throw new Error("Izin notifikasi diblokir. Ubah izin situs ini di pengaturan browser.");
      if(await Notification.requestPermission()!=="granted")throw new Error("Izin notifikasi belum diberikan");
      const {public_key}=await pushRequest<{public_key:string}>("/notifications/push/vapid-public-key");
      const registration=await navigator.serviceWorker.register("/sw.js");
      const readyRegistration=await navigator.serviceWorker.ready;
      const subscription=await readyRegistration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToUint8Array(public_key)});
      await pushRequest("/notifications/push/subscriptions",{method:"POST",body:JSON.stringify(subscription.toJSON())});
      setPushEnabled(true);
      setPushMessage("Notifikasi transaksi aktif di perangkat ini.");
      setPushMessageError(false);
    }catch(error){
      setPushMessage(error instanceof Error?error.message:"Pengaturan notifikasi gagal");
      setPushMessageError(true);
    }finally{setPushBusy(false);}
  }

  if(checking)return <div className="auth-screen"><div className="auth-card"><div className="auth-brand"><Store/> Bangun Jaya Abadi</div><p>Memeriksa sesi login...</p></div></div>;
  if(!user)return <div className="auth-screen"><form className="auth-card" onSubmit={submit}>
    <div className="auth-logo"><Store size={28}/></div><div className="auth-brand">Bangun Jaya Abadi</div>
    <h1>{setup?"Buat akun pemilik":"Selamat datang kembali"}</h1>
    <p>{setup?"Buat akun pemilik pertama untuk mulai menggunakan sistem toko.":"Login untuk membuka dashboard operasional toko."}</p>
    {setup&&<label className="auth-field"><span>Nama lengkap pemilik</span><input required value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Nama pemilik"/></label>}
    <label className="auth-field"><span>Username</span><input required minLength={3} autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} placeholder="Masukkan username"/></label>
    <label className="auth-field"><span>Password</span><input required minLength={setup?8:1} type="password" autoComplete={setup?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder={setup?"Minimal 8 karakter":"Masukkan password"}/></label>
    {error&&<div className="auth-error">{error}</div>}
    <button className="auth-submit" disabled={busy}>{busy?"Memproses...":setup?"Buat akun pemilik":"Login"}</button>
    <small>{setup?"Akun pemilik hanya dibuat satu kali.":"Akun dibuat oleh pemilik toko."}</small>
  </form></div>;

  return <AuthProfileContext.Provider value={{user,openProfile}}>
    <div className="auth-session">
      <button type="button" className="auth-profile-trigger" onClick={openProfile} title="Edit profil" aria-label="Buka edit profil akun">
        {user.profile_image?<img className="auth-session-avatar" src={user.profile_image} alt=""/>:<span className="auth-session-avatar auth-session-initials">{user.full_name.split(/\s+/).filter(Boolean).slice(0,2).map(name=>name[0]?.toUpperCase()).join("")||<UserRound size={15}/>}</span>}
        <span className="auth-profile-copy"><span className="auth-session-name">{user.full_name}</span><small className="auth-account-type">{user.is_owner?"Akun Pemilik":"Akun Anggota"}</small></span>
      </button>
      {user.is_owner&&<button type="button" className={`auth-push-button${pushEnabled?" active":""}`} onClick={()=>void togglePushNotifications()} disabled={pushBusy||!pushSupported} title={pushSupported?(pushEnabled?"Nonaktifkan notifikasi transaksi":"Aktifkan notifikasi transaksi"):"Push notification tidak didukung browser ini"} aria-label={pushEnabled?"Nonaktifkan notifikasi transaksi":"Aktifkan notifikasi transaksi"}><Bell size={15}/><span>{pushBusy?"Memproses...":pushEnabled?"Notif aktif":"Aktifkan notif"}</span></button>}
      <button type="button" className="auth-logout" onClick={logout}><LogOut size={15}/> Keluar</button>
    </div>
    {profileMessage&&<div className="auth-profile-toast" role="status">{profileMessage}<button type="button" onClick={()=>setProfileMessage("")} aria-label="Tutup pemberitahuan"><X size={14}/></button></div>}
    {pushMessage&&<div className={`auth-profile-toast${pushMessageError?" auth-push-error":""}`} role={pushMessageError?"alert":"status"}>{pushMessage}<button type="button" onClick={()=>setPushMessage("")} aria-label="Tutup pemberitahuan"><X size={14}/></button></div>}
    {children}
    {profileOpen&&<div className="profile-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setProfileOpen(false);}}>
      <form className="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title" onSubmit={saveProfile}>
        <div className="profile-dialog-heading"><div><h2 id="profile-dialog-title">Edit profil akun</h2><p>Ubah foto, nama, dan keterangan profil Anda.</p></div><button type="button" className="profile-close" onClick={()=>setProfileOpen(false)} aria-label="Tutup"><X size={18}/></button></div>
        <div className="profile-photo-row">
          {profileImage?<img className="profile-preview" src={profileImage} alt="Pratinjau foto profil"/>:<div className="profile-preview profile-preview-initials">{profileName.split(/\s+/).filter(Boolean).slice(0,2).map(name=>name[0]?.toUpperCase()).join("")||<UserRound size={24}/>}</div>}
          <div className="profile-photo-actions"><label className="button button-outline profile-upload"><Camera size={16}/> Pilih foto<input type="file" accept="image/*" onChange={event=>void changeProfileImage(event.target.files?.[0])}/></label>{profileImage&&<button type="button" className="text-button profile-remove-photo" onClick={()=>setProfileImage(null)}>Hapus foto</button>}<small>Foto otomatis diperkecil agar penyimpanan tetap ringan.</small></div>
        </div>
        <label className="auth-field"><span>Nama lengkap</span><input required maxLength={120} value={profileName} onChange={event=>setProfileName(event.target.value)} placeholder="Nama Anda"/></label>
        <label className="auth-field"><span>Keterangan / deskripsi</span><textarea maxLength={500} rows={4} value={profileDescription} onChange={event=>setProfileDescription(event.target.value)} placeholder="Tulis keterangan singkat tentang profil Anda"/></label>
        {profileError&&<div className="auth-error">{profileError}</div>}
        <div className="profile-dialog-actions"><button type="button" className="button button-outline" onClick={()=>setProfileOpen(false)}>Batal</button><button type="submit" className="button button-primary" disabled={profileBusy}><Save size={16}/>{profileBusy?"Menyimpan...":"Simpan profil"}</button></div>
      </form>
    </div>}
  </AuthProfileContext.Provider>;
}
