import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';
const sql=new DatabaseSync(':memory:');
for(const f of fs.readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(fs.readFileSync('drizzle/'+f,'utf8'));
const db={prepare(query){const stmt=sql.prepare(query);return{bind(...args){return {first:async()=>stmt.get(...args)||null,all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)}}}},async batch(ops){return Promise.all(ops.map(o=>o.run()))}};
const sandbox={DB:db,DIDIT_ENABLE:'true',DIDIT_MODE:'sandbox',DIDIT_API_KEY:'mock-key',DIDIT_WEBHOOK_SECRET:'mock-provider-webhook-secret',ROOMISTRY_VERIFICATION_SECRET:'test-only-secret-at-least-32-characters',DIDIT_WORKFLOW_PASSPORT:'test-workflow'};
const live={...sandbox,DIDIT_MODE:'live'};
let counter=0, sessions=new Map(), decisionPatch={};
const originalFetch=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
 assert.match(url,/^https:\/\/verification\.didit\.me\/v3\/session\//);
 assert.equal(opts.headers['x-api-key'],'mock-key');
 if(opts.method==='POST'){
  let b=JSON.parse(opts.body);
  assert.deepEqual(Object.keys(b).sort(),['callback','vendor_data','workflow_id']);
  const id='test-session-'+(++counter);
  sessions.set(id,{session_id:id,vendor_data:b.vendor_data,workflow_id:b.workflow_id,session_kind:'user'});
  return Response.json({...sessions.get(id),url:'https://verify.didit.me/session/'+id,status:'Not Started'});
 }
 const session=sessions.get(url.split('/').at(-3));
 return Response.json({...session,status:'Approved',id_verifications:[{status:'Approved',date_of_birth:'2000-01-01',document_number:'FAKE_SENSITIVE_DO_NOT_RETAIN'}],liveness_checks:[{status:'Approved'}],face_matches:[{status:'Approved'}],...decisionPatch});
};
async function req(path,uid,method='GET',body,env={DB:db}){
 const r=await worker.fetch(new Request('https://roomistry.test'+path,{method,headers:{origin:'https://roomistry.test',...(uid?{'oai-authenticated-user-id':uid}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);
 return [r.status,await r.json()];
}
const form={method:'passport',dob:'2000-01-01',consent:true};
assert.equal((await req('/api/verification',null))[0],401);
assert.equal((await req('/api/verification/start','off','POST',form))[0],503);
assert.equal((await req('/api/verification/start','underage','POST',{...form,dob:'2015-01-01'},live))[0],400);
assert.equal((await req('/api/verification/start','no-consent','POST',{...form,consent:false},live))[0],400);
assert.equal((await req('/api/verification/start','wrong-method','POST',{...form,method:'aadhaar'},live))[0],400);
const config=(await req('/api/session','s','GET',undefined,live))[1].verification;assert.deepEqual(config,{mode:'live',methods:['passport'],enabled:true});
async function hook(env,session,environment=env.DIDIT_MODE,status='Approved',valid=true,timestamp=Math.floor(Date.now()/1000)){
 const body=JSON.stringify({...session,environment,status,webhook_type:'status.updated',event_id:'evt-'+counter});
 const signature=valid?createHmac('sha256',env.DIDIT_WEBHOOK_SECRET).update(body).digest('hex'):'0'.repeat(64);
 return worker.fetch(new Request('https://roomistry.test/api/webhooks/didit',{method:'POST',headers:{'x-signature':signature,'x-timestamp':String(timestamp)},body}),env);
}
async function verify(uid,env,patch={},eventEnvironment=env.DIDIT_MODE){
 decisionPatch=patch;
 const [status,start]=await req('/api/verification/start',uid,'POST',form,env);assert.equal(status,200);assert.equal(start.verification.status,'pending');assert.equal(start.verification.verified,false);
 const session=sessions.get('test-session-'+counter);
 if(env.DIDIT_MODE==='live'){
  const [,before]=await req('/api/verification/refresh',uid,'POST',{},env);assert.equal(before.verification.verified,false);
  assert.equal((await hook(env,session,eventEnvironment,'Approved',false)).status,401);
  assert.equal((await hook(env,session,eventEnvironment,'Approved',true,Math.floor(Date.now()/1000)-600)).status,401);
 }
 assert.equal((await hook(env,session,eventEnvironment)).status,200);
 const [rs,result]=await req('/api/verification/refresh',uid,'POST',{},env);assert.equal(rs,200);
 assert.deepEqual(Object.keys(result.verification).sort(),['environment','method','status','verified']);
 return result.verification;
}
assert.deepEqual(await verify('sandbox',sandbox),{status:'sandbox_complete',environment:'sandbox',method:'passport',verified:false});
assert.deepEqual(await verify('live-user',live),{status:'verified',environment:'live',method:'passport',verified:true});
assert.equal((await verify('sandbox-in-live',live,{},'sandbox')).verified,false);
assert.equal((await verify('no-face',live,{face_matches:[]})).status,'needs_review');
assert.equal((await verify('dob-mismatch',live,{id_verifications:[{status:'Approved',date_of_birth:'1999-01-01'}]})).verified,false);
assert.equal((await verify('wrong-ref',live,{vendor_data:'different-reference'})).verified,false);
assert.equal((await verify('young-doc',live,{id_verifications:[{status:'Approved',date_of_birth:'2015-01-01'}]})).verified,false);
assert.equal((await req('/api/verification','live-user','GET',undefined,live))[1].verification.verified,true);
assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM identity_verifications').all()).includes('FAKE_SENSITIVE_DO_NOT_RETAIN'));
const liveRow=sql.prepare("SELECT * FROM identity_verifications WHERE user_id='live-user'").get();
assert.equal((await hook(live,sessions.get(liveRow.provider_session),'live','In Review')).status,200);
assert.equal((await req('/api/verification','live-user','GET',undefined,live))[1].verification.verified,false);
const row=sql.prepare("SELECT * FROM identity_verifications WHERE user_id='live-user'").get();assert.equal(row.dob_fingerprint.length,64);assert.ok(!JSON.stringify(row).includes('2000-01-01'));
assert.equal((await req('/api/me','live-user','DELETE',undefined,live))[0],200);
assert.equal((await req('/api/verification','live-user','GET',undefined,live))[1].verification.status,'not_started');
globalThis.fetch=originalFetch;
console.log('Verification tests passed: disabled provider, account authentication, age/consent, supported methods, sandbox isolation, signed live environment, invalid and stale signatures, revocation, mocked live checks, DOB match, liveness/face checks, session binding, private storage and deletion.');
