import { createContext, useContext } from "react";

export type AuthUser = {
  id:number;
  username:string;
  full_name:string;
  profile_description:string;
  profile_image:string|null;
  is_owner:boolean;
  is_active:boolean;
};

type AuthProfileContextValue = { user:AuthUser; openProfile:()=>void };
export const AuthProfileContext = createContext<AuthProfileContextValue|null>(null);

export function useAuthProfile(){
  const context=useContext(AuthProfileContext);
  if(!context)throw new Error("useAuthProfile harus dipakai di dalam AuthGate");
  return context;
}
