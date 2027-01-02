import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch } from '../../../supabase/functions/_shared/meta-ads/api.ts';
import { runJob } from '../../../supabase/functions/_shared/meta-ads/worker.ts';
import { emptyConfig, emptyCreative, type Asset } from '../../../supabase/functions/_shared/meta-ads/model.ts';
import { createGraph, MetaError, fingerprint, type Graph } from '../../../supabase/functions/_shared/meta-ads/graph.ts';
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

function formsFor(graph: Graph, parent = '234') {
  return dispatch('choices', {kind:'forms',parent}, {graph, db:null, accountId:'act_123', owner:'test', storageUrl:'', publishableKey:''});
}

test('picker and review use only the selected Page credential for all pages of forms', async t => {
  const f = await fixture();
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const target = new URL(url);
    const path = target.pathname.split('/').slice(2).join('/');
    const auth = new Headers(init.headers).get('Authorization');
    requests.push([init.method,path,auth,target.searchParams.get('after')].join(' '));
    if (url.includes('fake-') || target.host !== 'graph.facebook.com') return Response.json({error:{message:'unexpected URL'}});
    if (path === 'act_123') return Response.json(await f.graph.get(path));
    if (path === 'act_123/promote_pages') return Response.json({data:await f.graph.all(path)});
    if (path === '234' && target.searchParams.get('fields') === 'id,access_token') return Response.json({id:'234',access_token:'fake-page'});
    if (path === '234/leadgen_forms') {
      if (auth !== 'Bearer fake-page') return Response.json({error:{code:190,message:'Page access token required'}});
      if (!target.searchParams.has('after')) return Response.json({data:[{id:'1',status:'ARCHIVED'}],paging:{next:'https://invalid.example',cursors:{after:'p2'}}});
      return Response.json({data:[{id:'345',name:'Form',status:'ACTIVE',access_token:'fake-extra'}]});
    }
    return Response.json({error:{message:'unexpected endpoint'}});
  });
  const graph = createGraph('fake-user');
  assert.deepEqual(await formsFor(graph), [{id:'345',name:'Form',status:'ACTIVE'}]);
  const review = await inspectDraft(graph,f.state.job.config,f.state.assets,'act_123');
  assert.doesNotMatch(JSON.stringify(review),/fake-/);
  assert.deepEqual(requests, [
    'GET act_123/promote_pages Bearer fake-user ', 'GET 234 Bearer fake-user ',
    'GET 234/leadgen_forms Bearer fake-page ', 'GET 234/leadgen_forms Bearer fake-page p2',
    'GET act_123 Bearer fake-user ', 'GET act_123/promote_pages Bearer fake-user ',
    'GET 234 Bearer fake-user ', 'GET 234/leadgen_forms Bearer fake-page ', 'GET 234/leadgen_forms Bearer fake-page p2',
  ]);
});

test('a different business cannot trigger a Page credential request', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis,'fetch',async (url: string) => {
    calls.push(new URL(url).pathname);
    return Response.json({data:[{id:'234',name:'Page'}]});
  });
  await assert.rejects(formsFor(createGraph('fake-account'),'987'), /Page not available/);
  assert.equal(calls.length,1);
  assert.match(calls[0],/act_123\/promote_pages$/);
});

test('managed Page fallback never borrows another Page token or sends the system token to forms', async t => {
  const auth: (string|null)[] = [];
  const pages = [{id:'987',access_token:'fake-other'}];
  t.mock.method(globalThis,'fetch',async (url:string,init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/234')) return Response.json(pages[0]);
    if (path.endsWith('/me/accounts')) return Response.json({data:pages});
    auth.push(new Headers(init.headers).get('Authorization'));
    return Response.json({data:[]});
  });
  const graph = createGraph('fake-system');
  await assert.rejects(graph.all('234/leadgen_forms'),/did not provide a Page access token/);
  assert.deepEqual(auth,[]);
  pages.push({id:'234',access_token:'fake-correct'});
  await graph.all('234/leadgen_forms');
  assert.deepEqual(auth,['Bearer fake-correct']);
});

test('failed Page reads hide credentials and keep retryable errors retryable', async t => {
  let status = 429;
  t.mock.method(globalThis,'fetch',async (url:string) => url.includes('/234?')
    ? Response.json({id:'234',access_token:'fake-private'})
    : Response.json({error:{message:'fake-private',code:200}},{status}));
  const read = () => createGraph('fake-system').all('234/leadgen_forms');
  await assert.rejects(read(),e=> e instanceof MetaError && e.retryable && !e.message.includes('fake-private'));
  status = 403;
  await assert.rejects(read(),e=> e instanceof MetaError && !e.retryable && e.message.includes('#200') && !e.message.includes('fake-private'));
});

