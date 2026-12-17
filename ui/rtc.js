'use strict';
// Common WebRTC implementation used by Roomistry and the local synthetic-media smoke test.
const RoomistryRTC=Object.freeze({
 createPeer(stream,iceServers,onRemote,onState){
  const pc=new RTCPeerConnection({iceServers});
  const remote=new MediaStream();
  pc.addEventListener('track',event=>{
   if(!remote.getTracks().some(t=>t.id===event.track.id))remote.addTrack(event.track);
   onRemote?.(remote,event.track);
  });
  pc.addEventListener('connectionstatechange',()=>onState?.(pc.connectionState));
  for(const track of stream.getTracks())pc.addTrack(track,stream);
  return pc;
 },
 async waitIce(pc,timeout=15000){
  if(pc.iceGatheringState==='complete')return;
  await new Promise(resolve=>{
   let timer;const end=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);resolve();};
   const change=()=>{if(pc.iceGatheringState==='complete'||pc.connectionState==='closed')end();};
   pc.addEventListener('icegatheringstatechange',change);
   timer=setTimeout(end,timeout);
   change();
  });
 },
 hasCandidates(description){return /(?:^|\r?\n)a=candidate:/.test(description?.sdp||'');},
 async offer(pc){await pc.setLocalDescription(await pc.createOffer());await this.waitIce(pc);return pc.localDescription.toJSON();},
 async answer(pc,offer){await pc.setRemoteDescription(offer);await pc.setLocalDescription(await pc.createAnswer());await this.waitIce(pc);return pc.localDescription.toJSON();},
 async acceptAnswer(pc,answer){if(pc.signalingState==='have-local-offer')await pc.setRemoteDescription(answer);}
});
