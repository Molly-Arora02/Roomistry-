// Development-only synthetic account fixture. Never included in the Worker output.
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';
let database,db;
const users={a:'rtc-qa-alpha',b:'rtc-qa-beta'};
function fixture(){
 database?.close();database=new DatabaseSync(':memory:');
 for(const file of fs.readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())database.exec(fs.readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 db={prepare(q){const statement=database.prepare(q);return {bind(...args){return {first:async()=>statement.get(...args)||null,all:async()=>({results:statement.all(...args)}),run:async()=>statement.run(...args)}}}},async batch(ops){return database.exec('BEGIN'),await (async()=>{try{const result=await Promise.all(ops.map(x=>x.run()));database.exec('COMMIT');return result;}catch(e){database.exec('ROLLBACK');throw e;}})()}};
}
const exampleProfile={name:'Synthetic QA account',dob:'2000-01-01',city:'New Delhi',area:'Saket',occupation:'Test data',status:'Looking together',min:10000,max:18000,move:'2027-01-01',bio:'Fictional automated browser test.',interests:'Books and music',discoverable:true,consent:true,habits:{sleep:'Early bird',clean:'Very tidy',food:'Vegetarian',pets:'Love pets',social:'Balanced',guests:'With advance notice',party:'Occasional gatherings',smoke:'Non-smoker',drink:'Occasionally',work:'Hybrid',chores:'Shared schedule',conflict:'Talk it through',kitchen:'Separate groceries',noise:'Quiet home',payment:'Always pay on time',bills:'Split equally'},prefs:{},strict:{}};
async function send(origin,peer,path,method='GET',body){
 const res=await worker.fetch(new Request(origin+path,{method,headers:{origin,'oai-authenticated-user-id':users[peer],...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),{DB:db});
 return res;
}
export async function rtcPreview(request){
 const url=new URL(request.url),path=url.pathname;
 if(path==='/__qa/rtc'&&request.method==='GET')return new Response(fs.readFileSync(new URL('./rtc-smoke.html',import.meta.url),'utf8'),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
 if(path==='/__qa/rtc/reset'&&request.method==='POST'){
  fixture();for(const peer of ['a','b']){const response=await send(url.origin,peer,'/api/me','POST',{...exampleProfile,name:'Fictional QA '+peer.toUpperCase()});if(!response.ok)return Response.json({error:'Synthetic profile setup failed'}, {status:500});}
  for(const peer of ['a','b']){const response=await send(url.origin,peer,'/api/swipe','POST',{target:users[peer==='a'?'b':'a'],action:'like'});if(!response.ok)return Response.json({error:'Synthetic match setup failed'},{status:500});}
  return Response.json({users});
 }
 const match=path.match(/^\/__qa\/rtc\/(a|b)(\/api\/call(?:\/ice)?)$/);
 if(!match)return new Response('Not Found',{status:404});
 if(!db)return Response.json({error:'Start the synthetic test first.'},{status:409});
 const req=new Request(url.origin+match[2]+url.search,{method:request.method,headers:{origin:url.origin,'oai-authenticated-user-id':users[match[1]],'content-type':'application/json'},body:['GET','HEAD'].includes(request.method)?undefined:await request.text()});
 return worker.fetch(req,{DB:db});
}
