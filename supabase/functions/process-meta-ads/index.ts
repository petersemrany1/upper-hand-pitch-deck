import { createClient } from 'npm:@supabase/supabase-js@2.103.0';
import { businessFor,selectAccount } from '../_shared/meta-ads/plan.ts';
import { createGraph } from '../_shared/meta-ads/graph.ts';
import { runJob } from '../_shared/meta-ads/worker.ts';
Deno.serve(async(req)=>{
  const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!service)return new Response('Unavailable',{status:503});
  const workerToken=req.headers.get('X-Meta-Worker-Token')||'';
  const trustedService=req.headers.get('authorization')===`Bearer ${service}`;
  if(!trustedService&&!/^[a-f0-9-]{72}$/.test(workerToken))return new Response('Unauthorized',{status:401});
  if(req.method!=='POST')return new Response('Method not allowed',{status:405});
  const db=createClient(Deno.env.get('SUPABASE_URL')!,service,{auth:{persistSession:false,autoRefreshToken:false}});
  try{
    if(!trustedService){
      const {data:authorized,error:authError}=await db.rpc('meta_ads_worker_authenticate',{p_token:workerToken});
      if(authError||authorized!==true)return new Response('Unauthorized',{status:401});
    }
    const {error:healthError}=await db.from('meta_ads_runtime').update({heartbeat_at:new Date().toISOString(),version:'2'}).eq('id',true);
    if(healthError)throw healthError;
    const {data,error}=await db.rpc('meta_ads_claim');if(error)throw error;
    if(data?.[0]){
      const job=data[0];
      let connection;
      try{
        connection=selectAccount(businessFor(job.config.accountId),k=>Deno.env.get(k));
        if(!connection.token)throw Error('This business has no publishing connection.');
        if(!job.pause_requested&&job.requested_mode==='ACTIVE'&&Deno.env.get('META_ADS_ALLOW_LIVE')!=='true')throw Error('Live delivery is locked. No activation was requested from Meta.');
      }catch(e){
        await db.from('meta_ads_drafts').update({status:'needs_attention',lease_until:null,lease_token:null,error:e instanceof Error?e.message:'Check the account.'}).eq('id',job.id).eq('lease_token',job.lease_token);
        return Response.json({ok:false,processed:false});
      }
      await runJob(db,createGraph(connection.token),connection.id,job);
    }
    return Response.json({ok:true,processed:!!data?.length});
  }catch{ return Response.json({ok:false,message:'The publishing worker could not finish. Check its server logs and saved batch state.'},{status:500}); }
});
