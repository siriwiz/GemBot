"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowUpRight, Check, Clock3, Copy, ListChecks, LoaderCircle, MessageCircle, Square, UserRound, Users, X } from "lucide-react";
import { AgentAvatar } from "./agent-profile";
import { PixelBanner } from "./pixel-banner";
import { UserAvatar } from "./user-profile";
import { Button } from "./visuals";
import { ChatToolActivity } from "./chat-evidence";
import { PrismMarkdown } from "./markdown";
import { agentHandle } from "../lib/studio-data";
import { activityLabel } from "../lib/activity-phase.mjs";

export function RightPopup({ title, close, children, footer, className = "", closeLabel = "Close task popup" }) {
  const panel=useRef(null),id=useId(),closeRef=useRef(close);closeRef.current=close;
  const [host,setHost]=useState(null);
  useEffect(()=>{setHost(document.querySelector(".studio"));},[]);
  useEffect(()=>{if(!host)return;const previous=document.activeElement;panel.current?.querySelector("button")?.focus({preventScroll:true});
    function key(event){if(document.querySelector('dialog:modal'))return;if(event.key==="Escape"){event.preventDefault();event.stopPropagation();closeRef.current();return;}if(event.key!=="Tab")return;const nodes=[...panel.current.querySelectorAll('button:not(:disabled),input,select,textarea,a[href],[tabindex="0"]')].filter(el=>el.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
    document.addEventListener("keydown",key,true);return()=>{document.removeEventListener("keydown",key,true);if(previous?.isConnected)previous.focus({preventScroll:true});};
  },[host]);
  if(!host)return null;
  return createPortal(<div className="right-popup-layer"><div className="right-popup-backdrop" onClick={close}/><section ref={panel} className={"right-popup "+className} role="dialog" aria-modal="true" aria-labelledby={id}>
    <header className="right-popup-heading"><h2 id={id}>{title}</h2><button type="button" className="icon-btn" aria-label={closeLabel} onClick={close}><X size={18}/></button></header>
    <div className="right-popup-body">{children}</div>{footer&&<footer className="right-popup-footer">{footer}</footer>}
  </section></div>,host);
}

const active = new Set(["queued","running"]), waiting = new Set(["approval","needs_input"]);
const stateLabel = value => ({queued:"Queued",running:"Working",approval:"Awaiting approval",needs_input:"Needs your input",completed:"Completed",failed:"Failed",stopped:"Stopped",interrupted:"Interrupted",review:"Needs review",unverified:"Needs verification"})[value] || value || "Pending";
const asList=value=>Array.isArray(value)?value:[];
const stepsOf=run=>asList(run?.teamPlan?.tasks||run?.teamPlan?.steps||run?.mission?.tasks||run?.mission?.steps);

export function AgentTasksPopup({ runs, fallback, agents, close, load, stop, openChat, openRunCenter }) {
  const [selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now());
  const loadRef=useRef(load);loadRef.current=load;
  const list=fallback&&!runs.some(run=>run.chatId===fallback.id&&(active.has(run.status)||waiting.has(run.status)))?[{...fallback,id:fallback.runId||fallback.id,chatId:fallback.id,status:"running",transient:true,agent:agents.find(a=>a.id===fallback.agentId)?.name},...runs]:runs;
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{let cancelled=false,timer;setError("");setDetail(selected);if(!selected||selected.transient)return;
    async function refresh(){try{const value=await loadRef.current(selected.id),run=value?.run||value;if(cancelled)return;if(!run){setError("This task is no longer available.");return;}setDetail(run);if(active.has(run.status)||waiting.has(run.status))timer=setTimeout(refresh,1800);}catch(e){if(!cancelled)setError(e.message||"Unable to load task.");}}
    refresh();return()=>{cancelled=true;clearTimeout(timer);};
  },[selected?.id]);
  const current=list.find(run=>active.has(run.status)||waiting.has(run.status))||list[0],agent=agents.find(a=>a.id===(detail||current)?.agentId)||agents[0];
  const today=new Date(now).toDateString(),done=list.filter(run=>run.status==="completed"&&new Date(run.finishedAt||run.endedAt||run.updatedAt||0).toDateString()===today).length;
  const ordered=[...list].sort((a,b)=>Number(active.has(b.status)||waiting.has(b.status))-Number(active.has(a.status)||waiting.has(a.status))||(b.updatedAt||b.startedAt||0)-(a.updatedAt||a.startedAt||0)).slice(0,20);
  const elapsed=run=>{if(!run?.startedAt)return "";const ms=run.transient?performance.now()-run.startedAt:(run.finishedAt||run.endedAt||now)-run.startedAt;return Math.max(0,Math.floor(ms/1000))+"s";};
  async function stopTask(){setBusy(true);try{await stop(detail);const value=await loadRef.current(detail.id);setDetail(value?.run||value);}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <RightPopup title={selected?"Task details":"Live tasks"} close={close} className="task-popup" footer={<Button onClick={()=>openRunCenter(selected?.id)}><ListChecks size={16}/>{selected?"Run details":"Run history"}<ArrowUpRight size={14}/></Button>}>
    <div className="task-popup-hero"><PixelBanner color={agent?.color}/><div><AgentAvatar agent={agent||{name:"Prism",icon:"spark",color:"blue"}} size="large"/><span><strong>{selected?(detail?.roomTitle||"Current task"):"Your agents at work"}</strong><small>{selected?stateLabel(detail?.status):"Live activity across your conversations"}</small></span></div></div>
    {!selected?<>
      <div className="task-counts"><div><small>Working now</small><strong>{list.filter(r=>active.has(r.status)).length}</strong></div><div><small>Waiting for you</small><strong>{list.filter(r=>waiting.has(r.status)).length}</strong></div><div><small>Done today</small><strong>{done}</strong></div></div>
      <div className="task-popup-list">{!ordered.length&&<p className="empty-small">No tasks yet. Start a conversation to create one.</p>}{ordered.map(run=><button key={run.id} type="button" className="task-popup-card" onClick={()=>setSelected(run)}><span className="task-card-icon"><ListChecks size={18}/></span><span><strong>{run.roomTitle||run.missionTitle||"Conversation"}</strong><small>{run.agent||agents.find(a=>a.id===run.agentId)?.name||"Agent"} · {stateLabel(run.status)}{elapsed(run)?" · "+elapsed(run):""}</small></span><span className="task-card-link">Steps <ArrowUpRight size={14}/></span></button>)}</div>
    </>:<div className="task-popup-detail"><button type="button" className="text-btn" onClick={()=>setSelected(null)}><ArrowLeft size={14}/>All tasks</button>
      {error&&<p className="run-error" role="status">{error}</p>}
      <div className="task-detail-meta"><span>{stateLabel(detail?.status)}</span><span>{active.has(detail?.status)?activityLabel(detail?.phase):elapsed(detail)}</span>{detail?.model&&<span>{detail.model}</span>}</div>
      <label className="task-id">Task ID <code>{detail?.id}</code></label>
      {!!stepsOf(detail).length&&<ol className="task-step-list">{stepsOf(detail).map((step,i)=><li key={step.id||i}><span>{step.status==="completed"?<Check size={15}/>:<span>{i+1}</span>}</span><div><strong>{step.title||step.name||"Step "+(i+1)}</strong><small>{stateLabel(step.status)}{step.agentId?" · @"+agentHandle(agents.find(a=>a.id===step.agentId)||{id:step.agentId}):""}</small>{step.id&&<code>{step.id}</code>}</div></li>)}</ol>}
      <ChatToolActivity events={detail?.answer?.events}/>
      {detail?.answer?.content&&<div className="task-answer markdown"><PrismMarkdown>{detail.answer.content}</PrismMarkdown></div>}
      <div className="action-row">{detail?.chatId&&<Button onClick={()=>openChat(detail.chatId)}><MessageCircle size={15}/>Open conversation</Button>}{!detail?.transient&&active.has(detail?.status)&&<Button disabled={busy} onClick={stopTask}><Square size={14}/>{detail?.mission?"Pause":"Stop"}</Button>}</div>
    </div>}
  </RightPopup>;
}

export function RoomMembers({ agents, profile, close, openAgent, editUser, manage }) {
  return <aside className="room-members-panel" aria-label="Members"><header className="inspector-header"><h2><Users size={16}/>Members <span>{agents.length+1}</span></h2><button className="icon-btn" type="button" aria-label="Close members" onClick={close}><X size={17}/></button></header>
    <div className="member-cover"><PixelBanner color={agents[0]?.color}/><div><strong>A room, one team</strong><small>{agents.length} agents and you</small></div></div>
    <div className="member-list"><button type="button" className="member-row" onClick={editUser}><UserAvatar profile={profile}/><span><strong>{profile.name}<b>You</b></strong>{profile.handle&&<small>@{profile.handle}</small>}</span><UserRound size={15}/></button>
      {agents.map(agent=><button type="button" className="member-row" key={agent.id} onClick={()=>openAgent(agent.id)}><AgentAvatar agent={agent} size="small"/><span><strong>{agent.name}</strong><small>@{agentHandle(agent)}</small></span><ArrowUpRight size={15}/></button>)}
    </div><footer><Button onClick={manage}><Users size={15}/>Manage members</Button></footer>
  </aside>;
}

export function ConversationDetails({chat,room,agents,chats,close,settings,openAgent,openChat}) {
 const pinned=(chat.messages||[]).map((message,index)=>({message,key:message.id||'legacy:'+index})).filter(item=>chat.pins?.includes(item.key));
 const threads=chats.filter(item=>item.parentId===chat.id);
 return <RightPopup title={room?'Room details':'Conversation details'} close={close} closeLabel="Close conversation details" className="conversation-details-popup" footer={<Button onClick={settings}>Edit {room?'room':'conversation'} settings</Button>}>
  <div className="conversation-details-content"><section className="conversation-details-identity"><span className="details-room-icon">{chat.title?.trim().slice(0,1).toUpperCase()||'#'}</span><h3>{chat.title||'Untitled conversation'}</h3><span>{chat.messages?.length||0} messages · {agents.length} {agents.length===1?'agent':'agents'}</span></section>
  <section className="conversation-details-section"><h3>Workspace</h3><p className="details-folder">{chat.projectFolder||'No workspace folder connected'}</p><small>{chat.mode==='pentest'?'Pentest':chat.projectFolder?'Local work':'Chat'}</small></section>
  <section className="conversation-details-section"><h3>Agents <small>{agents.length}</small></h3>{agents.length?agents.map(agent=><button type="button" className="details-agent-row" key={agent.id} onClick={()=>openAgent(agent.id)}><AgentAvatar agent={agent} size="small"/><span><strong>{agent.name}</strong><small>@{agentHandle(agent)}</small></span><ArrowUpRight size={14}/></button>):<p>No agents assigned.</p>}</section>
  <section className="conversation-details-section"><h3>Pinned messages <small>{pinned.length}</small></h3>{pinned.length?pinned.map(({message,key})=><button type="button" className="details-message-row" key={key} onClick={()=>openChat(chat.id,key)}>{message.content?.slice(0,360)||'Attachment or artifact'}</button>):<p>No pinned messages yet.</p>}</section>
  <section className="conversation-details-section"><h3>Threads <small>{threads.length}</small></h3>{threads.length?threads.map(thread=><button type="button" className="details-message-row" key={thread.id} onClick={()=>openChat(thread.id)}>{thread.title}</button>):<p>No threads in this conversation.</p>}</section></div>
 </RightPopup>;
}
