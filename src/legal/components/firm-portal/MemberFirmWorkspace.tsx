import { getVisitDepositFn } from "@/legal/lib/firm-portal.functions";
import { NotificationOptions } from "./NotificationOptions";
import { useEffect, useRef, useState } from "react";
import { supabase as portal } from "@/integrations/supabase/client";

type Directory = {role:"member";channel:"portal";principal:string;firms:[{id:string;name:string}]};
type Command = {op: string;firm?:string;[key:string]:unknown};
type Transport=(op:string,payload?:string)=>Promise<string|boolean>;
type Child=Window & {openMemberWorkspace?: (transport:Transport,directory:Directory)=>Promise<void>};
type Endpoint={rpc:(name:"prominent_member_portal",args:{p_request:Command})=>Promise<{status:number;error:unknown;data:unknown}>};
const memberCommands=new Set(["member-read","member-calendar","member-alert","member-history","member-setup","member-notice-open","member-noshow","member-show","member-conflict","member-pack-request","member-review","member-move"]);
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

// This entry is solely for the existing BOLD member login. An iframe never
// receives the session, directory of other firms or a generic RPC proxy.
export function MemberFirmWorkspace({firmId,userId}:{firmId:string;userId:string|undefined}){
  const [directory,setDirectory]=useState<Directory|null>(null);
  const [html,setHtml]=useState("");
  const [failed,fail]=useState(false);
  const [complete,ready]=useState(false);
  const [retry,again]=useState(0);
  const frame=useRef<HTMLIFrameElement>(null);
  const token=useRef(0);
  const server=portal as unknown as Endpoint;
  function stop(){
    ++token.current;
    setHtml("");setDirectory(null);ready(false);fail(true);
  }
  const signOut=async()=>{stop();await portal.auth.signOut();window.location.assign("/auth")};
  useEffect(()=>{
    const generation=++token.current;
    const current=()=>generation===token.current;
    const {data:listener}=portal.auth.onAuthStateChange((event,session)=>{
      if(current() && (event==="SIGNED_OUT" || session?.user?.id!==userId))stop();
    });
    async function check(initial:boolean){
      if(!current())return;
      if(!uuid.test(firmId)||!userId||!uuid.test(userId))throw Error();
      const result=await server.rpc("prominent_member_portal",{p_request:{op:"directory"}});
      if(!current())return;
      const d=result.data as Directory|null;
      if(result.error || d?.channel!=="portal"||d.role!=="member"||d.principal!==userId||
          !Array.isArray(d.firms)||d.firms.length!==1||d.firms[0]?.id!==firmId||!d.firms[0].name?.trim())throw Error();
      if(!initial)return;
      const [entry,base,css]=await Promise.all([
        import("./OwnerPortalScreens.jsx?worker&url"),
        import("@/styles.css?inline"),
        import("./OwnerPortalScreens.css?inline"),
      ]);
      const url=new URL(entry.default,window.location.origin);
      if(url.origin!==window.location.origin)throw Error();
      // The bundled screens reserve data-workspace for the pilot only.
      // It must never contain an ordinary firm's id.
      const doc=`<!doctype html><html lang="en-AU" data-workspace=""><head>
        <meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Family Law Portal</title><style>${base.default}\n${css.default}</style></head>
        <body><div id="root"></div><script type="module" src="${url.href}"></script></body></html>`;
      if(current()){setDirectory(d);setHtml(doc);}
    }
    const checkFailed=()=>{if(current())stop()};
    const validate=()=>{if(document.visibilityState==="visible")void check(false).catch(checkFailed)};
    void check(true).catch(checkFailed);
    const timer=window.setInterval(validate,60000);
    document.addEventListener("visibilitychange",validate);
    return ()=>{++token.current;listener.subscription.unsubscribe();window.clearInterval(timer);document.removeEventListener("visibilitychange",validate)};
  },[firmId,userId,retry,server]);
  async function launch(d:Directory){
    const generation=token.current;
    const child=frame.current?.contentWindow as Child|null;
    const current=()=>generation===token.current&&frame.current?.contentWindow===child;
    try {
      if(!child || child.location.href!=="about:srcdoc" || !child.openMemberWorkspace)throw Error();
      const send:Transport=async(op,payload="")=>{
        if(!current())throw Error("Workspace closed.");
        if(op==="ready")return true;
        if(op==="failed"){stop();return false;}
        if(op==="signOut"){await signOut();return true;}
        if(op==="privacy"){window.open("/privacy","_blank","noopener,noreferrer");return true;}
        if(op==="help"){window.location.assign("mailto:peter@gobold.com.au?subject=Family%20Law%20Portal%20support");return true;}
        if(op==="depositStatus"){
          const data = JSON.parse(payload) as {firmId:string;appointmentId:string};
          if(data.firmId !== firmId || d.firms[0]?.id !== firmId) throw Error("Check firm access.");
          const receipt = await getVisitDepositFn({data});
          if(!current()) throw Error("Workspace closed.");
          return JSON.stringify(receipt);
        }
        if(op!=="desk")throw Error("Unavailable action.");
        const q=JSON.parse(payload) as Command;
        if(!memberCommands.has(q.op)||q.firm!==firmId)throw Error("Check firm access.");
        const result=await server.rpc("prominent_member_portal",{p_request:q});
        if(!current())throw Error("Workspace closed.");
        if(result.status===409)return JSON.stringify({changed:true});
        if(result.status===401||result.status===403){stop();throw Error("Sign in again.");}
        if(result.error||!result.data)throw Error("Unable to sync. Try again.");
        const state=result.data as {schedule?:{firm_id?:string};setup?:{completed?:boolean}};
        if(state.schedule?.firm_id===firmId){
          ready(state.setup?.completed===true);
        }
        return JSON.stringify(result.data);
      };
      await child.openMemberWorkspace(send,d);
    }catch{if(current())stop()}
  }
  if(failed)return <main className="p-6" role="alert">We couldn’t confirm access to your firm.
    <button className="mx-4 underline" onClick={()=>{fail(false);again(v=>v+1)}}>Retry</button>
    <button className="underline" onClick={()=>void signOut()}>Sign out</button></main>;
  if(!html||!directory)return <p className="p-6" role="status">Opening your firm…</p>;
  return <>
    {complete&&<nav className="mx-auto flex max-w-7xl justify-end gap-5 px-6 py-3">
      <button className="text-sm text-primary" onClick={()=>void signOut()}>Sign out</button>
    </nav>}
    {complete && <div className="mx-auto max-w-7xl px-6 pb-3"><NotificationOptions firmId={firmId} scope="personal" /></div>}
      <iframe title="Your firm" ref={frame} srcDoc={html} className="block w-full border-0"
        style={{height:"max(640px, calc(100dvh - 10rem))"}}
        onLoad={()=>void launch(directory)}/>
  </>;
}
