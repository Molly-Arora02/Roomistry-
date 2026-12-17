/* Firebase mode uses Firebase Auth REST and server-only Firestore REST.
 * Only the Worker receives service-account credentials. */
const fbEncoder=new TextEncoder();
const fbCache=new Map();
class RequestError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fbError=(m,s=400)=>new RequestError(m,s);
function firebaseConfig(env){
 const project=String(env.FIREBASE_PROJECT_ID||'').trim(),key=String(env.FIREBASE_WEB_API_KEY||'').trim(),email=String(env.FIREBASE_CLIENT_EMAIL||'').trim(),pem=String(env.FIREBASE_PRIVATE_KEY||'').trim().replace(/^["']|["']$/g,'').replace(/\\n/g,'\n').trim();
 const storage=env.ROOMISTRY_BACKEND==='firebase-d1'?'d1':'firestore';
 const enabled=['firebase','firebase-d1'].includes(env.ROOMISTRY_BACKEND);
 const authReady=/^[a-z][a-z0-9-]{4,29}$/.test(project)&&!!key;
 return {enabled,storage,ready:authReady&&(storage==='d1'||(email.endsWith('@'+project+'.iam.gserviceaccount.com')&&pem.includes('-----BEGIN PRIVATE KEY-----'))),project,key,email,pem};
}
const fbB64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const fbJsonB64=v=>fbB64(fbEncoder.encode(JSON.stringify(v)));
const fbDocId=(...parts)=>fbJsonB64(parts);
async function fbToken(c,force=false){
 const cacheKey=c.project+'|'+c.email,prior=fbCache.get(cacheKey);
 if(!force&&prior?.expires>Date.now()+60000)return prior.token;
 const pk=Uint8Array.from(atob(c.pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'')),x=>x.charCodeAt(0));
 const k=await crypto.subtle.importKey('pkcs8',pk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const now=Math.floor(Date.now()/1000);
 const tokenBody=fbJsonB64({alg:'RS256',typ:'JWT'})+'.'+fbJsonB64({iss:c.email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const signature=fbB64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',k,fbEncoder.encode(tokenBody)));
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:tokenBody+'.'+signature})});
 if(!r.ok)throw fbError('Firestore credentials are unavailable. Contact the site administrator.',503);
 const data=await r.json();if(!data.access_token)throw fbError('Firestore credentials are unavailable.',503);
 fbCache.set(cacheKey,{token:data.access_token,expires:Date.now()+Math.min(3600,Number(data.expires_in)||3600)*1000});return data.access_token;
}
function fbVal(v){
 if(v===null||v===undefined)return {nullValue:null};
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='boolean')return {booleanValue:v};
 if(typeof v==='number'){if(!Number.isFinite(v))throw fbError('Invalid numeric value.');return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};}
 if(Array.isArray(v))return {arrayValue:{values:v.map(fbVal)}};
 if(typeof v==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fbVal(x)]))}};
 throw fbError('Invalid data.');
}
function fbDecode(v){
 if(!v||'nullValue'in v)return null;
 for(const k of ['stringValue','booleanValue','doubleValue','timestampValue'])if(k in v)return v[k];
 if('integerValue'in v)return Number(v.integerValue);
 if('arrayValue'in v)return (v.arrayValue.values||[]).map(fbDecode);
 if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,fbDecode(x)]));
 return null;
}
function fbFields(v){return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fbVal(x)]));}
const fbRead=d=>d?{data:Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fbDecode(v)])),name:d.name,updateTime:d.updateTime}:null;
class Firestore {
 constructor(config){this.c=config;this.database='projects/'+config.project+'/databases/(default)';this.root=this.database+'/documents';this.base='https://firestore.googleapis.com/v1/';}
 collection(t){if(!['profiles','swipes','messages','household','reviews','vacancies','blocks','reports','calls','identity_verifications','saved_homes','turn_grants'].includes(t))throw Error('Unknown collection');return 'roomistry_'+t;}
 name(t,...key){return this.root+'/'+this.collection(t)+'/'+fbDocId(...key);}
 async call(path,method='GET',body,missing=false){
  for(let i=0;i<2;i++){
   const token=await fbToken(this.c,i===1);
   const r=await fetch(this.base+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
   if(r.status===401&&i===0)continue;
   if(r.status===404&&missing)return null;
   if(!r.ok){if(r.status===409||r.status===412)throw fbError('This record changed concurrently. Try again.',409);throw fbError('Firestore is temporarily unavailable. Please try again.',503);}
   return r.status===204?null:await r.json();
  }throw fbError('Firestore is temporarily unavailable.',503);
 }
 async get(t,...key){return fbRead(await this.call(this.name(t,...key),'GET',undefined,true));}
 async batchGet(t,keys){
  if(!keys.length)return new Map();const out=new Map();
  for(let i=0;i<keys.length;i+=100){const documents=keys.slice(i,i+100).map(k=>this.name(t,...k));const rows=await this.call(this.root+':batchGet','POST',{documents});for(const row of rows)if(row.found){const d=fbRead(row.found);out.set(d.name,d.data);}}
  return out;
 }
 async query(t,filters=[],limit=0,order=null){
  const q={from:[{collectionId:this.collection(t)}]};
  const conditions=filters.map(([field,value])=>({fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:fbVal(value)}}));
  if(conditions.length===1)q.where=conditions[0];else if(conditions.length)q.where={compositeFilter:{op:'AND',filters:conditions}};
  if(order)q.orderBy=[{field:{fieldPath:order[0]},direction:order[1]}];if(limit)q.limit=limit;
  const rows=await this.call(this.root+':runQuery','POST',{structuredQuery:q});return rows.filter(r=>r.document).map(r=>fbRead(r.document));
 }
 write(t,key,data,prior=undefined){return {update:{name:this.name(t,...key),fields:fbFields(data)},...(prior===null?{currentDocument:{exists:false}}:prior?.updateTime?{currentDocument:{updateTime:prior.updateTime}}:{})};}
 remove(t,...key){return {delete:this.name(t,...key)};}
 async commit(writes){for(let i=0;i<writes.length;i+=400)await this.call(this.root+':commit','POST',{writes:writes.slice(i,i+400)});}
 async put(t,key,data,prior=undefined){await this.commit([this.write(t,key,data,prior)]);}
 async delete(t,...key){await this.commit([this.remove(t,...key)]);}
}
const fbCookieName='__Host-roomistry-fb',fbRefreshName='__Host-roomistry-refresh';
function fbCookies(req){return Object.fromEntries(String(req.headers.get('cookie')||'').split(';').map(x=>x.trim().split(/=(.*)/s).slice(0,2)).filter(x=>x.length===2));}
function fbCookie(name,value,age){return name+'='+encodeURIComponent(value||'')+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Lax';}
function fbSessionCookies(data){return [fbCookie(fbCookieName,data.idToken,Math.min(Number(data.expiresIn)||3600,3600)),fbCookie(fbRefreshName,data.refreshToken,14*86400)];}
function fbClearCookies(){return [fbCookie(fbCookieName,'',0),fbCookie(fbRefreshName,'',0)];}
function fbWithCookies(response,cookies){if(!cookies?.length)return response;const h=new Headers(response.headers);for(const c of cookies)h.append('set-cookie',c);return new Response(response.body,{status:response.status,headers:h});}
async function fbAuthCall(c,method,body){
 const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+method+'?key='+encodeURIComponent(c.key),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok){const raw=String(data.error?.message||'').split(' : ')[0];const err=fbError(raw==='EMAIL_EXISTS'?'An account with this email already exists. Sign in instead.':raw==='TOO_MANY_ATTEMPTS_TRY_LATER'?'Too many attempts. Please try again later.':raw==='WEAK_PASSWORD'?'Choose a stronger password.':raw==='OPERATION_NOT_ALLOWED'?'Email/password sign-in is not enabled in Firebase.':raw==='INVALID_EMAIL'?'Enter a valid email address.':'Unable to authenticate. Check your credentials and try again.',response.status===429?429:response.status>=500?503:400);err.firebaseCode=raw;throw err;}
 return data;
}
function fbReadCookie(c,name){try{return decodeURIComponent(c[name]||'');}catch{return '';}}
async function fbLookup(c,idToken){
 const r=await fbAuthCall(c,'lookup',{idToken}),user=r.users?.[0];
 // Google validates the token first. Also bind its audience, issuer and subject to this configured project.
 let claims;try{const part=idToken.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part),x=>x.charCodeAt(0))));}catch{}
 if(!user?.localId||user.disabled||!user.email||claims?.aud!==c.project||claims?.iss!=='https://securetoken.google.com/'+c.project||claims?.sub!==user.localId)throw fbError('Sign in again.',401);
 return user;
}
async function hybridAccountId(project,uid){
 // Opaque ID separates provider/project namespaces without exposing a Firebase UID to other members.
 const hash=await crypto.subtle.digest('SHA-256',fbEncoder.encode('roomistry:firebase:'+project+':'+uid));
 return 'fb:'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function fbAuthenticate(req,c){
 const cookies=fbCookies(req),id=fbReadCookie(cookies,fbCookieName),refresh=fbReadCookie(cookies,fbRefreshName);
 let token=id;
 if(id){try{const user=await fbLookup(c,id);return {uid:user.localId,email:user.email,verified:user.emailVerified===true,idToken:id,cookies:[]};}catch(e){if(e.status>=500)throw e;}}
 if(!refresh)return {cookies:id?fbClearCookies():[]};
 const r=await fetch('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(c.key),{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refresh})});
 if(r.status>=500)throw fbError('Authentication service is temporarily unavailable.',503);
 if(!r.ok)return {cookies:fbClearCookies()};
 const result=await r.json();token=result.id_token;
 if(!token||!result.refresh_token)return {cookies:fbClearCookies()};
 let user;try{user=await fbLookup(c,token);}catch(e){if(e.status>=500||e.status===429)throw e;return {cookies:fbClearCookies()};}
 return {uid:user.localId,email:user.email,verified:user.emailVerified===true,idToken:token,cookies:fbSessionCookies({idToken:token,refreshToken:result.refresh_token,expiresIn:result.expires_in})};
}
async function firebaseAuthRoute(req,c,path,session){
 if(req.method!=='POST')return fail('Method not allowed.',405);
 if(path==='/api/auth/signout')return fbWithCookies(json({ok:true}),fbClearCookies());
 if(path==='/api/auth/resend-verification'){
  if(!session?.uid)return fail('Sign in first.',401);if(session.verified)return json({ok:true,verified:true});
  await fbAuthCall(c,'sendOobCode',{requestType:'VERIFY_EMAIL',idToken:session.idToken});return fbWithCookies(json({ok:true}),session.cookies);
 }
 const b=await req.json();if(!b||typeof b!=='object'||Array.isArray(b))return fail('Invalid request.');const email=typeof b.email==='string'?b.email.trim().toLowerCase():'',password=typeof b.password==='string'?b.password:'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return fail('Enter a valid email address.');
 if(path==='/api/auth/reset-password'){
  try{await fbAuthCall(c,'sendOobCode',{requestType:'PASSWORD_RESET',email});}catch(e){if(e.status>=500||e.status===429)throw e;}
  return json({ok:true});
 }
 if(!['/api/auth/signup','/api/auth/signin'].includes(path))return fail('Not found.',404);
 const signup=path.endsWith('/signup');if(password.length<(signup?8:1)||password.length>128)return fail(signup?'Use a password of 8–128 characters.':'Enter your password.');
 const result=await fbAuthCall(c,signup?'signUp':'signInWithPassword',{email,password,returnSecureToken:true});
 if(!result.idToken||!result.refreshToken||!result.localId)throw fbError('Authentication is temporarily unavailable.',503);
 const u=await fbLookup(c,result.idToken);let sent=false;
 if(signup&&!u.emailVerified){try{await fbAuthCall(c,'sendOobCode',{requestType:'VERIFY_EMAIL',idToken:result.idToken});sent=true;}catch{}}
 return fbWithCookies(json({authenticated:u.emailVerified===true,signedIn:true,emailVerified:u.emailVerified===true,verificationSent:sent}),fbSessionCookies(result));
}
const fbTimestamp=()=>new Date().toISOString();
const fbPair=(a,b)=>fbDocId(...[a,b].sort());
