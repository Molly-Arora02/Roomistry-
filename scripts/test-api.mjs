import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';
const sql=new DatabaseSync(':memory:');
for(const f of fs.readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(fs.readFileSync('drizzle/'+f,'utf8'));
const db={prepare(query){const stmt=sql.prepare(query);return{bind(...args){return {first:async()=>stmt.get(...args)||null,all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)}}}},async batch(ops){return Promise.all(ops.map(o=>o.run()))}};
async function req(path,uid,method='GET',body,env={DB:db}){const r=await worker.fetch(new Request('https://roomistry.test'+path,{method,headers:{origin:'https://roomistry.test',...(uid?{'oai-authenticated-user-id':uid}:{}),...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);return [r.status,await r.json()]}
const p={name:'Ava',dob:'2001-01-01',city:'New Delhi',area:'Saket',occupation:'Student',status:'Looking together',min:12000,max:18000,move:'2027-01-01',bio:'Quiet, tidy and loves reading.',interests:'Books, coffee',discoverable:true,consent:true,habits:{sleep:'Early bird',clean:'Very tidy',food:'Vegetarian',pets:'Love pets',social:'Balanced',guests:'With advance notice',party:'Occasional gatherings',smoke:'Non-smoker',drink:'Occasionally',work:'Hybrid',chores:'Shared schedule',conflict:'Talk it through',kitchen:'Separate groceries',noise:'Quiet home',payment:'Always pay on time',bills:'Split equally'},prefs:{},strict:{}};
assert.equal((await req('/api/me',null))[0],401);
assert.equal((await req('/api/me','a','POST',{...p,dob:'2015-01-01'}))[0],400);
assert.equal((await req('/api/me','a','POST',{...p,habits:{}}))[0],400);
assert.equal((await req('/api/me','a','POST',{...p,consent:false}))[0],400);
assert.equal((await req('/api/me','a','POST',p))[0],200);
assert.equal((await req('/api/me','b','POST',{...p,name:'Ravi'}))[0],200);
const d=(await req('/api/discover','a'))[1].profiles;assert.equal(d.length,1);assert.equal(d[0].id,'b');assert.equal(d[0].dob,undefined);
assert.equal((await req('/api/messages','a','POST',{target:'b',body:'No match'}))[0],403);
assert.equal((await req('/api/swipe','a','POST',{target:'b',action:'like'}))[1].matched,false);
assert.equal((await req('/api/swipe','b','POST',{target:'a',action:'like'}))[1].matched,true);
assert.equal((await req('/api/matches','a'))[1].matches.length,1);
assert.equal((await req('/api/messages','a','POST',{target:'b',body:'Hello!'}))[0],200);
assert.equal((await req('/api/messages?target=a','b'))[1].messages[0].body,'Hello!');
// Relay credentials are minted server-side for authorized mutual matches only.
const relayEnv={DB:db,ROOMISTRY_TURN_ENABLE:'true',TURN_KEY_ID:'mock-id',TURN_KEY_API_TOKEN:'mock-long-lived-secret'};
assert.equal((await req('/api/call/ice','a','POST',{target:'unmatched'},relayEnv))[0],403);
assert.equal((await req('/api/call/ice','a','POST',{target:'b'}))[1].relay,false);
assert.equal((await req('/api/call/ice','a','POST',{target:'b'},{DB:db,ROOMISTRY_TURN_ENABLE:'true'}))[0],503);
const originalFetch=globalThis.fetch;let relayRequests=0;
globalThis.fetch=async (url,opts)=>{relayRequests++;assert.equal(url,'https://rtc.live.cloudflare.com/v1/turn/keys/mock-id/credentials/generate-ice-servers');assert.equal(opts.headers.authorization,'Bearer mock-long-lived-secret');assert.equal(JSON.parse(opts.body).ttl,3600);return Response.json({iceServers:[null,{urls:['stun:stun.cloudflare.com:3478']},{urls:['turn:turn.cloudflare.com:3478?transport=udp'],username:'short-user',credential:'short-credential'},{urls:'turn:untrusted.example:3478',username:'bad',credential:'bad'}]});};
for(let i=0;i<8;i++){const [status,ice]=await req('/api/call/ice','a','POST',{target:'b'},relayEnv);assert.equal(status,200);assert.equal(ice.relay,true);assert.equal(ice.iceServers.length,2);assert.equal(ice.iceServers[1].credential,'short-credential');assert.ok(!JSON.stringify(ice).includes('mock-long-lived-secret'));}
assert.equal((await req('/api/call/ice','a','POST',{target:'b'},relayEnv))[0],429);assert.equal(relayRequests,8);globalThis.fetch=originalFetch;
const review={target:'b',ratings:{Cleanliness:5,Payments:4,Communication:5,Boundaries:4,Chores:5},body:'Good shared living.'};
assert.equal((await req('/api/reviews','a','POST',review))[0],403);
for(const [u,t] of [['a','b'],['b','a']]) {assert.equal((await req('/api/household',u,'POST',{target:t,status:'living'}))[0],200);assert.equal((await req('/api/household',u,'POST',{target:t,status:'ended'}))[0],200)}
assert.equal((await req('/api/reviews','a','POST',review))[0],200);
assert.equal((await req('/api/reviews?target=b','b'))[1].reviews.length,0);
assert.equal((await req('/api/reviews','b','POST',{...review,target:'a'}))[0],200);
assert.equal((await req('/api/reviews?target=b','b'))[1].reviews.length,1);
assert.equal((await req('/api/vacancies','a','POST',{title:'Room',city:'Delhi',area:'Saket',rent:15000,date:'2027-01-01',notes:'Sample',consent:true}))[0],200);
assert.equal((await req('/api/vacancies','b'))[1].vacancies.length,1);
assert.equal((await req('/api/call','a','POST',{target:'b',description:{type:'offer',sdp:'fake test sdp'},voice:false}))[0],200);
const call=(await req('/api/call?target=a','b'))[1].call;assert.equal(call.incoming,true);
assert.equal((await req('/api/call','b','POST',{id:call.id,target:'a',description:{type:'answer',sdp:'fake test sdp'}}))[0],200);
assert.equal((await req('/api/homes','a','POST',{title:'Private listing',url:'https://example.test/listing',rent:16000,notes:'Test'}))[0],200);
const h=(await req('/api/homes','a'))[1].homes;assert.equal(h.length,1);assert.equal((await req('/api/homes','b'))[1].homes.length,0);
await req('/api/homes?id='+h[0].id,'b','DELETE');assert.equal((await req('/api/homes','a'))[1].homes.length,1);
assert.equal((await req('/api/homes','a','POST',{title:'Bad',url:'javascript:alert(1)',rent:16000}))[0],400);
assert.equal((await req('/api/block','a','POST',{target:'b'}))[0],200);
assert.equal((await req('/api/swipe','b','POST',{target:'a',action:'like'}))[0],404);
assert.equal((await req('/api/reviews?target=a','b'))[0],404);
assert.equal((await req('/api/vacancies','b'))[1].vacancies.length,0);

assert.equal((await req('/api/messages?target=a','b'))[0],403);
assert.equal((await req('/api/me','a','DELETE'))[0],200);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM saved_homes').get().n,0);
const home=await worker.fetch(new Request('https://roomistry.test/'),{});assert.equal(home.status,200);assert.match(await home.text(),/Roomistry/);
for(let i=0;i<4;i++){const img=await worker.fetch(new Request('https://roomistry.test/portrait-'+i+'.jpg'),{});assert.equal(img.status,200);assert.ok((await img.arrayBuffer()).byteLength>10000)}
console.log('API and migration smoke tests passed: auth, age, discovery, privacy, swipes, messaging, living status, reviews, vacancy, call signaling, credential authorization and limits, blocking, deletion, image routes.');
