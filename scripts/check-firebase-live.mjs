import {readFile} from 'node:fs/promises';
import {createPrivateKey,sign,randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';
import {homedir} from 'node:os';

// Never log a private key, signed assertion, access token, raw response or real user data.
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const fail=message=>{throw Error(message);};
function keyCheck(project,key,account){
 if(!/^[a-z][a-z0-9-]{4,29}$/.test(project)||account?.project_id!==project||account?.type!=='service_account')fail('The credential file is not a service account for the selected Firebase project.');
 if(!/^roomistry-backend(?:-[a-z0-9-]+)?@/.test(account.client_email||'')||!account.client_email.endsWith('@'+project+'.iam.gserviceaccount.com'))fail('Use the dedicated roomistry-backend service account, not the broad Firebase Admin SDK account.');
 if(typeof key!=='string'||!key.trim())fail('The Firebase web API key is missing.');
 if(typeof account.private_key!=='string')fail('The service-account JSON has no private key.');
 try{createPrivateKey(account.private_key);}catch{fail('The service-account private key could not be read.');}
}
export async function checkFirebase({project,key,account},fetcher=fetch,progress=()=>{}){
 keyCheck(project,key,account);progress('PASS: local credential belongs to the selected project and dedicated backend account.');
 const send=async (url,options={})=>{
  try{return await fetcher(url,{...options,signal:AbortSignal.timeout(20000)});}catch{fail('Network request failed or timed out. Check your internet connection and Google API access.');}
 };
 // A deliberately invalid ID token must be rejected: no account is created, read or signed in.
 const auth=await send('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(key),{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({idToken:'roomistry-connection-check-not-a-real-token'})
 });
 let authCode='';try{const body=await auth.json();authCode=String(body.error?.message||'').split(' : ')[0];}catch{}
 if(auth.status!==400||!['INVALID_ID_TOKEN','INVALID_ARGUMENT','MISSING_ID_TOKEN'].includes(authCode))fail('Firebase Auth API check did not return the expected invalid-token response (HTTP '+auth.status+'). Verify the registered web API key and Authentication settings.');
 progress('PASS: Firebase Auth endpoint accepted the web API key and rejected the invalid test token. This is not a real sign-in test.');
 const now=Math.floor(Date.now()/1000);
 const input=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:account.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const assertion=input+'.'+sign('RSA-SHA256',Buffer.from(input),account.private_key).toString('base64url');
 const oauth=await send('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
 let token;try{if(oauth.ok)token=(await oauth.json()).access_token;}catch{}
 if(!token)fail('Service-account OAuth failed (HTTP '+oauth.status+'). Verify the key is active and your system clock is correct.');
 progress('PASS: Google issued a short-lived service-account access token.');
 const base='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/roomistry_connection_checks';
 const id='check-'+randomUUID(),url=base+'/'+id,headers={authorization:'Bearer '+token,'content-type':'application/json'};
 let created=false,updateTime,verificationError;
 try{
  let response=await send(base+'?documentId='+id,{method:'POST',headers,body:JSON.stringify({fields:{purpose:{stringValue:'Roomistry connection check'},marker:{stringValue:id}}})});
  if(!response.ok)fail('Firestore write failed (HTTP '+response.status+'). Confirm Cloud Datastore User on the same project and that Firestore is enabled.');
  created=true;const record=await response.json();updateTime=record.updateTime;
  if(!updateTime||record.fields?.marker?.stringValue!==id)fail('Firestore returned an unexpected test document.');
  response=await send(url,{headers});
  if(!response.ok)fail('Firestore read failed (HTTP '+response.status+').');
  const result=await response.json();
  if(result.fields?.marker?.stringValue!==id||result.updateTime!==updateTime)fail('Firestore test document did not match.');
  progress('PASS: Firestore read/write permissions verified using one synthetic document.');
 }catch(e){verificationError=e;}
 finally{
  if(created&&updateTime){
   try{
    const deleted=await send(url+'?currentDocument.updateTime='+encodeURIComponent(updateTime),{method:'DELETE',headers});
    if(!deleted.ok)fail('Could not remove the synthetic test document (HTTP '+deleted.status+').');
    progress('PASS: synthetic connection-check document removed.');
   }catch{verificationError=Error('Cleanup pending. Remove ONLY roomistry_connection_checks/'+id+' in the Firebase console.');}
  }else if(created){verificationError=Error('Cleanup pending. Remove ONLY roomistry_connection_checks/'+id+' in the Firebase console.');}
 }
 if(verificationError)throw verificationError;
 return {project,account:account.client_email};
}
async function main(){
 const cli=createInterface({input:process.stdin,output:process.stdout});
 try{
  console.log('Roomistry Firebase connection check. A temporary synthetic Firestore document will be created and removed. No real user records are accessed.');
  let file=(process.argv[2]||await cli.question('Path to your dedicated service-account JSON (keep it outside the repo): ')).trim().replace(/^["']|["']$/g,'');
  if(file.startsWith('~/'))file=homedir()+file.slice(1);
  let account;try{account=JSON.parse(await readFile(file,'utf8'));}catch{fail('Cannot read the JSON key file. Check the path and file format.');}
  const project=(await cli.question('Firebase Project ID ['+(account.project_id||'')+']: ')).trim()||account.project_id;
  const key=(process.env.FIREBASE_WEB_API_KEY||await cli.question('Paste the Firebase web API key (from Project settings > General > Web app config, not the private key): ')).trim();
  const result=await checkFirebase({project,key,account},fetch,message=>console.log(message));
  console.log('CONNECTION CHECK PASSED for '+result.project+'. Full email verification and two-user functionality still require testing.');
  if((await cli.question('Start the local Roomistry app with these credentials in memory? [y/N] ')).trim().toLowerCase()==='y'){
   cli.close();
   const {startPreview}=await import('./preview.mjs');
   startPreview({host:'127.0.0.1',port:3000,env:{ROOMISTRY_BACKEND:'firebase',FIREBASE_PROJECT_ID:project,FIREBASE_WEB_API_KEY:key,FIREBASE_CLIENT_EMAIL:account.client_email,FIREBASE_PRIVATE_KEY:account.private_key}});
   console.log('Open http://localhost:3000 in Chrome; use a test email you control. Press Ctrl+C to stop. Credentials have not been written into the project.');
  }
 }catch(e){console.error('CHECK FAILED: '+(e instanceof Error?e.message:'Unexpected connection-check error.'));process.exitCode=1;}finally{cli.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
