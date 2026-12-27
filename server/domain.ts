import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const stages = ['New', 'Qualified', 'Proposal', 'Won'] as const;
export const stageSchema = z.enum(stages);
export type Stage = typeof stages[number];
export type Contact = { id: string; name: string; company: string; email: string; initials: string; color: string };
export type Deal = { id: string; contactId: string; title: string; value: number; stage: Stage };
export type Task = { id: string; contactId: string; title: string; due: string; completed: boolean };
export type Activity = { id: string; text: string; source: 'AI' | 'User' | 'Demo'; at: string };
export type Snapshot = { contacts: Contact[]; deals: Deal[]; tasks: Task[]; activity: Activity[]; revision: number };
export type Session = { state: Snapshot; touched: number; operations: Map<string, { signature: string; result: unknown }> };
export const moveSchema = z.object({ dealId: z.string().min(1).max(80), stage: stageSchema }).strict();
export const taskSchema = z.object({ contactId: z.string().min(1).max(80), title: z.string().trim().min(3).max(120), due: z.iso.date() }).strict();
export const completeSchema = z.object({ taskId: z.string().min(1).max(80) }).strict();
export const searchSchema = z.object({ query: z.string().trim().max(100).optional() }).strict();

export function newSession(): Session {
  const today = new Date().toISOString().slice(0, 10);
  const contacts: Contact[] = [
    {id:'c1', name:'Maya Patel', company:'Northstar Studio', email:'maya@northstar.example', initials:'MP', color:'indigo'},
    {id:'c2', name:'Leo Rivera', company:'Orbit Works', email:'leo@orbit.example', initials:'LR', color:'teal'},
    {id:'c3', name:'Amara Chen', company:'Juniper Labs', email:'amara@juniper.example', initials:'AC', color:'amber'},
    {id:'c4', name:'Noah Williams', company:'Cedar & Co.', email:'noah@cedar.example', initials:'NW', color:'blue'},
    {id:'c5', name:'Sofia Martin', company:'Fieldwork', email:'sofia@fieldwork.example', initials:'SM', color:'rose'},
    {id:'c6', name:'Eli Brooks', company:'Alto Systems', email:'eli@alto.example', initials:'EB', color:'slate'}
  ];
  return {touched: Date.now(), operations: new Map(), state: {
    contacts,
    deals:[
      {id:'d1',contactId:'c1',title:'Website redesign',value:4800,stage:'New'},
      {id:'d2',contactId:'c2',title:'Operations onboarding',value:3200,stage:'New'},
      {id:'d3',contactId:'c3',title:'Annual platform plan',value:12000,stage:'Qualified'},
      {id:'d4',contactId:'c4',title:'CRM implementation',value:7500,stage:'Proposal'},
      {id:'d5',contactId:'c5',title:'Support package',value:2400,stage:'Qualified'},
      {id:'d6',contactId:'c6',title:'Pilot project',value:5400,stage:'Won'}
    ],
    tasks:[
      {id:'t1',contactId:'c3',title:'Confirm requirements',due:today,completed:false},
      {id:'t2',contactId:'c4',title:'Follow up on proposal',due:today,completed:false},
      {id:'t3',contactId:'c6',title:'Send welcome guide',due:today,completed:true}
    ],
    activity:[{id:randomUUID(),text:'Demo workspace created',source:'Demo',at:new Date().toISOString()}], revision:0
  }};
}

export class DomainError extends Error {}
function record(s: Session, text: string, source: 'AI' | 'User') {
  s.state.activity.unshift({id:randomUUID(),text,source,at:new Date().toISOString()});
  s.state.activity = s.state.activity.slice(0, 40);
  s.state.revision++;
}
function contact(s: Session, id: string) {
  const item = s.state.contacts.find(c => c.id === id);
  if (!item) throw new DomainError('Contact not found');
  return item;
}
export function listContacts(s: Session, input: z.infer<typeof searchSchema>) {
  const q = input.query?.toLowerCase() ?? '';
  return s.state.contacts.filter(c=>[c.name,c.company,c.email].some(v=>v.toLowerCase().includes(q)));
}
export function pipeline(s: Session) {
  return {stages, deals:s.state.deals.map(d=>({...d,contact:contact(s,d.contactId)})),
    totals:stages.map(stage=>({stage,count:s.state.deals.filter(d=>d.stage===stage).length,value:s.state.deals.filter(d=>d.stage===stage).reduce((a,d)=>a+d.value,0)}))};
}
export function listTasks(s: Session) {
  return s.state.tasks.map(t=>({...t,contact:contact(s,t.contactId)}));
}
export function moveDeal(s: Session, raw: unknown, source:'AI'|'User') {
  const {dealId,stage}=moveSchema.parse(raw);
  const d=s.state.deals.find(d=>d.id===dealId);
  if (!d) throw new DomainError('Deal not found');
  if (d.stage!==stage) {
    const previous=d.stage; d.stage=stage;
    record(s, `${contact(s,d.contactId).company}: ${previous} → ${stage}`,source);
  }
  return {...d};
}
export function createTask(s: Session, raw:unknown, source:'AI'|'User') {
  const args=taskSchema.parse(raw);
  const c=contact(s,args.contactId);
  if (s.state.tasks.length>=100) throw new DomainError('Demo task limit reached');
  const existing=s.state.tasks.find(t=>!t.completed && t.contactId===args.contactId && t.title.toLowerCase()===args.title.toLowerCase() && t.due===args.due);
  if(existing) return {...existing};
  const t={id:randomUUID(),...args,completed:false};
  s.state.tasks.push(t); record(s,`Task added for ${c.company}: ${t.title}`,source);
  return {...t};
}
export function completeTask(s: Session,raw:unknown,source:'AI'|'User') {
  const {taskId}=completeSchema.parse(raw);
  const t=s.state.tasks.find(t=>t.id===taskId);
  if(!t) throw new DomainError('Task not found');
  if(!t.completed){t.completed=true;record(s,`Task completed: ${t.title}`,source);}
  return {...t};
}
export function withIdempotency<T>(s:Session, key:unknown, name:string, args:unknown, run:()=>T): T {
  if(key === undefined) return run();
  if(typeof key!=='string'||key.length<1||key.length>256) throw new DomainError('Invalid operation key');
  const signature=JSON.stringify([name,args]);
  const previous=s.operations.get(key);
  if(previous){
    if(previous.signature!==signature) throw new DomainError('Operation key already used for different input');
    return previous.result as T;
  }
  if(s.operations.size>=500) throw new DomainError('Demo operation limit reached');
  const result=run();
  s.operations.set(key,{signature,result});
  return result;
}
