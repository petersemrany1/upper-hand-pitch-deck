import { reliableRead } from "@/lib/reliable-read";
import { useAuth } from "@/hooks/useAuth";
// The Legal menu section in the portal sidebar (after switch-over): the
// Legal-only screens this person's Legal role may open.
import { useEffect, useState } from "react";
import { legalDb } from "@/lib/legal/client";
import { parsePortalRole, roleMayOpen, type PortalRole } from "@/legal/lib/roles";
import { useLegalLive } from "./trial";

export type LegalMenuItem = { title: string; url: string; legalPath: string };

export const LEGAL_MENU: LegalMenuItem[] = [
  { title: "Legal Dashboard", url: "/legal/dashboard", legalPath: "/dashboard" },
  { title: "Firms", url: "/crm?biz=legal", legalPath: "/firms" },
  { title: "Firm Cold Calling", url: "/legal/firm-cold-calling", legalPath: "/firm-cold-calling" },
  { title: "Firm Portal", url: "/legal/firm-portal", legalPath: "/firm-portal" },
  { title: "Settings", url: "/settings", legalPath: "/settings" },
];

type AccessResult = { data: unknown; error: unknown };
let shared: { uid: string; at: number; read: Promise<AccessResult> } | null = null;

/**
 * The signed-in person's Legal access. Several parts of the screen ask at the
 * same moment; they share one request instead of each sending their own.
 * Asking again a few seconds later reads it fresh.
 */
export function readLegalPortalAccess(uid: string): Promise<AccessResult> {
  if (shared?.uid===uid && Date.now()-shared.at<5000) return shared.read;
  const read = reliableRead(async () => {
    const result = await (legalDb().rpc("current_portal_access") as unknown as PromiseLike<AccessResult>);
    if(result.error) throw result.error;
    return {data:parsePortalRole(result.data),error:null};
  }, 9000).catch((error:unknown)=>{
    if(shared?.read===read) shared=null;
    return {data:null,error};
  });
  shared = { uid, at:Date.now(), read };
  return read;
}

export function useLegalRole(): PortalRole | null | undefined {
  const { live, loaded } = useLegalLive();
  const {user,ready}=useAuth();
  const uid=user?.id;
  const [access,setAccess]=useState<{uid:string; role:PortalRole|null}>();
  useEffect(()=>{
    if(!uid){shared=null;setAccess(undefined);return}
    if(!loaded || !live) return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    const check=()=>void readLegalPortalAccess(uid).then(({data,error})=>{
      if(!active) return;
      if(error){setAccess({uid,role:null});timer=setTimeout(check,15000);return}
      const r=data && typeof data==="object" ? data as PortalRole:null;
      setAccess({uid,role:r?.isStaff?r:null});
    });
    check();
    return ()=>{active=false;clearTimeout(timer)};
  },[uid,loaded,live]);
  if (!ready || !loaded) return undefined;
  if(!uid || !live) return null;
  return access?.uid===uid ? access.role:undefined;
}

/** Whether this person may open a Legal screen (by its Legal app path). */
export function useLegalMayOpen(legalPath: string): boolean | undefined {
  const role = useLegalRole();
  if (role === undefined) return undefined;
  return !!role && roleMayOpen(role, legalPath);
}

export function useLegalMenu(): LegalMenuItem[] {
  const role=useLegalRole();
  if (!role?.isStaff) return [];
  return LEGAL_MENU.filter((i) => roleMayOpen(role, i.legalPath));
}
