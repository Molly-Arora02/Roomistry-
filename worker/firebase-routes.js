/* Firestore domain endpoints. All authorization and profile visibility checks
 * remain on the same-origin Worker; client direct writes are denied by rules. */
async function fbRow(db,t,...key){return (await db.get(t,...key))?.data||null;}
async function fbRows(db,t,filters=[],limit=0,order=null){return (await db.query(t,filters,limit,order)).map(r=>r.data);}
async function fbBlocked(db,a,b){if(!a||!b||a===b)return true;return (await db.batchGet('blocks',[[a,b],[b,a]])).size>0;}
async function fbMutual(db,a,b){
 if(!a||!b||a===b)return false;
 const [swipes,blocked,profiles]=await Promise.all([db.batchGet('swipes',[[a,b],[b,a]]),fbBlocked(db,a,b),db.batchGet('profiles',[[a],[b]])]);
 return !blocked&&profiles.size===2&&swipes.size===2&&[...swipes.values()].every(x=>x.action==='like');
}
async function fbProfiles(db,rows){
 const checks=await db.batchGet('identity_verifications',rows.map(r=>[r.id]));
 return rows.map(row=>publicProfile({...row,data:JSON.stringify(row.data),identity_verified:publicVerification(checks.get(db.name('identity_verifications',row.id))).verified?1:0}));
}
async function fbActorRows(db,t,uid,other='target',field='actor'){
 const [a,b]=await Promise.all([db.query(t,[[field,uid]]),db.query(t,[[other,uid]])]);
 return [...new Map([...a,...b].map(r=>[r.name,r])).values()];
}
async function firestoreRoute(req,env,uid,db){
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==='/api/verification'&&method==='GET')return json({verification:await ownVerification(db,uid),config:providerSettings(env)});
 if(path==='/api/verification/start'&&method==='POST')return await startVerification(req,env,uid,db);
 if(path==='/api/verification/refresh'&&method==='POST')return await refreshVerification(env,uid,db);
 const me=await db.get('profiles',uid);
 if(path==='/api/me'&&method==='GET')return json({profile:me?{...me.data.data,identityVerified:(await ownVerification(db,uid)).verified}:null});
 if(path==='/api/me'&&method==='POST'){
  const p=validateProfile(await req.json()),old=await db.get('identity_verifications',uid),writes=[];
  if(old){
   const r=old.data,conf=providerSettings(env),correct=conf.enabled?await fingerprint(env,uid,p.dob)===r.dob_fingerprint:!!me&&me.data.data.dob===p.dob;
   if(!correct)writes.push(db.write('identity_verifications',[uid],{...r,status:'needs_review',updated_at:fbTimestamp()},old));
  }
  writes.push(db.write('profiles',[uid],{id:uid,data:p,discoverable:p.discoverable,updated_at:fbTimestamp()},me));
  await db.commit(writes);return json({profile:{...p,identityVerified:(await ownVerification(db,uid)).verified}});
 }
 if(path==='/api/me'&&method==='DELETE'){
  // Remove visibility first, then user-specific data and references. A retry
  // is safe even if a large cleanup partially succeeded.
  await db.delete('profiles',uid);
  const collections=await Promise.all([
   fbActorRows(db,'swipes',uid),fbActorRows(db,'messages',uid,'recipient','sender'),
   fbActorRows(db,'calls',uid,'callee','caller'),fbActorRows(db,'household',uid),
   fbActorRows(db,'reviews',uid),db.query('vacancies',[['owner',uid]]),
   fbActorRows(db,'blocks',uid),db.query('reports',[['actor',uid]]),db.query('saved_homes',[['owner',uid]])
  ]);
  await db.commit([...collections.flat().map(r=>({delete:r.name})),db.remove('identity_verifications',uid),db.remove('turn_grants',uid)]);return json({ok:true});
 }
 if(!me)return fail('Complete your 18+ profile first.',403);
 if(path==='/api/discover'&&method==='GET'){
  const [profiles,swipes,blocks]=await Promise.all([fbRows(db,'profiles',[['discoverable',true]],500),fbRows(db,'swipes',[['actor',uid]]),fbActorRows(db,'blocks',uid)]);
  const hidden=new Set([uid,...swipes.map(r=>r.target),...blocks.map(r=>r.data.actor===uid?r.data.target:r.data.actor)]);
  return json({profiles:await fbProfiles(db,profiles.filter(r=>!hidden.has(r.id)).slice(0,100))});
 }
 if(path==='/api/swipe'&&method==='POST'){
  const b=await req.json(),target=clean(b.target,200);
  if(!target||target===uid||!['like','pass'].includes(b.action))return fail('Invalid swipe.');
  const [p,blocked]=await Promise.all([fbRow(db,'profiles',target),fbBlocked(db,uid,target)]);
  if(!p?.discoverable||blocked)return fail('Profile is not available.',404);
  await db.put('swipes',[uid,target],{actor:uid,target,action:b.action,created_at:fbTimestamp()});
  return json({matched:await fbMutual(db,uid,target)});
 }
 if(path==='/api/matches'&&method==='GET'){
  const [out,inc,blocked]=await Promise.all([fbRows(db,'swipes',[['actor',uid]]),fbRows(db,'swipes',[['target',uid]]),fbActorRows(db,'blocks',uid)]);
  const incoming=new Set(inc.filter(r=>r.action==='like').map(r=>r.actor)),hidden=new Set(blocked.map(r=>r.data.actor===uid?r.data.target:r.data.actor));
  const ids=out.filter(r=>r.action==='like'&&incoming.has(r.target)&&!hidden.has(r.target)).map(r=>[r.target]);
  const rows=[...(await db.batchGet('profiles',ids)).values()];return json({matches:await fbProfiles(db,rows)});
 }
 if(path==='/api/messages'&&['GET','POST'].includes(method)){
  const b=method==='POST'?await req.json():{},target=clean(method==='GET'?url.searchParams.get('target'):b.target,200);
  if(!await fbMutual(db,uid,target))return fail('Mutual match required.',403);
  const pair=fbPair(uid,target);
  if(method==='GET'){const rows=await fbRows(db,'messages',[['pair',pair]],100,['created_at','DESCENDING']);return json({messages:rows.reverse().map(m=>({id:m.id,own:m.sender===uid,body:m.body,time:m.created_at}))});}
  const body=clean(b.body,1000);if(!body)return fail('Message is empty.');
  const id=crypto.randomUUID();await db.put('messages',[id],{id,pair,sender:uid,recipient:target,body,created_at:fbTimestamp()},null);return json({ok:true});
 }
 if(path==='/api/call/ice'&&method==='POST'){const b=await req.json(),target=clean(b.target,200);if(!await fbMutual(db,uid,target))return fail('Mutual match required.',403);return await iceCredentials(env,db,uid);}
 if(path==='/api/call'&&['GET','POST','DELETE'].includes(method)){
  const b=method==='POST'?await req.json():{},target=clean(method==='POST'?b.target:url.searchParams.get('target'),200);
  if(!target||target===uid)return fail('Invalid target.');
  const key=[fbPair(uid,target)],prior=await db.get('calls',...key);
  if(method==='DELETE'){
   const callId=clean(url.searchParams.get('id'),200);
   if(prior&&callId&&prior.data.id===callId)await db.commit([{delete:prior.name,currentDocument:{updateTime:prior.updateTime}}]);return json({ok:true});
  }
  if(!await fbMutual(db,uid,target))return fail('Mutual match required.',403);
  const call=prior?.data,valid=call&&Date.now()-Date.parse(call.created_at)<30*60*1000;
  if(method==='GET')return json({call:valid?{id:call.id,incoming:call.callee===uid,voice:!!call.voice,offer:call.offer,answer:call.answer||null}:null});
  if(!validCallDescription(b.description))return fail('Invalid call description.');const desc={type:b.description.type,sdp:b.description.sdp};
  if(desc.type==='offer'){
   if(valid)return fail('A call is already in progress. Open the existing invitation.',409);
   const id=crypto.randomUUID();await db.put('calls',key,{id,caller:uid,callee:target,offer:desc,answer:null,voice:!!b.voice,created_at:fbTimestamp()},prior);
   return json({id});
  }
  if(!valid||call.answer||call.caller!==target||call.callee!==uid||call.id!==b.id)return fail('Call no longer available.',404);
  await db.put('calls',key,{...call,answer:desc},prior);return json({ok:true});
 }
 if(path==='/api/household'&&['GET','POST'].includes(method)){
  const b=method==='POST'?await req.json():{},target=clean(method==='POST'?b.target:url.searchParams.get('target'),200);
  if(!await fbMutual(db,uid,target))return fail('Mutual match required.',403);
  const mine=await db.get('household',uid,target),other=await fbRow(db,'household',target,uid);
  if(method==='GET')return json({mine:mine?.data.status||'',other:other?.status||'',verified:myEnded(mine?.data,other)});
  if(!['living','ended'].includes(b.status))return fail('Invalid status.');
  if(b.status==='ended'&&!mine)return fail('Confirm shared living first.');
  if(mine?.data.status==='ended'&&b.status==='living')return fail('This shared-living period has ended. Its status cannot be reset.',409);
  await db.put('household',[uid,target],{actor:uid,target,status:b.status,updated_at:fbTimestamp()},mine);return json({ok:true});
 }
 if(path==='/api/reviews'&&method==='GET'){
  const target=clean(url.searchParams.get('target'),200);if(!target)return fail('Invalid target.');
  const profile=await fbRow(db,'profiles',target);if(!profile||(target!==uid&&(await fbBlocked(db,uid,target)||(!profile.discoverable&&!await fbMutual(db,uid,target)))))return fail('Profile is not available.',404);
  const rows=await fbRows(db,'reviews',[['target',target]]),reciprocal=await db.batchGet('reviews',rows.map(r=>[r.target,r.actor])),blocked=await fbActorRows(db,'blocks',uid);
  const hidden=new Set(blocked.map(r=>r.data.actor===uid?r.data.target:r.data.actor));
  return json({reviews:rows.filter(r=>!hidden.has(r.actor)&&(r.actor===uid||reciprocal.has(db.name('reviews',r.target,r.actor)))).map(r=>({ratings:r.ratings,body:r.body,created_at:r.created_at}))});
 }
 if(path==='/api/reviews'&&method==='POST'){
  const b=await req.json(),target=clean(b.target,200);if(!await fbMutual(db,uid,target))return fail('Mutual match required.',403);
  const pair=await db.batchGet('household',[[uid,target],[target,uid]]);
  if(!myEnded(pair.get(db.name('household',uid,target)),pair.get(db.name('household',target,uid))))return fail('Both matched flatmates must confirm that shared living ended.',403);
  const ratings=validateRatings(b.ratings),body=clean(b.body,800);if(!body)return fail('Describe the experience.');
  await db.put('reviews',[uid,target],{actor:uid,target,ratings,body,created_at:fbTimestamp()});return json({ok:true});
 }
 if(path==='/api/vacancies'&&method==='GET'){
  const [rows,blocks]=await Promise.all([fbRows(db,'vacancies',[],100,['created_at','DESCENDING']),fbActorRows(db,'blocks',uid)]);
  const hidden=new Set(blocks.map(r=>r.data.actor===uid?r.data.target:r.data.actor)),owners=await db.batchGet('profiles',[...new Set(rows.map(r=>r.owner))].map(x=>[x]));
  return json({vacancies:rows.filter(r=>{const p=owners.get(db.name('profiles',r.owner));return p&&!hidden.has(r.owner)&&(r.owner===uid||p.discoverable)}).map(r=>({...r.data,id:r.id,own:r.owner===uid,owner:owners.get(db.name('profiles',r.owner)).data.name}))});
 }
 if(path==='/api/vacancies'&&method==='POST'){
  const data=validateVacancy(await req.json()),id=crypto.randomUUID();
  await db.put('vacancies',[id],{id,owner:uid,data,created_at:fbTimestamp()},null);return json({ok:true});
 }
 if(path==='/api/vacancies'&&method==='DELETE'){
  const id=clean(url.searchParams.get('id'),200),v=await db.get('vacancies',id);
  if(v&&v.data.owner===uid)await db.commit([{delete:v.name,currentDocument:{updateTime:v.updateTime}}]);return json({ok:true});
 }
 if(path==='/api/homes'&&method==='GET'){const rows=await fbRows(db,'saved_homes',[['owner',uid]]);return json({homes:rows.sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,100).map(r=>({...r.data,id:r.id}))});}
 if(path==='/api/homes'&&method==='POST'){const data=validateHome(await req.json()),id=crypto.randomUUID();await db.put('saved_homes',[id],{id,owner:uid,data,created_at:fbTimestamp()},null);return json({ok:true});}
 if(path==='/api/homes'&&method==='DELETE'){const id=clean(url.searchParams.get('id'),200),v=await db.get('saved_homes',id);if(v?.data.owner===uid)await db.commit([{delete:v.name,currentDocument:{updateTime:v.updateTime}}]);return json({ok:true});}
 if(path==='/api/block'&&method==='POST'){
  const b=await req.json(),target=clean(b.target,200);if(!target||target===uid||!await fbRow(db,'profiles',target))return fail('Invalid target.');
  await db.commit([db.write('blocks',[uid,target],{actor:uid,target}),db.remove('calls',fbPair(uid,target))]);return json({ok:true});
 }
 if(path==='/api/report'&&method==='POST'){
  const b=await req.json(),target=clean(b.target,200),reason=clean(b.reason,400);
  if(!target||target===uid||!reason||!await fbRow(db,'profiles',target))return fail('Select a valid profile and reason.');
  const id=crypto.randomUUID();await db.put('reports',[id],{id,actor:uid,target,reason,created_at:fbTimestamp()},null);return json({ok:true});
 }
 return fail('Not found.',404);
}
