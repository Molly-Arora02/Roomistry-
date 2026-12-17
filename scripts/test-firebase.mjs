import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync,createHmac} from 'node:crypto';
import worker from '../dist/server/index.js';
// HTTP contract simulation, no real Firebase project or user data involved.
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const env={ROOMISTRY_BACKEND:'firebase',FIREBASE_PROJECT_ID:'roomistry-test-project',FIREBASE_WEB_API_KEY:'test-key',FIREBASE_CLIENT_EMAIL:'roomistry-test@roomistry-test-project.iam.gserviceaccount.com',FIREBASE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})};
const docs=new Map(),users=new Map(),tokens=new Map(),refreshTokens=new Map();const kycSessions=new Map();let serial=0,verificationEmails=0,resetEmails=0,oauthCalls=0;
const response=(body,status=200)=>Response.json(body,{status});
const authError=message=>response({error:{message}},400);
const encodeKey=u=>encodeURIComponent(u.email);
function issue(user){const idToken='fake.'+Buffer.from(JSON.stringify({aud:env.FIREBASE_PROJECT_ID,iss:'https://securetoken.google.com/'+env.FIREBASE_PROJECT_ID,sub:user.localId,jti:++serial})).toString('base64url')+'.mock',refreshToken='refresh-'+serial;tokens.set(idToken,user.email);refreshTokens.set(refreshToken,user.email);return {idToken,refreshToken,localId:user.localId,email:user.email,expiresIn:'3600'};}
function decode(v){if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('booleanValue'in v)return v.booleanValue;if('doubleValue'in v)return v.doubleValue;return null;}
function matches(doc,filter){if(!filter)return true;if(filter.compositeFilter)return filter.compositeFilter.filters.every(f=>matches(doc,f));const f=filter.fieldFilter;return JSON.stringify(doc.fields[f.field.fieldPath])===JSON.stringify(f.value);}
globalThis.fetch=async (address,opts={})=>{
 const u=new URL(address),body=opts.body?typeof opts.body==='string'?JSON.parse(opts.body):opts.body:{};
 if(u.hostname==='rtc.live.cloudflare.com'){
 assert.equal(opts.headers.authorization,'Bearer mock-turn-secret');assert.equal(body.ttl,3600);return response({iceServers:[{urls:['turn:turn.cloudflare.com:3478?transport=udp'],username:'ephemeral',credential:'ephemeral-credential'}]});
 }
 if(u.hostname==='verification.didit.me'){
  if(opts.method==='POST'){const id='mock-kyc-'+(++serial);const record={session_id:id,workflow_id:body.workflow_id,vendor_data:body.vendor_data,session_kind:'user'};kycSessions.set(id,record);return response({...record,url:'https://verify.didit.me/session/'+id,status:'Not Started'});}
  const id=u.pathname.split('/').at(-3);return response({...kycSessions.get(id),status:'Approved',id_verifications:[{status:'Approved',date_of_birth:'2001-01-01',document_number:'not-stored'}],liveness_checks:[{status:'Approved'}],face_matches:[{status:'Approved'}]});
 }
 if(u.hostname==='oauth2.googleapis.com'){
  oauthCalls++;const assertion=body.get('assertion');const claims=JSON.parse(Buffer.from(assertion.split('.')[1],'base64url'));assert.equal(claims.iss,env.FIREBASE_CLIENT_EMAIL);assert.equal(claims.scope,'https://www.googleapis.com/auth/datastore');return response({access_token:'mock-access-token',expires_in:3600});
 }
 if(u.hostname==='identitytoolkit.googleapis.com'){
  assert.equal(u.searchParams.get('key'),'test-key');const route=u.pathname.split(':')[1];
  if(route==='signUp'){if(users.has(body.email))return authError('EMAIL_EXISTS');const user={localId:'uid'+(++serial),email:body.email,password:body.password,emailVerified:false};users.set(body.email,user);return response(issue(user));}
  if(route==='signInWithPassword'){const user=users.get(body.email);return user?.password===body.password?response(issue(user)):authError('INVALID_LOGIN_CREDENTIALS');}
  if(route==='lookup'){const user=users.get(tokens.get(body.idToken));return user?response({users:[{localId:user.localId,email:user.email,emailVerified:user.emailVerified,disabled:!!user.disabled}]}):authError('INVALID_ID_TOKEN');}
  if(route==='sendOobCode'){if(body.requestType==='VERIFY_EMAIL'){assert.ok(tokens.has(body.idToken));verificationEmails++;}if(body.requestType==='PASSWORD_RESET')resetEmails++;return response({email:'test@example.test'});}
  throw Error('Unmocked auth endpoint '+route);
 }
 if(u.hostname==='securetoken.googleapis.com'){
  const user=users.get(refreshTokens.get(body.get('refresh_token')));if(!user)return authError('INVALID_REFRESH_TOKEN');
  const a=issue(user);return response({id_token:a.idToken,refresh_token:a.refreshToken,expires_in:a.expiresIn,user_id:user.localId});
 }
 assert.equal(u.hostname,'firestore.googleapis.com');assert.equal(opts.headers.authorization,'Bearer mock-access-token');
 const path=decodeURIComponent(u.pathname.slice(4));assert.ok(path.startsWith('projects/roomistry-test-project/databases/(default)/documents'));
 if(path.endsWith(':batchGet'))return response(body.documents.map(name=>docs.has(name)?{found:docs.get(name)}:{missing:name}));
 if(path.endsWith(':runQuery')){
  const q=body.structuredQuery,name=q.from[0].collectionId,prefix='projects/roomistry-test-project/databases/(default)/documents/'+name+'/';
  let rows=[...docs.values()].filter(d=>d.name.startsWith(prefix)&&matches(d,q.where));
  if(q.orderBy){const {field,direction}=q.orderBy[0];rows.sort((a,b)=>String(decode(a.fields[field.fieldPath])).localeCompare(String(decode(b.fields[field.fieldPath])))*(direction==='DESCENDING'?-1:1));}
  if(q.limit)rows=rows.slice(0,q.limit);return response(rows.map(document=>({document})));
 }
 if(path.endsWith(':commit')){
  for(const w of body.writes){const name=w.update?.name||w.delete,old=docs.get(name),pre=w.currentDocument;if(pre?.exists===false&&old||pre?.updateTime&&pre.updateTime!==old?.updateTime)return response({error:{status:'FAILED_PRECONDITION'}},412);}
  for(const w of body.writes){if(w.update)docs.set(w.update.name,{...w.update,updateTime:'version-'+(++serial)});else if(w.delete)docs.delete(w.delete);}
  return response({writeResults:body.writes.map(()=>({}))});
 }
 if(opts.method==='GET')return docs.has(path)?response(docs.get(path)):response({error:{status:'NOT_FOUND'}},404);
 throw Error('Unmocked Firestore endpoint '+path);
};
class Client{
 constructor(){this.cookies=new Map();}
 async request(path,method='GET',body,override=env,origin='https://roomistry.test'){
  const r=await worker.fetch(new Request('https://roomistry.test'+path,{method,headers:{origin,cookie:[...this.cookies].map(([k,v])=>k+'='+v).join('; '),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),override);
  for(const c of r.headers.getSetCookie()){const [key,value]=c.split(';')[0].split('=');assert.match(c,/HttpOnly; Secure; SameSite=Lax/);if(/Max-Age=0/.test(c))this.cookies.delete(key);else this.cookies.set(key,value);}
  const data=await r.json();return [r.status,data];
 }
}
const a=new Client(),b=new Client(),c=new Client();
assert.equal((await a.request('/api/session'))[1].backend,'firebase');
assert.equal((await a.request('/api/session','GET',undefined,{ROOMISTRY_BACKEND:'firebase'}))[1].authConfigured,false);
assert.equal((await a.request('/api/me'))[0],401);
const p={name:'Ava',dob:'2001-01-01',city:'New Delhi',area:'Saket',occupation:'Student',status:'Looking together',min:12000,max:18000,move:'2027-01-01',bio:'Quiet, tidy and loves reading.',interests:'Books, coffee',discoverable:true,consent:true,habits:{sleep:'Early bird',clean:'Very tidy',food:'Vegetarian',pets:'Love pets',social:'Balanced',guests:'With advance notice',party:'Occasional gatherings',smoke:'Non-smoker',drink:'Occasionally',work:'Hybrid',chores:'Shared schedule',conflict:'Talk it through',kitchen:'Separate groceries',noise:'Quiet home',payment:'Always pay on time',bills:'Split equally'},prefs:{},strict:{}};
assert.equal((await a.request('/api/auth/signup','POST',{email:'ava@example.test',password:'pass123456'},env,'https://evil.example'))[0],403);
for(const [client,email] of [[a,'ava@example.test'],[b,'ravi@example.test'],[c,'dev@example.test']]){
 const [s,result]=await client.request('/api/auth/signup','POST',{email,password:'pass123456'});assert.equal(s,200);assert.equal(result.authenticated,false);assert.equal(result.verificationSent,true);assert.equal(result.idToken,undefined);assert.equal((await client.request('/api/me','POST',p))[0],403);
 assert.equal((await client.request('/api/session'))[1].signedIn,true);
 users.get(email).emailVerified=true;assert.equal((await client.request('/api/session'))[1].authenticated,true);
}
assert.equal(verificationEmails,3);
const ar=users.get('ava@example.test').localId,br=users.get('ravi@example.test').localId,cr=users.get('dev@example.test').localId;
assert.equal((await a.request('/api/me','POST',{...p,dob:'2015-01-01'}))[0],400);
assert.equal((await a.request('/api/me','POST',{...p,identityVerified:true}))[1].profile.identityVerified,false);
assert.equal((await b.request('/api/me','POST',{...p,name:'Ravi'}))[0],200);
assert.equal((await c.request('/api/me','POST',{...p,name:'Dev',discoverable:false}))[0],200);
const kycEnv={...env,DIDIT_ENABLE:'true',DIDIT_MODE:'live',DIDIT_API_KEY:'mock-provider',DIDIT_WEBHOOK_SECRET:'mock-provider-webhook-secret',DIDIT_WORKFLOW_PASSPORT:'mock-workflow',ROOMISTRY_VERIFICATION_SECRET:'mock-fingerprint-secret-at-least-32-characters'};
const kycForm={method:'passport',dob:'2001-01-01',consent:true};
assert.equal((await b.request('/api/verification/start','POST',kycForm,kycEnv))[1].verification.verified,false);
assert.equal((await b.request('/api/verification/refresh','POST',{},kycEnv))[1].verification.verified,false);
const hookBody=JSON.stringify({...Array.from(kycSessions.values()).at(-1),environment:'live',status:'Approved',webhook_type:'status.updated'});
const hookSig=createHmac('sha256',kycEnv.DIDIT_WEBHOOK_SECRET).update(hookBody).digest('hex');
const hookResponse=await worker.fetch(new Request('https://roomistry.test/api/webhooks/didit',{method:'POST',body:hookBody,headers:{'x-signature':hookSig,'x-timestamp':String(Math.floor(Date.now()/1000))}}),kycEnv);
assert.equal(hookResponse.status,200);
assert.equal((await b.request('/api/verification/refresh','POST',{},kycEnv))[1].verification.verified,true);
assert.equal((await a.request('/api/discover','GET',undefined,kycEnv))[1].profiles[0].identityVerified,true);
assert.equal((await b.request('/api/me','POST',{...p,name:'Ravi',dob:'2000-01-01'},kycEnv))[1].profile.identityVerified,false);
assert.ok(!JSON.stringify([...docs.values()]).includes('not-stored'));
const d=(await a.request('/api/discover'))[1].profiles;assert.equal(d.length,1);assert.equal(d[0].id,br);assert.equal(d[0].dob,undefined);assert.equal(d[0].identityVerified,false);
assert.equal((await a.request('/api/messages','POST',{target:br,body:'Unauthorized'}))[0],403);
assert.equal((await a.request('/api/swipe','POST',{target:br,action:'like'}))[1].matched,false);
assert.equal((await b.request('/api/swipe','POST',{target:ar,action:'like'}))[1].matched,true);
assert.equal((await a.request('/api/matches'))[1].matches[0].id,br);
assert.equal((await a.request('/api/messages','POST',{target:br,body:'Hello!'}))[0],200);
assert.equal((await b.request('/api/messages?target='+ar))[1].messages[0].body,'Hello!');
const relayEnv={...env,ROOMISTRY_TURN_ENABLE:'true',TURN_KEY_ID:'mock-id',TURN_KEY_API_TOKEN:'mock-turn-secret'};
assert.equal((await a.request('/api/call/ice','POST',{target:cr},relayEnv))[0],403);
assert.equal((await a.request('/api/call/ice','POST',{target:br}))[1].relay,false);
for(let i=0;i<8;i++){const [status,ice]=await a.request('/api/call/ice','POST',{target:br},relayEnv);assert.equal(status,200);assert.equal(ice.relay,true);assert.equal(ice.iceServers[0].credential,'ephemeral-credential');assert.ok(!JSON.stringify(ice).includes('mock-turn-secret'));}
assert.equal((await a.request('/api/call/ice','POST',{target:br},relayEnv))[0],429);
const call=(await a.request('/api/call','POST',{target:br,description:{type:'offer',sdp:'mock sdp'},voice:false}))[1];
assert.ok(call.id);assert.equal((await b.request('/api/call?target='+ar))[1].call.incoming,true);
assert.equal((await b.request('/api/call','POST',{target:ar,id:call.id,description:{type:'answer',sdp:'mock answer'}}))[0],200);
await a.request('/api/call?target='+br+'&id=stale','DELETE');assert.ok((await a.request('/api/call?target='+br))[1].call);
await a.request('/api/call?target='+br+'&id='+call.id,'DELETE');assert.equal((await a.request('/api/call?target='+br))[1].call,null);
for(const [client,target] of [[a,br],[b,ar]]){assert.equal((await client.request('/api/household','POST',{target,status:'living'}))[0],200);assert.equal((await client.request('/api/household','POST',{target,status:'ended'}))[0],200);}
const ratings={Cleanliness:5,Payments:4,Communication:5,Boundaries:4,Chores:5};
assert.equal((await a.request('/api/reviews','POST',{target:br,ratings,body:'A good flatmate.'}))[0],200);
assert.equal((await b.request('/api/reviews?target='+br))[1].reviews.length,0);
assert.equal((await b.request('/api/reviews','POST',{target:ar,ratings,body:'Great flatmate.'}))[0],200);
assert.equal((await c.request('/api/reviews?target='+br))[1].reviews.length,1);
const vacancy={title:'Room',city:'Delhi',area:'Saket',rent:15000,date:'2027-01-01',notes:'Sample',consent:true};
assert.equal((await a.request('/api/vacancies','POST',vacancy))[0],200);
assert.equal((await b.request('/api/vacancies'))[1].vacancies.length,1);
assert.equal((await a.request('/api/vacancies','POST',{...vacancy,rent:''}))[0],400);
assert.equal((await a.request('/api/homes','POST',{title:'Private listing',url:'https://example.test/listing',rent:16000,notes:'Test'}))[0],200);
const h=(await a.request('/api/homes'))[1].homes;assert.equal(h.length,1);assert.equal((await b.request('/api/homes'))[1].homes.length,0);
await b.request('/api/homes?id='+h[0].id,'DELETE');assert.equal((await a.request('/api/homes'))[1].homes.length,1);
assert.equal((await a.request('/api/block','POST',{target:br}))[0],200);
assert.equal((await b.request('/api/swipe','POST',{target:ar,action:'like'}))[0],404);
assert.equal((await b.request('/api/messages?target='+ar))[0],403);
assert.equal((await b.request('/api/reviews?target='+ar))[0],404);
assert.equal((await b.request('/api/vacancies'))[1].vacancies.length,0);
assert.equal((await a.request('/api/verification/start','POST',{method:'passport',dob:'2001-01-01',consent:true}))[0],503);
assert.equal((await a.request('/api/me','DELETE'))[0],200);
assert.equal((await a.request('/api/me'))[1].profile,null);
assert.ok(![...docs.values()].some(d=>d.name.includes('/roomistry_messages/')||d.name.includes('/roomistry_saved_homes/')));
assert.equal((await a.request('/api/auth/signout','POST',{}))[0],200);
assert.equal((await a.request('/api/me'))[0],401);
assert.equal((await a.request('/api/auth/signin','POST',{email:'ava@example.test',password:'pass123456'}))[0],200);
a.cookies.delete('__Host-roomistry-fb');assert.equal((await a.request('/api/session'))[1].authenticated,true);
assert.equal((await a.request('/api/auth/reset-password','POST',{email:'ava@example.test'}))[0],200);assert.equal(resetEmails,1);
assert.equal(oauthCalls,1);
console.log('Firebase contract tests passed: authenticated sessions, email verification, token refresh, reset/signout, Firestore persistence, profiles, matching, private chat, calls, relay credentials and limits, reviews, vacancies, blocks and deletion. Mock services only.');

// Hybrid Firebase Authentication + D1: real local SQLite persistence, mocked Google Auth.
const sql=new DatabaseSync(':memory:');
for(const f of fs.readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(fs.readFileSync('drizzle/'+f,'utf8'));
const DB={prepare(query){const stmt=sql.prepare(query);return{bind(...args){return{first:async()=>stmt.get(...args)||null,all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)}}}},async batch(ops){return Promise.all(ops.map(o=>o.run()))}};
const hybrid={ROOMISTRY_BACKEND:'firebase-d1',FIREBASE_PROJECT_ID:env.FIREBASE_PROJECT_ID,FIREBASE_WEB_API_KEY:env.FIREBASE_WEB_API_KEY,DB};
const e1=new Client(),e2=new Client();
async function platformReq(path,uid,method='GET',body,override={DB}){
 const r=await worker.fetch(new Request('https://roomistry.test'+path,{method,headers:{origin:'https://roomistry.test','oai-authenticated-user-id':uid,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),override);
 return [r.status,await r.json()];
}
const sess=(await e1.request('/api/session','GET',undefined,hybrid))[1];assert.equal(sess.backend,'firebase');assert.equal(sess.storage,'d1');assert.equal(sess.authConfigured,true);assert.equal(sess.db,true);
assert.equal((await e1.request('/api/session','GET',undefined,{...hybrid,DB:undefined}))[1].db,false);
assert.equal((await e1.request('/api/session','GET',undefined,{...hybrid,FIREBASE_WEB_API_KEY:''}))[1].authConfigured,false);
// Hosted auth headers cannot bypass Firebase email verification.
assert.equal((await platformReq('/api/me','spoofed-platform-user','GET',undefined,hybrid))[0],401);
for(const [client,email,name] of [[e1,'hybrid-one@example.test','One'],[e2,'hybrid-two@example.test','Two']]){
 assert.equal((await client.request('/api/auth/signup','POST',{email,password:'test-password-123'},hybrid))[0],200);
 assert.equal((await client.request('/api/me','POST',p,hybrid))[0],403);
 users.get(email).emailVerified=true;
 assert.equal((await client.request('/api/session','GET',undefined,hybrid))[1].authenticated,true);
 assert.equal((await client.request('/api/me','POST',{...p,name,dob:'2015-01-01'},hybrid))[0],400);
 assert.equal((await client.request('/api/me','POST',{...p,name},hybrid))[0],200);
}
const raw=users.get('hybrid-one@example.test').localId;
assert.equal((await platformReq('/api/me',raw,'POST',{...p,name:'Legacy user'}))[0],200);
assert.equal((await platformReq('/api/vacancies',raw,'POST',vacancy))[0],200);
assert.equal((await platformReq('/api/discover',raw))[1].profiles.length,0);
assert.equal((await e1.request('/api/vacancies','GET',undefined,hybrid))[1].vacancies.length,0);
const r1=(await e1.request('/api/discover','GET',undefined,hybrid))[1].profiles,r2=(await e2.request('/api/discover','GET',undefined,hybrid))[1].profiles;
assert.equal(r1.length,1);assert.equal(r2.length,1);const id2=r1[0].id,id1=r2[0].id;
assert.match(id1,/^fb:[0-9a-f]{64}$/);assert.match(id2,/^fb:[0-9a-f]{64}$/);assert.notEqual(id1,raw);assert.equal(r2[0].name,'One');assert.equal(r2[0].dob,undefined);
assert.equal(sql.prepare('SELECT account_namespace FROM profiles WHERE id=?').get(id1).account_namespace,'firebase:'+env.FIREBASE_PROJECT_ID);
assert.equal((await platformReq('/api/me',id1))[0],401);
assert.equal((await platformReq('/api/swipe',raw,'POST',{target:id1,action:'like'}))[0],404);
assert.equal((await e1.request('/api/swipe','POST',{target:raw,action:'like'},hybrid))[0],404);
assert.equal((await e1.request('/api/reviews?target='+raw,'GET',undefined,hybrid))[0],404);
assert.equal((await e1.request('/api/block','POST',{target:raw},hybrid))[0],400);
assert.equal((await e1.request('/api/report','POST',{target:raw,reason:'Test'},hybrid))[0],400);
assert.equal((await e1.request('/api/messages','POST',{target:id2,body:'Not yet matched'},hybrid))[0],403);
assert.equal((await e1.request('/api/swipe','POST',{target:id2,action:'like'},hybrid))[1].matched,false);
assert.equal((await e2.request('/api/swipe','POST',{target:id1,action:'like'},hybrid))[1].matched,true);
assert.equal((await e1.request('/api/matches','GET',undefined,hybrid))[1].matches[0].id,id2);
assert.equal((await e1.request('/api/messages','POST',{target:id2,body:'Hello hybrid'},hybrid))[0],200);
assert.equal((await e2.request('/api/messages?target='+id1,'GET',undefined,hybrid))[1].messages[0].body,'Hello hybrid');
assert.equal((await e1.request('/api/call/ice','POST',{target:id2},hybrid))[0],200);
const hcall=(await e1.request('/api/call','POST',{target:id2,description:{type:'offer',sdp:'mock hybrid'},voice:true},hybrid))[1].id;
assert.ok(hcall);assert.equal((await e2.request('/api/call?target='+id1,'GET',undefined,hybrid))[1].call.incoming,true);
assert.equal((await e2.request('/api/call','POST',{target:id1,id:hcall,description:{type:'answer',sdp:'mock answer'}},hybrid))[0],200);
assert.equal((await e1.request('/api/call?target='+id2+'&id='+hcall,'DELETE',undefined,hybrid))[0],200);
for(const [client,target] of [[e1,id2],[e2,id1]]){assert.equal((await client.request('/api/household','POST',{target,status:'living'},hybrid))[0],200);assert.equal((await client.request('/api/household','POST',{target,status:'ended'},hybrid))[0],200);}
assert.equal((await e1.request('/api/reviews','POST',{target:id2,ratings,body:'Good flatmate'},hybrid))[0],200);
assert.equal((await e2.request('/api/reviews','POST',{target:id1,ratings,body:'Good flatmate'},hybrid))[0],200);
assert.equal((await e1.request('/api/reviews?target='+id1,'GET',undefined,hybrid))[1].reviews.length,1);
assert.equal((await e1.request('/api/vacancies','POST',vacancy,hybrid))[0],200);
assert.equal((await e2.request('/api/vacancies','GET',undefined,hybrid))[1].vacancies.length,1);
assert.equal((await platformReq('/api/vacancies',raw))[1].vacancies.length,1);
assert.equal((await e1.request('/api/homes','POST',{title:'Private hybrid home',url:'https://example.test/listing',rent:16000,notes:'Test'},hybrid))[0],200);
assert.equal((await e2.request('/api/homes','GET',undefined,hybrid))[1].homes.length,0);
const hybridKyc={...hybrid,DIDIT_ENABLE:'true',DIDIT_MODE:'live',DIDIT_API_KEY:'mock-provider',DIDIT_WEBHOOK_SECRET:'mock-provider-webhook-secret',DIDIT_WORKFLOW_PASSPORT:'mock-workflow',ROOMISTRY_VERIFICATION_SECRET:'mock-fingerprint-secret-at-least-32-characters'};
assert.equal((await e1.request('/api/verification/start','POST',kycForm,hybridKyc))[0],200);
assert.equal((await e1.request('/api/verification/refresh','POST',{},hybridKyc))[1].verification.verified,false);
const event=JSON.stringify({...Array.from(kycSessions.values()).at(-1),environment:'live',status:'Approved',webhook_type:'status.updated'});
const signature=createHmac('sha256',hybridKyc.DIDIT_WEBHOOK_SECRET).update(event).digest('hex');
assert.equal((await worker.fetch(new Request('https://roomistry.test/api/webhooks/didit',{method:'POST',body:event,headers:{'x-signature':signature,'x-timestamp':String(Math.floor(Date.now()/1000))}}),hybridKyc)).status,200);
assert.equal((await e1.request('/api/verification/refresh','POST',{},hybridKyc))[1].verification.verified,true);
assert.equal((await e1.request('/api/block','POST',{target:id2},hybrid))[0],200);
assert.equal((await e2.request('/api/messages?target='+id1,'GET',undefined,hybrid))[0],403);
assert.equal((await e1.request('/api/auth/signout','POST',{},hybrid))[0],200);
assert.equal((await e1.request('/api/me','GET',undefined,hybrid))[0],401);
assert.equal((await e1.request('/api/auth/signin','POST',{email:'hybrid-one@example.test',password:'test-password-123'},hybrid))[0],200);
assert.equal((await e1.request('/api/me','GET',undefined,hybrid))[1].profile.name,'One');
assert.equal((await e1.request('/api/session','GET',undefined,{...hybrid,FIREBASE_PROJECT_ID:'wrong-project'}))[1].authenticated,false);
// Reauthenticate after the intentionally wrong-project configuration cleared cookies.
assert.equal((await e1.request('/api/auth/signin','POST',{email:'hybrid-one@example.test',password:'test-password-123'},hybrid))[0],200);
assert.equal((await e1.request('/api/me','DELETE',undefined,hybrid))[0],200);
assert.equal((await e1.request('/api/me','GET',undefined,hybrid))[1].profile,null);
assert.equal((await platformReq('/api/me',raw))[1].profile.name,'Legacy user');
assert.equal(oauthCalls,1,'Hybrid mode does not request a service-account OAuth token');
console.log('Hybrid Firebase Auth + D1 tests passed: no service key required, email and age gates, scoped opaque IDs, legacy namespace isolation, persistence, matching, messages, call signaling, reviews, vacancies, private homes, signed verification, blocking, account access and safe deletion.');
