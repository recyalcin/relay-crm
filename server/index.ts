import express from 'express';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ZodError } from 'zod';
import { type Session, newSession, DomainError, moveDeal, createTask, completeTask } from './domain.ts';
import { createMcp } from './mcp.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const cookieName='relay_demo';
const ttl=60*60*1000;
export function createApp() {
  const app=express();
  app.disable('x-powered-by');
  const sessions=new Map<string,Session>();
  app.use('/api', (_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.use('/api',(req,res,next)=>{
    const origin=req.get('origin');
    const allowed=process.env.PUBLIC_ORIGIN ?? `${req.protocol}://${req.get('host')}`;
    if(origin && origin!==allowed) {res.status(403).json({error:'Origin not allowed'});return;}
    next();
  });
  app.use('/api',express.json({limit:'16kb'}));
  function session(req:express.Request,res:express.Response,create=false):Session|undefined {
    const key=req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    const previous=key?sessions.get(key):undefined;
    if(previous && Date.now()-previous.touched<ttl) {previous.touched=Date.now();return previous;}
    if(!create){res.status(401).json({error:'Open the demo workspace first'});return;}
    for(const [id,item] of sessions) if(Date.now()-item.touched>=ttl) sessions.delete(id);
    if(sessions.size>=500){res.status(503).json({error:'Demo capacity reached. Try again later.'});return;}
    const id=randomUUID(); const data=newSession(); sessions.set(id,data);
    res.cookie(cookieName,id,{httpOnly:true,sameSite:'strict',secure:process.env.PUBLIC_ORIGIN?.startsWith('https://')??false,maxAge:ttl,path:'/'});
    return data;
  }
  app.get('/api/state',(req,res)=>{const s=session(req,res,true);if(s)res.json(s.state);});
  const mutate=(fn:(s:Session,args:unknown,source:'User')=>unknown):express.RequestHandler=>(req,res)=>{
    const s=session(req,res);if(!s)return;
    try {res.json(fn(s,req.body,'User'));} catch(err){
      if(err instanceof DomainError||err instanceof ZodError){res.status(400).json({error:err.message});return;}
      res.status(500).json({error:'Operation failed'});
    }
  };
  app.post('/api/deals/move',mutate(moveDeal));
  app.post('/api/tasks/create',mutate(createTask));
  app.post('/api/tasks/complete',mutate(completeTask));
  app.all('/api/mcp',async(req,res)=>{
    const s=session(req,res);if(!s)return;
    const mcp=createMcp(s);
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    res.on('close',()=>{void transport.close();void mcp.close();});
    try {await mcp.connect(transport);await transport.handleRequest(req,res,req.body);}
    catch {if(!res.headersSent)res.status(500).json({jsonrpc:'2.0',id:null,error:{code:-32603,message:'Internal error'}});}
  });
  app.use('/api',(_req,res)=>res.status(404).json({error:'Not found'}));
  return app;
}

async function main(){
  const app=createApp();
  if(process.argv.includes('--dev')){
    const {createServer}=await import('vite');
    const vite=await createServer({root,server:{middlewareMode:true},appType:'spa'});
    app.use(vite.middlewares);
  } else {
    app.use(express.static(resolve(root,'dist')));
    app.get(/.*/,(_req,res)=>res.sendFile(resolve(root,'dist/index.html')));
  }
  const port=Number(process.env.PORT??4173);
  app.listen(port,process.env.HOST??'127.0.0.1',()=>console.log(`Relay CRM listening on port ${port}`));
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
