import test from 'node:test';
import assert from 'node:assert/strict';
import { runJob } from '../../../supabase/functions/_shared/meta-ads/worker.ts';
import { emptyConfig, emptyCreative, type Asset } from '../../../supabase/functions/_shared/meta-ads/model.ts';
import { MetaError, fingerprint, type Graph } from '../../../supabase/functions/_shared/meta-ads/graph.ts';
import { inspectDraft } from '../../../supabase/functions/_shared/meta-ads/review.ts';

async function fixture(options:{expanded?:boolean;uncertainCampaign?:boolean;missingAfterTimeout?:boolean;uncertainActivation?:boolean;pauseFailureOnce?:boolean}={}){
 const asset:Asset={id:'11111111-1111-4111-8111-111111111111',draft_id:'22222222-2222-4222-8222-222222222222',file_name:'test.mp4',size:100,mime:'video/mp4',width:1080,height:1920,duration:20,path:'private/video',thumbnail_path:'private/thumb',status:'ready'};
 const c=emptyConfig('act_123');Object.assign(c,{pageId:'234',campaignName:'Perth',adsetName:'Local',formId:'345',leadDeliveryConfirmed:true,locations:[{key:'2172809',name:'Perth',type:'city',country_code:'AU',radius:25}]});c.creatives=[{...emptyCreative(asset.id,'test'),text:'Consultation',headline:'Meet the team',url:'https://example.com'}];
 const job:any={id:asset.draft_id,owner_id:'owner',config:c,name:'test',revision:1,status:'running',requested_mode:'ACTIVE',progress:{items:{}},lease_token:'lease',attempts:1,pause_requested:false,review_plan:{}};
 const state:any={job:structuredClone(job),events:[],assets:[asset]},objects=new Map<string,any>(),posts:{path:string;body:any}[]=[];let sequence=1000,thrown=false,pauseThrown=false;
 const account={id:'act_123',name:'Account',currency:'AUD',timezone_name:'Australia/Sydney',account_status:1};
 const graph:Graph={
  async get(path,params){if(path==='act_123')return structuredClone(account) as any;if(path==='')return Object.fromEntries(String(params?.ids||'').split(',').map(id=>[id,{effective_status:objects.get(id)?.status==='ACTIVE'?'PENDING_REVIEW':'PAUSED'}])) as any;const o=objects.get(path);if(!o)throw new Error(`Unknown object ${path}`);if(o.kind==='video')return {status:{video_status:'ready'}} as any;return structuredClone(o) as any;},
  async all(path){if(path==='act_123/promote_pages')return [{id:'234',name:'Page'}] as any;if(path==='234/leadgen_forms')return [{id:'345',name:'Form',status:'ACTIVE'}] as any;const kind=({campaigns:'campaign',adsets:'adset',advideos:'video',adcreatives:'creative',ads:'ad'} as any)[path.split('/').at(-1)!];return [...objects.values()].filter(o=>o.kind===kind).map(o=>structuredClone(o)) as any;},
  async post(path,body){posts.push({path,body:structuredClone(body)});if((body.execution_options as string[])?.includes('validate_only'))return {success:true} as any;
   if(objects.has(path)){if(options.pauseFailureOnce&&objects.get(path).kind==='ad'&&body.status==='PAUSED'&&!pauseThrown){pauseThrown=true;throw new MetaError('Pause request failed',true);}objects.get(path).status=body.status;if(options.uncertainActivation&&objects.get(path).kind==='ad'&&body.status==='ACTIVE'&&!thrown){thrown=true;throw new MetaError('Activation response lost',true);}return {success:true} as any;}
   const kind=({campaigns:'campaign',adsets:'adset',advideos:'video',adcreatives:'creative',ads:'ad'} as any)[path.split('/').at(-1)!];const id=String(sequence++);const object={...structuredClone(body),id,kind,account_id:'123',effective_status:'PAUSED'};
   if(kind==='adset'&&options.expanded)(object as any).targeting.targeting_automation.individual_setting.geo=1;
   if(!(kind==='campaign'&&options.missingAfterTimeout))objects.set(id,object);
   if(kind==='campaign'&&options.uncertainCampaign&&!thrown){thrown=true;throw new MetaError('Response lost',true);}
   return {id} as any;
  },
 };
 function query(table:string){let operation='read',patch:any,filters:{key:string;value:any}[]=[],single=false;
  const q:any={select(){return q;},eq(key:string,value:any){filters.push({key,value});return q;},order(){return q;},update(p:any){operation='update';patch=p;return q;},insert(p:any){operation='insert';patch=p;return q;},single(){single=true;return q;},maybeSingle(){single=true;return q;},then(resolve:any,reject:any){try{let rows=table==='meta_ads_drafts'?[state.job]:table==='meta_ads_assets'?state.assets:state.events;rows=rows.filter((r:any)=>filters.every(f=>r[f.key]===f.value));if(operation==='insert'){state.events.push(patch);rows=[patch];}if(operation==='update')for(const r of rows)Object.assign(r,structuredClone(patch));return Promise.resolve({data:structuredClone(single?rows[0]||null:rows),error:null}).then(resolve,reject);}catch(e){return Promise.reject(e).then(resolve,reject);}}};return q;
 }
 const db={from:query,storage:{from(){return {async createSignedUrl(path:string){return {data:{signedUrl:`https://private.example/${path}`},error:null};}};}}};
 state.job.review_plan.snapshotHash=await fingerprint((await inspectDraft(graph,c,[asset],'act_123')).snapshot);
 return {db,graph,state,posts,objects,run:()=>runJob(db,graph,'act_123',structuredClone(state.job),100000)};
}
test('entire batch creates paused, verifies geo and then activates only its own objects',async()=>{const f=await fixture();await f.run();assert.equal(f.state.job.status,'complete');assert.equal(f.posts.find(p=>p.path.endsWith('/campaigns'))!.body.status,'PAUSED');assert.equal(f.posts.find(p=>p.path.endsWith('/ads'))!.body.status,'PAUSED');const adset=f.posts.find(p=>p.path.endsWith('/adsets')&&!p.body.execution_options)!.body;assert.equal(adset.targeting.targeting_automation.individual_setting.geo,0);assert.equal(f.posts.filter(p=>p.body.status==='ACTIVE').length,3);assert.equal(Object.values(f.state.job.progress.items)[0].effectiveStatus,'PENDING_REVIEW');});
test('Meta returning expanded targeting stops the batch before ad creation or activation',async()=>{const f=await fixture({expanded:true});await f.run();assert.equal(f.state.job.status,'needs_attention');assert.match(f.state.job.error,/expansion ON/);assert.equal(f.posts.filter(p=>p.path.endsWith('/ads')).length,0);assert.equal(f.posts.filter(p=>p.body.status==='ACTIVE').length,0);});
test('an interrupted create is reconciled instead of creating a duplicate',async()=>{const f=await fixture({uncertainCampaign:true});await f.run();assert.equal(f.state.job.status,'needs_attention');assert.equal(f.state.job.progress.inflight.kind,'campaign');f.state.job.lease_token='lease2';f.state.job.status='running';await f.run();assert.equal(f.state.job.status,'complete');assert.equal(f.posts.filter(p=>p.path.endsWith('/campaigns')).length,1);assert.ok(f.state.events.some((e:any)=>e.event==='request_reconciled'));});
test('a missing response with no matching object never blindly resends creation',async()=>{const f=await fixture({uncertainCampaign:true,missingAfterTimeout:true});await f.run();f.state.job.lease_token='lease2';await f.run();assert.equal(f.state.job.status,'needs_attention');assert.equal(f.state.job.progress.ambiguous,true);assert.equal(f.posts.filter(p=>p.path.endsWith('/campaigns')).length,1);});
test('an uncertain first activation is compensated by pausing the created ad',async()=>{const f=await fixture({uncertainActivation:true});await f.run();assert.equal(f.state.job.status,'needs_attention');const ad=[...f.objects.values()].find(o=>o.kind==='ad');assert.equal(ad.status,'PAUSED');assert.ok(f.posts.some(p=>p.path===ad.id&&p.body.status==='PAUSED'));});
test('settings changed after review prevent any creation',async()=>{const f=await fixture();f.state.job.review_plan.snapshotHash='stale';await f.run();assert.equal(f.state.job.status,'needs_attention');assert.equal(f.posts.length,0);});
test('paused mode never activates campaign, ad set or ads',async()=>{const f=await fixture();f.state.job.requested_mode='PAUSED';await f.run();assert.equal(f.state.job.status,'complete');assert.equal(f.posts.filter(p=>p.body.status==='ACTIVE').length,0);});
test('pause requests stop creation and clear the flag after completion',async()=>{const f=await fixture();f.state.job.pause_requested=true;await f.run();assert.equal(f.state.job.status,'cancelled');assert.equal(f.state.job.pause_requested,false);assert.equal(f.posts.length,0);});
test('pause checks every ad even when cached status says paused',async()=>{const f=await fixture();f.state.job.requested_mode='PAUSED';await f.run();const ad=[...f.objects.values()].find(o=>o.kind==='ad');ad.status='ACTIVE';f.state.job.pause_requested=true;f.state.job.lease_token='pause-lease';await f.run();assert.equal(ad.status,'PAUSED');assert.equal(f.state.job.status,'cancelled');assert.equal(f.state.job.progress.pausedAdIds,undefined);});

