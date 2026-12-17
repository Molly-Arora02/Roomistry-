import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {checkFirebase} from './check-firebase-live.mjs';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const project='roomistry-test-project',account={type:'service_account',project_id:project,client_email:'roomistry-backend@'+project+'.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'})};
let written=false,removed=false,id,record;
const mock=async(url,options)=>{
 if(url.startsWith('https://identitytoolkit.googleapis.com/'))return Response.json({error:{message:'INVALID_ID_TOKEN'}},{status:400});
 if(url==='https://oauth2.googleapis.com/token'){assert.equal(options.body.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer');assert.ok(options.body.get('assertion').split('.').length===3);return Response.json({access_token:'mock-short-lived-token'});}
 assert.equal(options.headers.authorization,'Bearer mock-short-lived-token');
 if(options.method==='POST'){id=new URL(url).searchParams.get('documentId');record={...JSON.parse(options.body),updateTime:'2026-12-17T00:00:00Z'};assert.equal(record.fields.marker.stringValue,id);written=true;return Response.json(record);}
 if(options.method==='DELETE'){assert.equal(new URL(url).searchParams.get('currentDocument.updateTime'),record.updateTime);assert.ok(new URL(url).pathname.endsWith('/'+id));removed=true;return new Response(null,{status:204});}
 assert.ok(url.endsWith('/'+id));return Response.json(record);
};
const output=[];assert.deepEqual(await checkFirebase({project,key:'mock-key',account},mock,m=>output.push(m)),{project,account:account.client_email});assert.ok(written&&removed);assert.equal(output.length,5);assert.ok(!output.join(' ').includes('mock-short-lived-token'));
await assert.rejects(()=>checkFirebase({project:'wrong-project',key:'mock-key',account},mock),/not a service account/);
await assert.rejects(()=>checkFirebase({project,key:'mock-key',account:{...account,client_email:'firebase-adminsdk-test@'+project+'.iam.gserviceaccount.com'}},mock),/dedicated/);
let cleanup=false;
await assert.rejects(()=>checkFirebase({project,key:'mock-key',account},async(url,options)=>{if(url.includes('firestore.googleapis.com')&&!options.method)return Response.json({error:'forbidden'},{status:403});if(options.method==='DELETE')cleanup=true;return mock(url,options);}),/Firestore read failed/);
assert.ok(cleanup);
console.log('Local live-connection checker tests passed (mock HTTP; no real keys or accounts).');
