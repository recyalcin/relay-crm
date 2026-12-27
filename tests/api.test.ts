import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { Snapshot } from '../server/domain.ts';
import { createApp } from '../server/index.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

let server:Server, base:string;
before(async()=>{server=createApp().listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const a=server.address();assert(a&&typeof a==='object');base='http://127.0.0.1:'+a.port;});
after(async()=>{await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));});
async function workspace(){
  const r=await fetch(base+'/api/state');assert.equal(r.status,200);
  const cookie=r.headers.get('set-cookie')!.split(';')[0];
  const initial=await r.json() as Snapshot;
  const get=async()=>await (await fetch(base+'/api/state',{headers:{cookie}})).json() as Snapshot;
  const post=async(path:string,data:unknown,origin=base)=>fetch(base+path,{method:'POST',headers:{cookie,'content-type':'application/json',origin},body:JSON.stringify(data)});
  const client=new Client({name:'relay-test',version:'1.0.0'});
  await client.connect(new StreamableHTTPClientTransport(new URL(base+'/api/mcp'),{requestInit:{headers:{cookie,origin:base}}}));
  return {initial,cookie,get,post,client};
}
test('MCP tool discovery and read-only queries do not modify the workspace',async()=>{
  const w=await workspace();
  try{
    const {tools}=await w.client.listTools();
    assert.equal(tools.length,6);
    for(const name of ['list_contacts','get_pipeline','list_tasks']) assert.equal(tools.find(t=>t.name===name)?.annotations?.readOnlyHint,true);
    for(const name of ['move_deal','create_task','complete_task']) assert.equal(tools.find(t=>t.name===name)?.annotations?.readOnlyHint,false);
    const output=await w.client.callTool({name:'list_contacts',arguments:{query:'Juniper'}});
    assert.match(JSON.stringify(output),/Amara Chen/);
    const pipeline=await w.client.callTool({name:'get_pipeline',arguments:{}});
    assert.match(JSON.stringify(pipeline),/Cedar & Co/);
    const tasks=await w.client.callTool({name:'list_tasks',arguments:{}});
    assert.match(JSON.stringify(tasks),/Follow up on proposal/);
    assert.deepEqual(await w.get(),w.initial);
  }finally{await w.client.close();}
});
test('MCP mutations update live workspace, audit trail, and remain isolated',async()=>{
  const w=await workspace(), other=await workspace();
  try{
    const moved=await w.client.callTool({name:'move_deal',arguments:{dealId:'d4',stage:'Won'}});
    assert(!moved.isError);
    const created=await w.client.callTool({name:'create_task',arguments:{contactId:'c3',title:'Call Juniper',due:'2027-01-04'}});
    assert(!created.isError);
    const task=(await w.get()).tasks.find(t=>t.title==='Call Juniper');assert(task);
    const completed=await w.client.callTool({name:'complete_task',arguments:{taskId:task.id}});assert(!completed.isError);
    const state=await w.get();
    assert.equal(state.deals.find(d=>d.id==='d4')?.stage,'Won');
    assert.equal(state.tasks.find(t=>t.id===task.id)?.completed,true);
    assert.equal(state.revision,3);assert(state.activity.slice(0,3).every(a=>a.source==='AI'));
    assert.deepEqual(await other.get(),other.initial);
  }finally{await w.client.close();await other.client.close();}
});
test('invalid inputs, missing resources, session cookies and foreign origins are rejected',async()=>{
  const w=await workspace();
  try{
    const badStage=await w.client.callTool({name:'move_deal',arguments:{dealId:'d4',stage:'Invalid'}});
    assert(badStage.isError);
    const missing=await w.client.callTool({name:'move_deal',arguments:{dealId:'missing',stage:'Won'}});
    assert(missing.isError);
    const invalidDate=await w.client.callTool({name:'create_task',arguments:{contactId:'c3',title:'Bad date',due:'2027-02-30'}});
    assert(invalidDate.isError);
    const foreign=await w.post('/api/deals/move',{dealId:'d4',stage:'Won'},'https://foreign.example');assert.equal(foreign.status,403);
    const direct=await w.post('/api/deals/move',{dealId:'d4',stage:'Invalid'});assert.equal(direct.status,400);
    const anon=await fetch(base+'/api/mcp',{method:'POST',headers:{'content-type':'application/json','accept':'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})});assert.equal(anon.status,401);
    assert.deepEqual(await w.get(),w.initial);
  }finally{await w.client.close();}
});
test('idempotent operation key, conflicting reuse, duplicate task and repeated stage changes',async()=>{
  const w=await workspace();
  try{
    const args={contactId:'c3',title:'Call Juniper',due:'2027-01-04'};
    const meta={'app.tensorpass/idempotencyKey':'operation-1'};
    const a=await w.client.callTool({name:'create_task',arguments:args,_meta:meta});assert(!a.isError);
    const b=await w.client.callTool({name:'create_task',arguments:args,_meta:meta});assert.deepEqual(a,b);
    const conflict=await w.client.callTool({name:'create_task',arguments:{...args,title:'Another task'},_meta:meta});assert(conflict.isError);
    const duplicate=await w.client.callTool({name:'create_task',arguments:args});assert.deepEqual(a,duplicate);
    assert.equal((await w.get()).revision,1);
    const manual=await w.post('/api/deals/move',{dealId:'d4',stage:'Won'});assert.equal(manual.status,200);
    await w.post('/api/deals/move',{dealId:'d4',stage:'Won'});
    const state=await w.get();assert.equal(state.revision,2);assert.equal(state.activity[0].source,'User');
  }finally{await w.client.close();}
});
