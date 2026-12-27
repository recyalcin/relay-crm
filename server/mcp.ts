import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { type Session, DomainError, searchSchema, moveSchema, taskSchema, completeSchema, listContacts, pipeline, listTasks, moveDeal, createTask, completeTask, withIdempotency } from './domain.ts';

const read = {readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const write = {readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const result = (value:unknown) => ({content:[{type:'text' as const,text:JSON.stringify(value)}]});
function respond(run:()=>unknown) {
  try { return result(run()); }
  catch(e) {
    return {isError:true,content:[{type:'text' as const,text:e instanceof DomainError || e instanceof z.ZodError ? e.message : 'Operation failed'}]};
  }
}
export function createMcp(session:Session) {
  const server=new McpServer({name:'relay-crm',version:'0.1.0'});
  server.registerTool('list_contacts',{title:'Find contacts',description:'Search demo contacts by name, company or email; omit query to list all.',inputSchema:searchSchema.shape,annotations:read}, args=>respond(()=>listContacts(session,args)));
  server.registerTool('get_pipeline',{title:'Read sales pipeline',description:'Get all deals, their IDs, linked contacts, stages and stage totals.',inputSchema:{},annotations:read},()=>respond(()=>pipeline(session)));
  server.registerTool('list_tasks',{title:'Read tasks',description:'List tasks with IDs, contact information, due dates and completion status.',inputSchema:{},annotations:read},()=>respond(()=>listTasks(session)));
  server.registerTool('move_deal',{title:'Move deal',description:'Change a deal stage. Look up the exact deal ID with get_pipeline first. This modifies the demo workspace.',inputSchema:moveSchema.shape,annotations:write},(args,extra)=>respond(()=>withIdempotency(session,extra._meta?.['app.tensorpass/idempotencyKey'],'move_deal',args,()=>moveDeal(session,args,'AI'))));
  server.registerTool('create_task',{title:'Create follow-up task',description:'Create a task for a contact. Find its contact ID first. Due date must be YYYY-MM-DD. Identical open tasks are deduplicated.',inputSchema:taskSchema.shape,annotations:write},(args,extra)=>respond(()=>withIdempotency(session,extra._meta?.['app.tensorpass/idempotencyKey'],'create_task',args,()=>createTask(session,args,'AI'))));
  server.registerTool('complete_task',{title:'Complete task',description:'Complete an existing task using its exact ID from list_tasks.',inputSchema:completeSchema.shape,annotations:write},(args,extra)=>respond(()=>withIdempotency(session,extra._meta?.['app.tensorpass/idempotencyKey'],'complete_task',args,()=>completeTask(session,args,'AI'))));
  return server;
}
