"use client";
import { FormEvent, useEffect, useState } from "react";
import { LockKeyhole, Store, LogOut, UserRound } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
type AuthUser = { id:number; username:string; full_name:string; is_owner:boolean; is_active:boolean };

export default function AuthGate({children}:{children:React.ReactNode}){
  const [user,setUser]=useState<AuthUser|null>(null);
  const [checking,setChecking]=useState(true);
  const [setup,setSetup]=useState(false);
  const [username,setUsername]=useState("");
  const [fullName,setFullName]=useState("");
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);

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

  if(checking)return <div className="auth-screen"><div className="auth-card"><div className="auth-brand"><Store/> BangunanOS</div><p>Memeriksa sesi login...</p></div></div>;
  if(!user)return <div className="auth-screen"><form className="auth-card" onSubmit={submit}>
    <div className="auth-logo"><Store size={28}/></div><div className="auth-brand">BangunanOS</div>
    <h1>{setup?"Buat akun pemilik":"Selamat datang kembali"}</h1>
    <p>{setup?"Buat akun pemilik pertama untuk mulai menggunakan sistem toko.":"Login untuk membuka dashboard operasional toko."}</p>
    {setup&&<label className="auth-field"><span>Nama lengkap pemilik</span><input required value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Nama pemilik"/></label>}
    <label className="auth-field"><span>Username</span><input required minLength={3} autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} placeholder="Masukkan username"/></label>
    <label className="auth-field"><span>Password</span><input required minLength={setup?8:1} type="password" autoComplete={setup?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder={setup?"Minimal 8 karakter":"Masukkan password"}/></label>
    {error&&<div className="auth-error">{error}</div>}
    <button className="auth-submit" disabled={busy}>{busy?"Memproses...":setup?"Buat akun pemilik":"Login"}</button>
    <small>{setup?"Akun pemilik hanya dibuat satu kali.":"Akun dibuat oleh pemilik toko."}</small>
  </form></div>;

  return <><div className="auth-session"><span><UserRound size={15}/> {user.full_name} {user.is_owner&&<b>PEMILIK</b>}</span><button onClick={logout}><LogOut size={15}/> Keluar</button></div>{children}</>;
}
