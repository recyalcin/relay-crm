import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AiConnect,type ToolCall} from '@tensorpass/aiconnect';
import {AiConnectProvider,AiChatInline} from '@tensorpass/aiconnect-react';
import '@tensorpass/aiconnect-react/styles.css';
import type {Snapshot,Stage,Contact} from '../server/domain.ts';
import './style.css';

const client=new AiConnect({siteKey:import.meta.env.VITE_TENSORPASS_SITE_KEY||undefined});
const stages:Stage[]=['New','Qualified','Proposal','Won'];
const stageColors:Record<Stage,string>={New:'#8593a9',Qualified:'#668bf2',Proposal:'#d8a240',Won:'#3aad83'};
const money=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(v);
const system=`You are the assistant for Relay CRM, a fictional sales workspace. Use the supplied MCP tools to retrieve current data, not invented records. Answer concise, actionable questions about the pipeline, contacts and tasks. For requested changes, first look up the exact IDs, clarify ambiguous requests, and call only the requested mutation tool. Mutations are subject to the user's approval prompt. Never claim a change succeeded unless the tool result confirms it. If a user declines, do not retry the same action. For due dates use YYYY-MM-DD and today's date: ${new Date().toISOString().slice(0,10)}. All data is synthetic; do not send email or pretend to take actions outside the supplied tools.`;
const approval={mode:'ask' as const,rules:[{tool:'move_deal',effect:'ask' as const},{tool:'create_task',effect:'ask' as const},{tool:'complete_task',effect:'ask' as const}]};
const suggestions=['Summarize my pipeline','Move Cedar & Co. to Won','Create a follow-up for Juniper Labs tomorrow'];
function Avatar({contact}:{contact:Contact|undefined}){return <span className={'avatar '+(contact?.color??'slate')}>{contact?.initials??'?'}</span>}
function ApprovalSummary({call,state}:{call:ToolCall;state:Snapshot}){
  const args=call.arguments;
  if(call.name==='move_deal'){
    const deal=state.deals.find(d=>d.id===args.dealId);
    const company=state.contacts.find(c=>c.id===deal?.contactId)?.company;
    if(deal)return <div className="approval-summary"><strong>{company} · {deal.title}</strong><span>{deal.stage} → {String(args.stage)}</span></div>;
  }
  if(call.name==='create_task'){
    const contact=state.contacts.find(c=>c.id===args.contactId);
    return <div className="approval-summary"><strong>{String(args.title)}</strong><span>{contact?.name??String(args.contactId)} · Due {String(args.due)}</span></div>;
  }
  if(call.name==='complete_task'){
    const task=state.tasks.find(t=>t.id===args.taskId);
    if(task)return <div className="approval-summary"><strong>{task.title}</strong><span>Mark as complete</span></div>;
  }
  return <pre className="approval-args">{JSON.stringify(args,null,2)}</pre>;
}
function App(){
  const [state,setState]=useState<Snapshot|null>(null);
  const [error,setError]=useState('');
  const [view,setView]=useState<'pipeline'|'contacts'|'tasks'>('pipeline');
  const [query,setQuery]=useState('');
  const [busy,setBusy]=useState(false);
  const [taskForm,setTaskForm]=useState(false);
  const [title,setTitle]=useState('');
  const [contactId,setContactId]=useState('');
  const [due,setDue]=useState(new Date().toISOString().slice(0,10));
  async function refresh(){
    const res=await fetch('/api/state',{cache:'no-store'});
    if(!res.ok)throw new Error('Could not load workspace');
    const next:Snapshot=await res.json();
    setState(previous=>previous&&previous.activity.at(-1)?.id===next.activity.at(-1)?.id&&previous.revision>next.revision?previous:next);
  }
  useEffect(()=>{
    let active=true;
    async function sync(){try{await refresh();}catch(e){if(active)setError((e as Error).message);}}
    void sync();
    const timer=setInterval(()=>void sync(),1200);
    return()=>{active=false;clearInterval(timer);};
  },[]);
  async function mutate(url:string,body:unknown){
    setBusy(true);setError('');
    try{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if(!res.ok){const data=await res.json();throw new Error(data.error??'Operation failed');}
      await refresh();return true;
    }catch(e){setError((e as Error).message);return false;}
    finally{setBusy(false);}
  }
  const findContact=(id:string)=>state?.contacts.find(c=>c.id===id);
  const open=state?.deals.filter(d=>d.stage!=='Won')??[];
  const total=open.reduce((s,d)=>s+d.value,0);
  const won=state?.deals.filter(d=>d.stage==='Won').reduce((s,d)=>s+d.value,0)??0;
  const tasks=state?.tasks.filter(t=>!t.completed)??[];
  const nav=[['pipeline','Pipeline'],['contacts','Contacts'],['tasks','Tasks']] as const;
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="mark">R<span>.</span></div><div>Relay<span className="brand-muted"> CRM</span><small>WORKSPACE</small></div></div>
      <nav aria-label="Workspace navigation">
        {nav.map(([id,label],i)=><button key={id} className={view===id?'nav active':'nav'} onClick={()=>{setView(id);setQuery('')}}><span className="nav-icon" aria-hidden="true">{['▥','◎','☑'][i]}</span>{label}{id==='tasks'&&<span className="count">{tasks.length}</span>}</button>)}
      </nav>
      <div className="side-bottom"><span className="demo-dot"/> Demo workspace<small>Fictional records · session only</small></div>
    </aside>
    <main>
      <header className="header"><div><div className="breadcrumb">Workspace <span>/</span> {nav.find(x=>x[0]===view)?.[1]}</div><h1>{view==='pipeline'?'Sales pipeline':view==='contacts'?'Contacts':'Follow-up tasks'}</h1><p>{view==='pipeline'?'Track opportunities and move deals forward.':view==='contacts'?'Find the people behind your opportunities.':'Keep the next steps organized.'}</p></div><div className="live"><span/> Live workspace</div></header>
      {error&&<div className="error" role="alert">{error}<button onClick={()=>setError('')}>Dismiss</button></div>}
      {!state?<div className="panel">Loading workspace…</div>:<>
      <div className="stats">
        <div><span>Open pipeline</span><strong>{money(total)}</strong><small>{open.length} active deals</small></div>
        <div><span>Won revenue</span><strong>{money(won)}</strong><small>{state.deals.filter(d=>d.stage==='Won').length} closed won</small></div>
        <div><span>Open tasks</span><strong>{tasks.length}</strong><small>{state.tasks.filter(t=>t.completed).length} completed</small></div>
      </div>
      {view==='pipeline'&&<section><div className="section-heading"><h2>Opportunities</h2><span>{state.deals.length} deals</span></div><div className="board">{stages.map(stage=>{
        const deals=state.deals.filter(d=>d.stage===stage);
        return <section className="stage" key={stage} aria-label={stage}><div className="stage-head"><span style={{background:stageColors[stage]}}/><h3>{stage}</h3><b>{deals.length}</b></div><div className="stage-total">{money(deals.reduce((s,d)=>s+d.value,0))}</div>
          {deals.map(d=><article className="deal" key={d.id} data-testid={d.id}><div className="deal-company">{findContact(d.contactId)?.company}</div><h4>{d.title}</h4><strong>{money(d.value)}</strong><div className="deal-person"><Avatar contact={findContact(d.contactId)}/><span>{findContact(d.contactId)?.name}</span></div><label className="move-label">Stage<select disabled={busy} aria-label={`Stage for ${d.title}`} value={d.stage} onChange={e=>void mutate('/api/deals/move',{dealId:d.id,stage:e.target.value})}>{stages.map(s=><option key={s}>{s}</option>)}</select></label></article>)}
          {!deals.length&&<div className="empty">No deals</div>}
        </section>
      })}</div></section>}
      {view==='contacts'&&<section className="panel"><div className="section-heading"><h2>All contacts</h2><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search contacts" aria-label="Search contacts"/></div><div className="table-scroll"><table><thead><tr><th>Name</th><th>Company</th><th>Email</th></tr></thead><tbody>{state.contacts.filter(c=>[c.name,c.company,c.email].some(v=>v.toLowerCase().includes(query.toLowerCase()))).map(c=><tr key={c.id}><td><div className="person"><Avatar contact={c}/>{c.name}</div></td><td>{c.company}</td><td>{c.email}</td></tr>)}</tbody></table></div></section>}
      {view==='tasks'&&<section className="panel"><div className="section-heading"><h2>All tasks</h2><button className="primary" onClick={()=>setTaskForm(!taskForm)}>{taskForm?'Cancel':'+ New task'}</button></div>{taskForm&&<form className="task-form" onSubmit={async e=>{e.preventDefault();if(await mutate('/api/tasks/create',{title,contactId,due})){setTaskForm(false);setTitle('');}}}><label>Task<input required minLength={3} maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Follow up on proposal"/></label><label>Contact<select required value={contactId} onChange={e=>setContactId(e.target.value)}><option value="">Choose contact</option>{state.contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Due date<input type="date" required value={due} onChange={e=>setDue(e.target.value)}/></label><button className="primary" disabled={busy}>Save task</button></form>}
      {state.tasks.map(t=><div className="task-row" key={t.id}><button disabled={busy||t.completed} aria-label={`Complete ${t.title}`} className={t.completed?'check completed':'check'} onClick={()=>void mutate('/api/tasks/complete',{taskId:t.id})}>{t.completed?'✓':''}</button><div><strong className={t.completed?'struck':''}>{t.title}</strong><small>{findContact(t.contactId)?.company}</small></div><time>{t.due}</time></div>)}</section>}
      <section className="panel activity"><div className="section-heading"><h2>Recent activity</h2><span>Latest changes</span></div>{state.activity.slice(0,5).map(a=><div className="activity-row" key={a.id}><span className={'source '+a.source.toLowerCase()}>{a.source==='AI'?'AI':a.source==='User'?'U':'R'}</span><div><strong>{a.text}</strong><small>{a.source==='AI'?'AI assistant':a.source==='User'?'You':'Workspace'} · {new Date(a.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</small></div></div>)}</section>
      </>}
    </main>
    <aside className="assistant" aria-label="AI assistant">
      <div className="assistant-heading"><div className="spark">✦</div><div><h2>Relay assistant</h2><p>Connected CRM tools</p></div></div>
      <div className="assistant-body">{state?<AiChatInline title="Ask about your CRM" system={system} mcp="/api/mcp" intro="Ask questions. Make changes with your approval." placeholder="Ask about your CRM…" suggestions={suggestions} approval={approval} toolLabels={{list_contacts:'Find contacts',get_pipeline:'Read pipeline',list_tasks:'Read tasks',move_deal:'Move deal',create_task:'Create task',complete_task:'Complete task'}} approvalDetails={call=><ApprovalSummary call={call} state={state}/>}/>:<p className="placeholder">Preparing workspace…</p>}</div>
      <div className="assistant-foot">✦ Powered by TensorPass AI Connect<br/><span>Changes use an approval prompt. Demo data only.</span></div>
    </aside>
  </div>
}
createRoot(document.getElementById('root')!).render(<AiConnectProvider client={client} locale="en"><App/></AiConnectProvider>);
