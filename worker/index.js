const json=(payload,status=200)=>new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const fail=(message,status=400)=>json({error:message},status);
const clean=(v,n=100)=>typeof v==='string'?v.trim().slice(0,n):'';
const choices={
 sleep:['Early bird','Night owl','Flexible'],clean:['Very tidy','Generally tidy','Relaxed'],food:['Vegetarian','Non-vegetarian','Vegan','Any'],pets:['Love pets','No pets','Flexible'],social:['Social butterfly','Quiet and independent','Balanced'],guests:['No overnight guests','With advance notice','Flexible'],party:['No parties','Occasional gatherings','Frequent parties'],smoke:['Non-smoker','Smoker','Outside only'],drink:['Never','Occasionally','Often'],work:['Office / college','Work from home','Hybrid'],chores:['Shared schedule','Clean as we go','Flexible'],conflict:['Talk it through','Need space first','Flexible'],kitchen:['Separate groceries','Share groceries','Flexible'],noise:['Quiet home','Moderate noise','Flexible'],payment:['Always pay on time','Need reminders','Flexible'],bills:['Split equally','Track individual usage','Flexible']
};
function ageOf(dob){const d=new Date(dob+'T00:00:00Z');if(typeof dob!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(dob)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==dob)return -1;const now=new Date();let a=now.getUTCFullYear()-d.getUTCFullYear();if(now.getUTCMonth()<d.getUTCMonth()||(now.getUTCMonth()===d.getUTCMonth()&&now.getUTCDate()<d.getUTCDate()))a--;return a}
function validateProfile(p){
 if(!p||typeof p!=='object'||Array.isArray(p))throw new RequestError('Invalid profile.');const age=ageOf(p.dob);if(age<18||age>110)throw Error('You must be 18 or older and provide a valid birth date.');
 const name=clean(p.name,45),city=clean(p.city,60),area=clean(p.area,80),occupation=clean(p.occupation,60),bio=clean(p.bio,1200),interests=clean(p.interests,250);if(!name||!city||!area||!occupation||!bio||!interests)throw Error('Complete all required profile details.');if(p.consent!==true)throw Error('Confirm your adult profile before saving.');if(!['Looking together','Have a room','Relocating'].includes(p.status))throw Error('Choose your housing situation.');
 const min=Number(p.min),max=Number(p.max);if(p.min===''||p.max===''||p.min==null||p.max==null||!Number.isFinite(min)||!Number.isFinite(max)||min<0||max<min||max>1000000)throw Error('Enter a valid monthly rent range.');
 const habits={},prefs={},strict={};for(const [k,opts] of Object.entries(choices)){if(!opts.includes(p.habits?.[k]))throw Error('Complete every lifestyle question.');habits[k]=p.habits[k];prefs[k]=opts.includes(p.prefs?.[k])?p.prefs[k]:'Any preference';strict[k]=Boolean(p.strict?.[k])&&prefs[k]!=='Any preference';}
 if(p.move&&!validDate(p.move))throw new RequestError('Enter a valid move-in date.');
 return {name,age,dob:clean(p.dob,10),city,area,occupation,status:['Looking together','Have a room','Relocating'].includes(p.status)?p.status:'Looking together',min,max,move:clean(p.move,10),bio,interests,dietary:clean(p.dietary,200),currentCity:clean(p.currentCity,60),habits,prefs,strict,discoverable:Boolean(p.discoverable),consent:true};
}
function validDate(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;}