test('worker stops before any writes if the selected Page loses form access', async () => {
  const f = await fixture();
  const all = f.graph.all;
  f.graph.all = async (path,params) => {
    if (path.endsWith('/leadgen_forms')) throw new MetaError('Page access unavailable');
    return all(path,params);
  };
  await f.run();
  assert.equal(f.state.job.status,'needs_attention');
  assert.equal(f.posts.length,0);
});

async function stagedUpload(video: object, cover: object) {
  const f = await fixture();
  f.state.job.status = 'draft';
  const file = f.state.assets[0];
  file.status = 'uploading';
  const copies: string[] = [];
  const storage = {
    ...f.db.storage.from(),
    info: async (path:string) => ({data:path === file.path ? video : cover}),
    copy: async (_:string, dest:string) => { copies.push(dest); return {data:{path:dest}}; },
  };
  const db = {...f.db, storage:{from:()=>storage}, rpc:async (_:string,args:any)=>({data:{...file,...args.p_asset,status:'ready'}})};
  const context = {graph:null,db,owner:'owner',accountId:'act_123',storageUrl:'',publishableKey:''};
  const params = {id:file.draft_id,assetId:file.id};
  return {
    copies,
    complete: () => dispatch('complete_upload',params,context),
    changeCover: () => {
      file.status='ready';
      return dispatch('complete_thumbnail',{...params,path:'owner/'+file.draft_id+'/'+file.id+'/covers/'+crypto.randomUUID()+'.jpg'},context);
    },
  };
}

test('resumable video and cover complete with current Storage info fields and private sealed copies', async () => {
  const f = await stagedUpload({size:100,contentType:'video/mp4',metadata:{}},{size:500,contentType:'image/jpeg'});
  const ready = await f.complete();
  assert.equal(ready.status,'ready');
  assert.equal(f.copies.length,2);
  assert.match(ready.path,/\/sealed\/[^/]+\/video$/);
  assert.match(ready.thumbnail_path,/\/sealed\/[^/]+\/thumbnail.jpg$/);
  assert.match(ready.previewUrl,/sealed/);
});

test('older storage metadata, string sizes and snake case content types work', async () => {
  const f = await stagedUpload({metadata:{size:'100',mimetype:'video/mp4'}},{size:123,content_type:'image/jpeg'});
  assert.equal((await f.complete()).status,'ready');
});

test('a staged file cannot override an invalid storage size or type via user metadata', async () => {
  for (const bad of [{size:99,contentType:'video/mp4'},{size:100,contentType:'text/plain'},{size:'',contentType:'video/mp4'},{size:100,contentType:'video/webm'}]) {
    const f = await stagedUpload({...bad,metadata:{size:100,mimetype:'video/mp4'}},{size:5,contentType:'image/jpeg'});
    await assert.rejects(f.complete(),/does not match/);
    assert.deepEqual(f.copies,[]);
  }
});

test('cover changes and video uploads reject missing, oversized or non-JPEG covers', async () => {
  for (const bad of [{size:0},{size:10*1024*1024+1},{size:4,contentType:'image/svg+xml'},{}]) {
    const f = await stagedUpload({size:100,contentType:'video/mp4'},{contentType:'image/jpeg',...bad});
    await assert.rejects(f.complete(),/cover/);
    await assert.rejects(f.changeCover(),/cover/);
    assert.deepEqual(f.copies,[]);
  }
});

test('a valid replacement cover gets its own private copy', async () => {
  const f = await stagedUpload({},{contentType:'image/jpeg',size:10*1024*1024});
  assert.match((await f.changeCover()).thumbnail_path,/\/sealed\/[^/]+\/thumbnail.jpg$/);
  assert.equal(f.copies.length,1);
});

test('multi-advertiser and enhancement readbacks must be safe before creating an ad',async()=>{
 for(const flag of ['missing','enabled','enhanced']){
  const f=await fixture();f.state.job.requested_mode='PAUSED';
  const get=f.graph.get;
  f.graph.get=async(path,args)=>{
   const x=await get(path,args);
   if(x.kind==='creative'){
    if(flag==='missing')delete x.contextual_multi_ads;
    if(flag==='enabled')x.contextual_multi_ads.enroll_status='OPT_IN';
    if(flag==='enhanced')x.degrees_of_freedom_spec.creative_features_spec.enhance_cta.enroll_status='OPT_IN';
   }
   return x;
  }
  await f.run();assert.equal(f.state.job.status,'needs_attention');
  assert.equal(f.posts.some(p=>p.path.endsWith('/ads')||p.body.status==='ACTIVE'),false);
 }
});
test('worker refuses a live Quick Upload job before writing to Meta',async()=>{
 const f=await fixture();f.state.job.config.quickCopy={...f.state.job.config.creatives[0]};
 await f.run();assert.equal(f.state.job.status,'needs_attention');assert.equal(f.posts.length,0);
});
