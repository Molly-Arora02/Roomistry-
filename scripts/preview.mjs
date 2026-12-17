import http from 'node:http';
import {pathToFileURL} from 'node:url';
import worker from '../dist/server/index.js';
import {rtcPreview} from './rtc-preview.mjs';
export function startPreview({port=Number(process.env.PORT||3000),host=process.env.HOST||'0.0.0.0',env={}}={}){
 const firebase=env.ROOMISTRY_BACKEND==='firebase';
 if(firebase&&host!=='127.0.0.1'&&host!=='localhost')throw Error('The credential-backed local preview must listen on loopback only.');
 return http.createServer(async (req,res)=>{
  try{
   const chunks=[];for await (const c of req)chunks.push(c);
   const method=req.method||'GET',headers=new Headers(req.headers);
   const url='http://'+(req.headers.host||'localhost:'+port)+req.url;
   const request=new Request(url,{method,headers,body:['GET','HEAD'].includes(method)?undefined:Buffer.concat(chunks)});
   const path=new URL(request.url).pathname;
   const response=!firebase&&path.startsWith('/__qa/rtc')?await rtcPreview(request):await worker.fetch(request,env);
   const out=Object.fromEntries(response.headers);
   const cookies=response.headers.getSetCookie();if(cookies.length)out['set-cookie']=cookies;
   res.writeHead(response.status,out);res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end('Preview request failed.');}
 }).listen(port,host,()=>console.log('Roomistry preview listening on '+host+':'+port));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)startPreview();