// Optional TURN relay: never expose the long-lived credential to the browser.
const fallbackIce=[{urls:'stun:stun.cloudflare.com:3478'}];
async function claimTurnGrant(db,uid){
 const hour=new Date().toISOString().slice(0,13);
 if(db instanceof Firestore){
  const old=await db.get('turn_grants',uid),attempts=old?.data.hour===hour?old.data.attempts:0;
  if(attempts>=8)return false;
  await db.put('turn_grants',[uid],{user_id:uid,hour,attempts:attempts+1},old);return true;
 }
 const r=await run(db,"INSERT INTO turn_grants(user_id,hour,attempts) VALUES(?,?,1) ON CONFLICT(user_id) DO UPDATE SET attempts=CASE WHEN hour=excluded.hour THEN attempts+1 ELSE 1 END,hour=excluded.hour WHERE hour<>excluded.hour OR attempts<8",uid,hour);
 return (r?.meta?.changes??r?.changes??0)>0;
}
async function iceCredentials(env,db,uid){
 if(env.ROOMISTRY_TURN_ENABLE!=='true')return json({iceServers:fallbackIce,relay:false});
 if(!env.TURN_KEY_ID||!env.TURN_KEY_API_TOKEN)return fail('Call relay is enabled but not configured. Contact support.',503);
 if(!await claimTurnGrant(db,uid))return fail('Call relay request limit reached. Try again next hour.',429);
 const r=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(env.TURN_KEY_ID)+'/credentials/generate-ice-servers',{method:'POST',headers:{authorization:'Bearer '+env.TURN_KEY_API_TOKEN,'content-type':'application/json'},body:JSON.stringify({ttl:3600})});
 if(!r.ok)return fail('The call relay is temporarily unavailable. Try again in a moment.',503);
 const payload=await r.json();if(!Array.isArray(payload.iceServers))return fail('The call relay returned an invalid configuration.',503);
 const iceServers=[];
 for(const item of payload.iceServers){
  if(!item||typeof item!=='object')continue;
  const urls=(Array.isArray(item.urls)?item.urls:[item.urls]).filter(u=>typeof u==='string'&&/^(stun:stun\.cloudflare\.com|turns?:turn\.cloudflare\.com)(:\d{1,5})?(\?transport=(udp|tcp))?$/.test(u));
  if(!urls.length)continue;
  const isTurn=urls.some(u=>u.startsWith('turn'));
  if(isTurn&&(!item.username||!item.credential||typeof item.username!=='string'||typeof item.credential!=='string'))continue;
  iceServers.push({urls,...(isTurn?{username:item.username,credential:item.credential}:{})});
 }
 if(!iceServers.some(x=>x.urls.some(u=>u.startsWith('turn'))))return fail('The call relay returned no TURN server.',503);
 return json({iceServers,relay:true,expiresIn:3600});
}
function validCallDescription(desc){return desc&&typeof desc.sdp==='string'&&desc.sdp.length>0&&desc.sdp.length<=30000&&['offer','answer'].includes(desc.type);}
function validateRatings(input){const ratings={};for(const k of ['Cleanliness','Payments','Communication','Boundaries','Chores']){const n=Number(input?.[k]);if(!Number.isInteger(n)||n<1||n>5)throw new RequestError('Rate every category from 1 to 5.');ratings[k]=n;}return ratings;}
function validateVacancy(b){const data={title:clean(b.title,70),city:clean(b.city,60),area:clean(b.area,80),rent:Number(b.rent),date:clean(b.date,10),notes:clean(b.notes,400)};if(!data.title||!data.city||!data.area||!data.notes||!(b.consent===true||b.consent==='on')||b.rent===''||b.rent==null||!Number.isFinite(data.rent)||data.rent<0||data.rent>1000000||!validDate(data.date))throw new RequestError('Complete every vacancy field with a valid rent and date.');return data;}
function validateHome(b){const title=clean(b.title,100),notes=clean(b.notes,400),rent=Number(b.rent);let url;try{url=new URL(b.url);}catch{throw new RequestError('Enter a valid property listing URL.');}if(!title||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.href.length>1500||b.rent===''||b.rent==null||!Number.isFinite(rent)||rent<0||rent>1000000)throw new RequestError('Enter a title, valid listing URL and rent.');return {title,url:url.href,rent,notes};}
function publicProfile(row){const p=JSON.parse(row.data);const age=ageOf(p.dob);if(age>=18)p.age=age;delete p.dob;delete p.discoverable;delete p.currentCity;delete p.consent;return {...p,id:row.id,demo:false,identityVerified:row.identity_verified===1};}
async function first(db,q,...args){return db.prepare(q).bind(...args).first()}
async function all(db,q,...args){return (await db.prepare(q).bind(...args).all()).results}
async function run(db,q,...args){return db.prepare(q).bind(...args).run()}
async function mutual(db,a,b){if(!a||!b||a===b)return false;return !!await first(db,"SELECT 1 FROM swipes x JOIN swipes y ON y.actor=x.target AND y.target=x.actor WHERE x.actor=? AND x.target=? AND x.action='like' AND y.action='like' AND EXISTS (SELECT 1 FROM profiles a JOIN profiles b ON a.account_namespace=b.account_namespace WHERE a.id=x.actor AND b.id=x.target) AND NOT EXISTS (SELECT 1 FROM blocks WHERE (actor=? AND target=?) OR (actor=? AND target=?))",a,b,a,b,b,a)}
function assets(request,path){if(path==='/welcome-roommates.jpg')return new Response(Uint8Array.from(atob(WELCOME_IMAGE),c=>c.charCodeAt(0)),{headers:{'content-type':'image/jpeg','cache-control':'public,max-age=86400'}});if(path==='/app.css')return new Response(UI_CSS,{headers:{'content-type':'text/css; charset=utf-8'}});if(path==='/rtc.js')return new Response(UI_RTC,{headers:{'content-type':'text/javascript; charset=utf-8'}});if(path==='/app.js')return new Response(UI_JS,{headers:{'content-type':'text/javascript; charset=utf-8'}});if(/^\/portrait-[0-3]\.jpg$/.test(path)){return new Response(Uint8Array.from(atob(PORTRAITS[Number(path[10])]),c=>c.charCodeAt(0)),{headers:{'content-type':'image/jpeg','cache-control':'public,max-age=86400'}})}if(path==='/')return new Response(UI_HTML,{headers:{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",'referrer-policy':'no-referrer','x-content-type-options':'nosniff'}});return null}
// Hosted identity verification. No identity document or provider raw response is persisted.
const VERIFICATION_METHODS={
 aadhaar:{name:'Aadhaar card',workflow:'DIDIT_WORKFLOW_AADHAAR'},
 pan:{name:'PAN card',workflow:'DIDIT_WORKFLOW_PAN'},
 passport:{name:'Passport',workflow:'DIDIT_WORKFLOW_PASSPORT'},
 driving:{name:'Driving licence',workflow:'DIDIT_WORKFLOW_DRIVING'},
 voter:{name:'Voter ID',workflow:'DIDIT_WORKFLOW_VOTER'},
 other:{name:'Other government ID',workflow:'DIDIT_WORKFLOW_OTHER'}
};
const VERIFICATION_ORIGIN='https://verification.didit.me';
function providerSettings(env){const mode=env.DIDIT_MODE==='live'?'live':env.DIDIT_MODE==='sandbox'?'sandbox':'';const ready=env.DIDIT_ENABLE==='true'&&!!mode&&typeof env.DIDIT_API_KEY==='string'&&env.DIDIT_API_KEY.length>0&&typeof env.ROOMISTRY_VERIFICATION_SECRET==='string'&&env.ROOMISTRY_VERIFICATION_SECRET.length>=32&&(mode!=='live'||(typeof env.DIDIT_WEBHOOK_SECRET==='string'&&env.DIDIT_WEBHOOK_SECRET.length>=16));const methods=ready?Object.keys(VERIFICATION_METHODS).filter(k=>typeof env[VERIFICATION_METHODS[k].workflow]==='string'&&env[VERIFICATION_METHODS[k].workflow].length>0):[];return {mode:ready?mode:'',methods,enabled:methods.length>0};}
function publicVerification(row){const verified=row?.status==='verified'&&row?.environment==='live'&&row?.confirmed_environment==='live';return {status:row?.status==='verified'&&!verified?'pending':row?.status||'not_started',method:row?.method||'',environment:row?.environment||'',verified};}
async function fingerprint(env,uid,dob){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.ROOMISTRY_VERIFICATION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);const mac=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(uid+':'+dob));return [...new Uint8Array(mac)].map(x=>x.toString(16).padStart(2,'0')).join('');}
function validHostedURL(value){try{const u=new URL(value);return u.protocol==='https:'&&(u.hostname==='didit.me'||u.hostname.endsWith('.didit.me'));}catch{return false;}}
function approvedFeature(items){return Array.isArray(items)&&items.some(x=>x&&x.status==='Approved');}
function verificationStatus(decision,row,expectedFingerprint){if(decision.session_id!==row.provider_session||decision.vendor_data!==row.reference||decision.workflow_id!==row.workflow_id||decision.session_kind!=='user')return 'needs_review';
 if(decision.status==='Approved'){
  const doc=Array.isArray(decision.id_verifications)&&decision.id_verifications.find(x=>x.status==='Approved'&&typeof x.date_of_birth==='string'&&ageOf(x.date_of_birth)>=18&&ageOf(x.date_of_birth)<=110);
  if(!doc||!approvedFeature(decision.liveness_checks)||!approvedFeature(decision.face_matches)||expectedFingerprint!==row.dob_fingerprint)return 'needs_review';
  if(row.environment==='live'&&row.confirmed_environment!=='live')return row.confirmed_environment==='sandbox'?'needs_review':'pending';
  return row.environment==='live'?'verified':'sandbox_complete';
 }
 if(decision.status==='Declined')return 'declined';
 if(['Expired','Abandoned','Kyc Expired'].includes(decision.status))return 'expired';
 if(decision.status==='In Review')return 'needs_review';
 return 'pending';
}

async function kycGet(db,uid){
 if(db instanceof Firestore){const d=await db.get('identity_verifications',uid);return d?{...d.data,_version:d.updateTime}:null;}
 return first(db,'SELECT * FROM identity_verifications WHERE user_id=?',uid);
}
async function kycClaim(db,uid,old,next){
 if(db instanceof Firestore){await db.put('identity_verifications',[uid],{...next,user_id:uid,provider_session:null,updated_at:fbTimestamp()},old?{updateTime:old._version}:null);return;}
 const {method,environment,workflow_id:workflow,reference:ref,dob_fingerprint:fp,attempt_day:day,attempt_count:count}=next;
 if(old)await run(db,"UPDATE identity_verifications SET method=?,environment=?,status='pending',workflow_id=?,provider_session=NULL,confirmed_environment=NULL,reference=?,dob_fingerprint=?,attempt_day=?,attempt_count=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND reference=? AND status=?",method,environment,workflow,ref,fp,day,count,uid,old.reference,old.status);
 else await run(db,"INSERT OR IGNORE INTO identity_verifications(user_id,method,environment,status,workflow_id,reference,dob_fingerprint,attempt_day,attempt_count) VALUES(?,?,?,'pending',?,?,?,?,?)",uid,method,environment,workflow,ref,fp,day,count);
}
async function kycSet(db,uid,row,fields){
 if(db instanceof Firestore){const prior=await db.get('identity_verifications',uid);if(prior?.data.reference!==row.reference||prior?.data.status!==row.status||(prior?.data.confirmed_environment??null)!==(row.confirmed_environment??null))return false;await db.put('identity_verifications',[uid],{...prior.data,...fields,updated_at:fbTimestamp()},prior);return true;}
 const keys=Object.keys(fields);if(!keys.every(k=>['status','provider_session','confirmed_environment'].includes(k)))throw Error('Invalid update');const result=await run(db,'UPDATE identity_verifications SET '+keys.map(k=>k+'=?').join(',')+',updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND reference=? AND status=? AND confirmed_environment IS ?',...keys.map(k=>fields[k]),uid,row.reference,row.status,row.confirmed_environment??null);return (result?.meta?.changes??result?.changes??0)>0;
}
async function kycProfileDOB(db,uid){if(db instanceof Firestore)return (await db.get('profiles',uid))?.data?.data?.dob||null;const row=await first(db,'SELECT data FROM profiles WHERE id=?',uid);return row?JSON.parse(row.data).dob:null;}

async function startVerification(req,env,uid,db){
 const conf=providerSettings(env);if(!conf.enabled)return fail('Live document verification is not configured. You can continue unverified.',503);
 const b=await req.json();const method=clean(b.method,20),dob=clean(b.dob,10);
 if(!conf.methods.includes(method))return fail('Choose an enabled document type.');
 if(ageOf(dob)<18||ageOf(dob)>110||b.consent!==true)return fail('Confirm your adult profile and identity-verification consent.');
 const workflow=env[VERIFICATION_METHODS[method].workflow],fp=await fingerprint(env,uid,dob),old=await kycGet(db,uid),day=new Date().toISOString().slice(0,10);
 if(publicVerification(old).verified&&old.dob_fingerprint===fp)return json({verification:publicVerification(old)});
 const same=old&&old.environment===conf.mode&&old.workflow_id===workflow&&old.dob_fingerprint===fp&&old.status==='pending';
 if(old?.status==='pending'&&!same&&old.environment===conf.mode)return fail('Finish or refresh the existing verification before changing document type.',409);
 let ref,count;if(same){ref=old.reference;count=old.attempt_count;}else {count=old?.attempt_day===day?old.attempt_count+1:1;if(count>3)return fail('Daily verification attempt limit reached. Try again tomorrow.',429);ref=crypto.randomUUID();}
 // Claim the attempt before the network call; retries share the same reference and idempotency key.
 if(!same){
  await kycClaim(db,uid,old,{method,environment:conf.mode,status:'pending',workflow_id:workflow,reference:ref,dob_fingerprint:fp,attempt_day:day,attempt_count:count});
  const claimed=await kycGet(db,uid);if(claimed?.reference!==ref)return fail('Another verification attempt is already in progress.',409);
 }

 const origin=new URL(req.url).origin;
 const res=await fetch(VERIFICATION_ORIGIN+'/v3/session/',{method:'POST',headers:{'x-api-key':env.DIDIT_API_KEY,'content-type':'application/json','Idempotency-Key':ref},body:JSON.stringify({workflow_id:workflow,vendor_data:ref,callback:origin+'/?kyc=return'})});
 if(!res.ok)return fail('The verification provider is unavailable. Retry later.',502);
 const result=await res.json();
 if(typeof result.session_id!=='string'||result.session_id.length>150||!validHostedURL(result.url)||result.vendor_data!==ref||result.session_kind!=='user')return fail('The verification provider returned an unexpected session.',502);
 const current=await kycGet(db,uid);if(!current||current.reference!==ref||!await kycSet(db,uid,current,{provider_session:result.session_id}))return fail('Verification changed. Refresh your status.',409);
 return json({verification:{status:'pending',method,environment:conf.mode,verified:false},url:result.url});
}
async function refreshVerification(env,uid,db){const conf=providerSettings(env),row=await kycGet(db,uid);
 if(!row)return json({verification:publicVerification(null)});
 if(!conf.enabled||!row.provider_session||row.environment!==conf.mode||!conf.methods.includes(row.method)||env[VERIFICATION_METHODS[row.method].workflow]!==row.workflow_id)return fail('This verification cannot be refreshed until the matching provider configuration is available.',503);
 const res=await fetch(VERIFICATION_ORIGIN+'/v3/session/'+encodeURIComponent(row.provider_session)+'/decision/',{headers:{'x-api-key':env.DIDIT_API_KEY}});
 if(!res.ok)return fail('The verification provider is unavailable. Try again later.',502);
 const result=await res.json();const doc=Array.isArray(result.id_verifications)&&result.id_verifications.find(x=>x.status==='Approved'&&typeof x.date_of_birth==='string'&&ageOf(x.date_of_birth)>=18&&ageOf(x.date_of_birth)<=110);const fp=doc?await fingerprint(env,uid,doc.date_of_birth):'';
 let status=verificationStatus(result,row,fp);const dob=await kycProfileDOB(db,uid);if((status==='verified'||status==='sandbox_complete')&&dob&&await fingerprint(env,uid,dob)!==row.dob_fingerprint)status='needs_review';
 if(!await kycSet(db,uid,row,{status}))return json({verification:await ownVerification(db,uid)});
 return json({verification:publicVerification({...row,status})});
}
async function ownVerification(db,uid){return publicVerification(await kycGet(db,uid));}

// The provider signs the exact body. No document details from the event are retained.
async function diditWebhook(req,env){
 if(req.method!=='POST')return fail('Method not allowed.',405);
 if(!providerSettings(env).enabled||typeof env.DIDIT_WEBHOOK_SECRET!=='string'||env.DIDIT_WEBHOOK_SECRET.length<16)return fail('Webhook is not configured.',503);
 const sig=req.headers.get('x-signature')||'',stamp=req.headers.get('x-timestamp')||'';
 if(!/^[0-9a-f]{64}$/i.test(sig)||!/^\d{10}$/.test(stamp)||Math.abs(Date.now()/1000-Number(stamp))>300)return fail('Invalid webhook signature or timestamp.',401);
 if(Number(req.headers.get('content-length')||0)>1000000)return fail('Request is too large.',413);
 const raw=await req.arrayBuffer();if(raw.byteLength>1000000)return fail('Request is too large.',413);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.DIDIT_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const signature=Uint8Array.from(sig.match(/.{2}/g),h=>parseInt(h,16));
 if(!await crypto.subtle.verify('HMAC',key,signature,raw))return fail('Invalid webhook signature.',401);
 let event;try{event=JSON.parse(new TextDecoder().decode(raw));}catch{return fail('Invalid webhook body.');}
 const session=event?.session_id,ref=event?.vendor_data??event?.decision?.vendor_data;
 if(typeof session!=='string'||typeof ref!=='string'||session.length>150||ref.length>100||!['status.updated','data.updated'].includes(event.webhook_type)||!['live','sandbox'].includes(event.environment))return json({received:true,ignored:true});
 const conf=firebaseConfig(env),db=conf.enabled&&!conf.ready?null:conf.enabled&&conf.storage==='firestore'?new Firestore(conf):env.DB;
 if(!db)return fail('Database unavailable.',503);
 let row;if(db instanceof Firestore){const rows=await db.query('identity_verifications',[['provider_session',session]]);row=rows.find(r=>r.data.reference===ref)?.data;}
 else row=await first(db,'SELECT * FROM identity_verifications WHERE provider_session=? AND reference=?',session,ref);
 if(!row||!row.user_id||event.workflow_id&&event.workflow_id!==row.workflow_id)return json({received:true,ignored:true});
 // The event proves environment only. The decision endpoint must still verify adult DOB, liveness and face match.
 const approved=event.webhook_type==='status.updated'&&event.status==='Approved';
 const confirmed=approved?event.environment:null;
 const nextStatus=row.status==='verified'&&(!approved||confirmed!=='live')?'needs_review':row.status;
 const changed=await kycSet(db,row.user_id,row,{confirmed_environment:confirmed,status:nextStatus});
 return changed?json({received:true}):fail('Verification changed. Retry event.',409);
}

export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname;const asset=assets(req,path);if(asset)return asset;
 if(!path.startsWith('/api/'))return new Response('Not found',{status:404});
 if(path==='/api/webhooks/didit'){try{return await diditWebhook(req,env);}catch(e){return requestFailure(e);}}
 if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)return fail('Invalid origin.',403);
 if(Number(req.headers.get('content-length')||0)>128000)return fail('Request is too large.',413);
 const firebase=firebaseConfig(env);
 if(firebase.enabled){
  let session={cookies:[]};
  try{
   if(!firebase.ready){if(path==='/api/session')return json({authenticated:false,signedIn:false,emailVerified:false,db:false,backend:'firebase',storage:firebase.storage,authConfigured:false,verification:providerSettings(env)});return fail('Firebase is not configured. Contact the site administrator.',503);}
   if(path.startsWith('/api/auth/')){
    if(path==='/api/auth/resend-verification')session=await fbAuthenticate(req,firebase);
    return await firebaseAuthRoute(req,firebase,path,session);
   }
   session=await fbAuthenticate(req,firebase);
   if(path==='/api/session'){const email=session.email||'',at=email.indexOf('@');return fbWithCookies(json({authenticated:!!session.uid&&session.verified,signedIn:!!session.uid,emailVerified:!!session.verified,db:firebase.storage==='d1'?!!env.DB:true,backend:'firebase',storage:firebase.storage,authConfigured:true,emailHint:at>0?email.slice(0,1)+'•••'+email.slice(at):'',verification:providerSettings(env)}),session.cookies);}
   if(!session.uid)return fbWithCookies(fail('Sign in to use real accounts.',401),session.cookies);
   if(!session.verified)return fbWithCookies(fail('Verify your email before continuing.',403),session.cookies);
   if(firebase.storage==='d1'){
    const uid=await hybridAccountId(firebase.project,session.uid);
    return fbWithCookies(await d1Route(req,env,uid,'firebase:'+firebase.project),session.cookies);
   }
   return fbWithCookies(await firestoreRoute(req,env,session.uid,new Firestore(firebase)),session.cookies);
  }catch(e){return fbWithCookies(requestFailure(e),session.cookies);}
 }
 const platformId=req.headers.get('oai-authenticated-user-id');const uid=platformId&&!platformId.startsWith('fb:')?platformId:null;const db=env.DB;
 if(path==='/api/session'){const email=uid?req.headers.get('oai-authenticated-user-email'):null;const pos=email?.indexOf('@')??-1;const emailHint=pos>0?email.slice(0,1)+'•••'+email.slice(pos):'';return json({authenticated:!!uid,signedIn:!!uid,emailVerified:false,db:!!db,backend:'d1',storage:'d1',authConfigured:true,emailHint,verification:providerSettings(env)});}
 if(!uid)return fail('Sign in to use real accounts.',401);
 return d1Route(req,env,uid,'chatgpt');
}};
async function d1Route(req,env,uid,namespace){
 const url=new URL(req.url),path=url.pathname,db=env.DB;
 if(!db)return fail('Database unavailable.',503);
 try{
  if(path==='/api/verification'&&req.method==='GET')return json({verification:await ownVerification(db,uid),config:providerSettings(env)});
  if(path==='/api/verification/start'&&req.method==='POST')return await startVerification(req,env,uid,db);
  if(path==='/api/verification/refresh'&&req.method==='POST')return await refreshVerification(env,uid,db);
  const me=await first(db,'SELECT * FROM profiles WHERE id=? AND account_namespace=?',uid,namespace);
  if(path==='/api/me'&&req.method==='GET')return json({profile:me?{...JSON.parse(me.data),identityVerified:(await ownVerification(db,uid)).verified}:null});
  if(path==='/api/me'&&req.method==='POST'){const p=validateProfile(await req.json());const row=await kycGet(db,uid);
  if(row){const config=providerSettings(env);const sameDob=config.enabled?await fingerprint(env,uid,p.dob)===row.dob_fingerprint:!!me&&JSON.parse(me.data).dob===p.dob;if(!sameDob)await run(db,"UPDATE identity_verifications SET status='needs_review',updated_at=CURRENT_TIMESTAMP WHERE user_id=?",uid);}
  await run(db,'INSERT INTO profiles(id,data,account_namespace) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=CURRENT_TIMESTAMP WHERE profiles.account_namespace=excluded.account_namespace',uid,JSON.stringify(p),namespace);return json({profile:{...p,identityVerified:(await ownVerification(db,uid)).verified}});}
  if(!me&&!(path==='/api/me'&&req.method==='DELETE'))return fail('Complete your 18+ profile first.',403);
  if(path==='/api/discover'&&req.method==='GET'){
   const rows=await all(db,"SELECT p.*,CASE WHEN iv.status='verified' AND iv.environment='live' AND iv.confirmed_environment='live' THEN 1 ELSE 0 END AS identity_verified FROM profiles p LEFT JOIN identity_verifications iv ON iv.user_id=p.id WHERE p.id<>? AND p.account_namespace=? AND json_extract(p.data,'$.discoverable')=1 AND NOT EXISTS (SELECT 1 FROM swipes WHERE actor=? AND target=p.id) AND NOT EXISTS (SELECT 1 FROM blocks WHERE (actor=? AND target=p.id) OR (target=? AND actor=p.id)) LIMIT 100",uid,namespace,uid,uid,uid);return json({profiles:rows.map(publicProfile)});
  }
  if(path==='/api/swipe'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200);if(!target||target===uid||!['like','pass'].includes(b.action))return fail('Invalid swipe.');const person=await first(db,"SELECT id FROM profiles WHERE id=? AND account_namespace=? AND json_extract(data,'$.discoverable')=1 AND NOT EXISTS(SELECT 1 FROM blocks WHERE (actor=? AND target=?) OR (actor=? AND target=?))",target,namespace,uid,target,target,uid);if(!person)return fail('Profile is not available.',404);await run(db,'INSERT INTO swipes(actor,target,action) VALUES(?,?,?) ON CONFLICT(actor,target) DO UPDATE SET action=excluded.action',uid,target,b.action);return json({matched:await mutual(db,uid,target)});}
  if(path==='/api/matches'&&req.method==='GET'){const rows=await all(db,"SELECT p.*,CASE WHEN iv.status='verified' AND iv.environment='live' AND iv.confirmed_environment='live' THEN 1 ELSE 0 END AS identity_verified FROM profiles p LEFT JOIN identity_verifications iv ON iv.user_id=p.id JOIN swipes s ON s.target=p.id AND s.actor=? AND s.action='like' JOIN swipes t ON t.actor=p.id AND t.target=? AND t.action='like' WHERE p.account_namespace=? AND NOT EXISTS (SELECT 1 FROM blocks WHERE (actor=? AND target=p.id) OR (target=? AND actor=p.id))",uid,uid,namespace,uid,uid);return json({matches:rows.map(publicProfile)});}
  if(path==='/api/messages'&&req.method==='GET'){const target=clean(url.searchParams.get('target'),200);if(!await mutual(db,uid,target))return fail('Mutual match required.',403);const rows=await all(db,'SELECT id,sender,body,created_at FROM messages WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?) ORDER BY created_at DESC LIMIT 100',uid,target,target,uid);return json({messages:rows.reverse().map(m=>({id:m.id,own:m.sender===uid,body:m.body,time:m.created_at}))});}
  if(path==='/api/messages'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200),body=clean(b.body,1000);if(!body)return fail('Message is empty.');if(!await mutual(db,uid,target))return fail('Mutual match required.',403);await run(db,'INSERT INTO messages(id,sender,recipient,body) VALUES(?,?,?,?)',crypto.randomUUID(),uid,target,body);return json({ok:true});}
  if(path==='/api/call/ice'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200);if(!await mutual(db,uid,target))return fail('Mutual match required.',403);return await iceCredentials(env,db,uid);}
  if(path==='/api/call'&&req.method==='GET'){const target=clean(url.searchParams.get('target'),200);if(!await mutual(db,uid,target))return fail('Mutual match required.',403);const call=await first(db,"SELECT * FROM calls WHERE ((caller=? AND callee=?) OR (caller=? AND callee=?)) AND created_at>datetime('now','-30 minutes') ORDER BY created_at DESC LIMIT 1",uid,target,target,uid);return json({call:call?{id:call.id,incoming:call.callee===uid,voice:!!call.voice,offer:JSON.parse(call.offer),answer:call.answer?JSON.parse(call.answer):null}:null});}
  if(path==='/api/call'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200);if(!await mutual(db,uid,target))return fail('Mutual match required.',403);if(!validCallDescription(b.description))return fail('Invalid call description.');const desc={type:b.description.type,sdp:b.description.sdp};if(desc.type==='offer'){const active=await first(db,"SELECT id FROM calls WHERE ((caller=? AND callee=?) OR (caller=? AND callee=?)) AND created_at>datetime('now','-30 minutes')",uid,target,target,uid);if(active)return fail('A call is already in progress. Open the existing invitation.',409);await run(db,"DELETE FROM calls WHERE ((caller=? AND callee=?) OR (caller=? AND callee=?)) AND created_at<=datetime('now','-30 minutes')",uid,target,target,uid);const id=crypto.randomUUID();const result=await run(db,"INSERT INTO calls(id,caller,callee,offer,voice) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM calls WHERE ((caller=? AND callee=?) OR (caller=? AND callee=?)) AND created_at>datetime('now','-30 minutes'))",id,uid,target,JSON.stringify(desc),b.voice?1:0,uid,target,target,uid);if((result?.meta?.changes??result?.changes??0)===0)return fail('A call is already in progress.',409);return json({id});}else{const existing=await first(db,"SELECT id FROM calls WHERE id=? AND caller=? AND callee=? AND answer IS NULL AND created_at>datetime('now','-30 minutes')",clean(b.id,200),target,uid);if(!existing)return fail('Call no longer available.',404);const result=await run(db,'UPDATE calls SET answer=? WHERE id=? AND answer IS NULL',JSON.stringify(desc),existing.id);if((result?.meta?.changes??result?.changes??0)===0)return fail('Call already accepted.',409);return json({ok:true});}}
  if(path==='/api/call'&&req.method==='DELETE'){const target=clean(url.searchParams.get('target'),200),id=clean(url.searchParams.get('id'),200);if(id)await run(db,'DELETE FROM calls WHERE id=? AND ((caller=? AND callee=?) OR (caller=? AND callee=?))',id,uid,target,target,uid);return json({ok:true});}
  if(path==='/api/household'&&req.method==='GET'){const target=clean(url.searchParams.get('target'),200);if(!await mutual(db,uid,target))return fail('Mutual match required.',403);const mine=await first(db,'SELECT status FROM household WHERE actor=? AND target=?',uid,target),other=await first(db,'SELECT status FROM household WHERE actor=? AND target=?',target,uid);return json({mine:mine?.status||'',other:other?.status||'',verified:myEnded(mine,other)});}
  if(path==='/api/household'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200);if(!await mutual(db,uid,target))return fail('Mutual match required.',403);if(!['living','ended'].includes(b.status))return fail('Invalid status.');const prior=await first(db,'SELECT status FROM household WHERE actor=? AND target=?',uid,target);if(b.status==='ended'&&!prior)return fail('Confirm shared living first.');if(prior?.status==='ended'&&b.status==='living')return fail('This shared-living period has ended. Its status cannot be reset.',409);await run(db,'INSERT INTO household(actor,target,status) VALUES(?,?,?) ON CONFLICT(actor,target) DO UPDATE SET status=excluded.status,updated_at=CURRENT_TIMESTAMP',uid,target,b.status);return json({ok:true});}
  if(path==='/api/reviews'&&req.method==='GET'){const target=clean(url.searchParams.get('target'),200);if(!target)return fail('Invalid target.');const person=await first(db,"SELECT id,data FROM profiles WHERE id=? AND account_namespace=? AND NOT EXISTS(SELECT 1 FROM blocks WHERE (actor=? AND target=?) OR (actor=? AND target=?))",target,namespace,uid,target,target,uid);if(!person||(target!==uid&&!JSON.parse(person.data).discoverable&&!await mutual(db,uid,target)))return fail('Profile is not available.',404);const rows=await all(db,"SELECT ratings,body,created_at FROM reviews r WHERE target=? AND (actor=? OR EXISTS (SELECT 1 FROM reviews reciprocal WHERE reciprocal.actor=r.target AND reciprocal.target=r.actor)) AND NOT EXISTS(SELECT 1 FROM blocks WHERE (actor=? AND target=r.actor) OR (actor=r.actor AND target=?))",target,uid,uid,uid);return json({reviews:rows.map(r=>({...r,ratings:JSON.parse(r.ratings)}))});}
  if(path==='/api/reviews'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200);const mine=await first(db,'SELECT status FROM household WHERE actor=? AND target=?',uid,target),other=await first(db,'SELECT status FROM household WHERE actor=? AND target=?',target,uid);if(!myEnded(mine,other)||!await mutual(db,uid,target))return fail('Both matched flatmates must confirm that shared living ended.',403);const ratings=validateRatings(b.ratings);const body=clean(b.body,800);if(!body)return fail('Describe the experience.');await run(db,'INSERT INTO reviews(actor,target,ratings,body) VALUES(?,?,?,?) ON CONFLICT(actor,target) DO UPDATE SET ratings=excluded.ratings,body=excluded.body',uid,target,JSON.stringify(ratings),body);return json({ok:true});}
  if(path==='/api/vacancies'&&req.method==='GET'){const rows=await all(db,"SELECT v.*,p.data AS profile FROM vacancies v JOIN profiles p ON p.id=v.owner WHERE p.account_namespace=? AND (p.id=? OR json_extract(p.data,'$.discoverable')=1) AND NOT EXISTS(SELECT 1 FROM blocks WHERE (actor=? AND target=v.owner) OR (actor=v.owner AND target=?)) ORDER BY v.created_at DESC LIMIT 100",namespace,uid,uid,uid);return json({vacancies:rows.map(r=>({...JSON.parse(r.data),id:r.id,own:r.owner===uid,owner:JSON.parse(r.profile).name}))});}
  if(path==='/api/vacancies'&&req.method==='POST'){const b=await req.json();const p=validateVacancy(b);await run(db,'INSERT INTO vacancies(id,owner,data) VALUES(?,?,?)',crypto.randomUUID(),uid,JSON.stringify(p));return json({ok:true});}
  if(path==='/api/vacancies'&&req.method==='DELETE'){await run(db,'DELETE FROM vacancies WHERE id=? AND owner=?',clean(url.searchParams.get('id'),200),uid);return json({ok:true});}
  if(path==='/api/homes'&&req.method==='GET'){const rows=await all(db,'SELECT id,data FROM saved_homes WHERE owner=? ORDER BY created_at DESC LIMIT 100',uid);return json({homes:rows.map(r=>({...JSON.parse(r.data),id:r.id}))});}
  if(path==='/api/homes'&&req.method==='POST'){const p=validateHome(await req.json());await run(db,'INSERT INTO saved_homes(id,owner,data) VALUES(?,?,?)',crypto.randomUUID(),uid,JSON.stringify(p));return json({ok:true});}
  if(path==='/api/homes'&&req.method==='DELETE'){await run(db,'DELETE FROM saved_homes WHERE id=? AND owner=?',clean(url.searchParams.get('id'),200),uid);return json({ok:true});}
  if(path==='/api/block'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200);if(!target||target===uid||!await first(db,'SELECT id FROM profiles WHERE id=? AND account_namespace=?',target,namespace))return fail('Invalid target.');await run(db,'INSERT OR IGNORE INTO blocks(actor,target) VALUES(?,?)',uid,target);await run(db,'DELETE FROM calls WHERE (caller=? AND callee=?) OR (caller=? AND callee=?)',uid,target,target,uid);return json({ok:true});}
  if(path==='/api/report'&&req.method==='POST'){const b=await req.json(),target=clean(b.target,200),reason=clean(b.reason,400);if(!target||target===uid||!reason||!await first(db,'SELECT id FROM profiles WHERE id=? AND account_namespace=?',target,namespace))return fail('Select a valid profile and reason.');await run(db,'INSERT INTO reports(id,actor,target,reason) VALUES(?,?,?,?)',crypto.randomUUID(),uid,target,reason);return json({ok:true});}
  if(path==='/api/me'&&req.method==='DELETE'){await db.batch([db.prepare('DELETE FROM messages WHERE sender=? OR recipient=?').bind(uid,uid),db.prepare('DELETE FROM calls WHERE caller=? OR callee=?').bind(uid,uid),db.prepare('DELETE FROM swipes WHERE actor=? OR target=?').bind(uid,uid),db.prepare('DELETE FROM household WHERE actor=? OR target=?').bind(uid,uid),db.prepare('DELETE FROM reviews WHERE actor=? OR target=?').bind(uid,uid),db.prepare('DELETE FROM vacancies WHERE owner=?').bind(uid),db.prepare('DELETE FROM saved_homes WHERE owner=?').bind(uid),db.prepare('DELETE FROM blocks WHERE actor=? OR target=?').bind(uid,uid),db.prepare('DELETE FROM reports WHERE actor=?').bind(uid),db.prepare('DELETE FROM identity_verifications WHERE user_id=?').bind(uid),db.prepare('DELETE FROM turn_grants WHERE user_id=?').bind(uid),db.prepare('DELETE FROM profiles WHERE id=?').bind(uid)]);return json({ok:true});}
  return fail('Not found.',404);
 }catch(e){return requestFailure(e);}
}
function myEnded(a,b){return a?.status==='ended'&&b?.status==='ended'}

function requestFailure(e){if(e instanceof RequestError)return fail(e.message,e.status);if(e instanceof SyntaxError)return fail('Invalid JSON request.',400);const message=e.message||'';if(/^(You must|Name,|Enter a|Complete|Confirm your|Choose your)/.test(message))return fail(message,400);return fail('Unable to complete request. Please try again.',500);}