test('failed compensation persists a pause request and the next worker finishes pausing',async()=>{const f=await fixture({uncertainActivation:true,pauseFailureOnce:true});await f.run();assert.equal(f.state.job.pause_requested,true);assert.equal(f.state.job.status,'needs_attention');f.state.job.lease_token='pause-recovery';await f.run();assert.equal(f.state.job.status,'cancelled');assert.equal(f.state.job.pause_requested,false);assert.equal([...f.objects.values()].find(o=>o.kind==='ad').status,'PAUSED');});

import {layout} from '../../../supabase/functions/_shared/meta-ads/plan.ts';
async function twoSets(){
 const f=await fixture(),j=f.state.job,c=j.config;
 c.layout=layout('location');c.locations.push({...c.locations[0],key:'800',name:'Sydney'});
 j.requested_mode='PAUSED';const review=await inspectDraft(f.graph,c,f.state.assets,'act_123');
 j.review_plan={sets:review.sets,snapshotHash:await fingerprint(review.snapshot)}
 return f
}
test('multiple locations reuse one video and create two paused sets in one paused campaign',async()=>{
 const f=await twoSets();await f.run()
 assert.equal(f.state.job.status,'complete',f.state.job.error)
 const objects=[...f.objects.values()]
 assert.equal(objects.filter(x=>x.kind==='campaign').length,1)
 assert.equal(objects.filter(x=>x.kind==='video').length,1)
 assert.equal(objects.filter(x=>x.kind==='adset').length,2)
 assert.equal(new Set(objects.filter(x=>x.kind==='ad').map(x=>x.adset_id)).size,2)
 assert.equal(f.posts.some(p=>p.body.status==='ACTIVE'),false)
})
test('second returned audience changed: never activate the first set',async()=>{
 const f=await twoSets();const get=f.graph.get;f.state.job.requested_mode='ACTIVE'
 f.graph.get=async(path,args)=>{const x=await get(path,args);if(x.kind==='adset'&&x.targeting.geo_locations.cities[0].key==='800')x.targeting.geo_locations.cities[0].radius=55;return x}
 await f.run()
 assert.equal(f.state.job.status,'needs_attention')
 assert.match(f.state.job.error,/radii/)
 assert.equal(f.posts.some(p=>p.body.status==='ACTIVE'),false)
})
test('existing multi-set selection has a verified snapshot and leaves parents untouched',async()=>{
 const f=await twoSets();await f.run()
 const j=f.state.job,c=j.config
 const parents=[...f.objects.values()].filter(x=>x.kind==='adset')
 c.mode='existing_adset';c.campaignId=j.progress.campaignId;c.adsetId=parents[0].id
 c.layout={...layout('existing'),targets:parents.map(x=>x.id)}
 j.progress={items:{}};j.lease_token='new';j.status='running';j.requested_mode='PAUSED'
 const review=await inspectDraft(f.graph,c,f.state.assets,'act_123')
 j.review_plan={sets:review.sets,snapshotHash:await fingerprint(review.snapshot)}
 f.posts.length=0;await f.run()
 assert.equal(j.status,'complete',j.error)
 assert.equal(f.posts.some(p=>/campaigns|adsets/.test(p.path)||p.body.status==='ACTIVE'),false)
 assert.equal(f.posts.filter(p=>p.path.endsWith('/ads')).length,2)
})
