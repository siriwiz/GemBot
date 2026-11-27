import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {PixelChart} from './pixel-chart';
import {Activity,ArrowUpRight,Brain,Check,ChevronRight,Clock3,FileText,FolderOpen,Layers3,ListChecks,Square,X} from 'lucide-react';
import {latestContext} from '../lib/context-snapshot.mjs';
import {PixelLoader,PixelLoadingField} from './agent-activity';
import {ChatToolActivity} from './chat-evidence';
import {agentHandle} from '../lib/studio-data';
import {activityLabel} from '../lib/activity-phase.mjs';
const labels={queued:'Queued',pending:'Pending',running:'Working',waiting:'Waiting',approval:'Awaiting approval',needs_input:'Needs your input',completed:'Completed',failed:'Failed',stopped:'Stopped',interrupted:'Interrupted',unverified:'Needs verification',review:'Needs review',blocked:'Blocked',changes_requested:'Changes requested'};
const live=new Set(['queued','running','approval','waiting']);
const readable=value=>labels[value]||String(value||'Pending').replaceAll('_',' ');
const tokens=value=>Number.isFinite(value)?value.toLocaleString('en-US'):'—';
const compactTokens=value=>value>=1000?(value/1000).toFixed(1).replace(/\.0$/,'')+'K':tokens(value);
export function ContextButton({chat,className=''}) {
 const [expanded,setExpanded]=useState(false),[position,setPosition]=useState({top:0,left:0});
 const trigger=useRef(null),popup=useRef(null);
 const [selectedAgent,setSelectedAgent]=useState('');
 const choices=new Map();
 if(expanded) for(const message of chat?.messages||[]){
  const info=message.contextSnapshot;
  if(message.role==='assistant'&&info?.agentId) choices.set(info.agentId,info.agent||message.agentName||'Agent');
 }
 const value=expanded ? latestContext(chat,selectedAgent) : null,snapshot=value?.snapshot;
 useEffect(()=>{setExpanded(false);setSelectedAgent('');},[chat?.id]);
 useEffect(()=>{
  if(!expanded)return;
  function place(){const rect=trigger.current?.getBoundingClientRect();if(!rect)return;const height=popup.current?.offsetHeight||320;setPosition({left:Math.max(8,Math.min(window.innerWidth-288,rect.right-280)),top:Math.max(8,Math.min(window.innerHeight-height-8,rect.bottom+8))});}
  function outside(event){if(!trigger.current?.contains(event.target)&&!popup.current?.contains(event.target))setExpanded(false);}
  function key(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setExpanded(false);trigger.current?.focus();}}
  place();popup.current?.focus({preventScroll:true});window.addEventListener('resize',place);document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key,true);
  return()=>{window.removeEventListener('resize',place);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key,true);};
 },[expanded]);
 const rows=[['system','System prompt','#6d83ed'],['tools','Tools','#ac85e9'],['toolResults','Tool calls and results','#cf934d'],['messages','Messages','#b3b8c1']].map(([key,label,color])=>({key,label,color,count:snapshot?.tokenBreakdown?.[key]}));
 const total=rows.reduce((sum,row)=>sum+(Number.isFinite(row.count)?row.count:0),0);
 const scale=1_000_000;
 const used=value?value.tokens:0;
 const usage=Number.isFinite(used)?Math.max(0,used/scale):null;
 const filled=Math.min(1,usage??0);
 const percent=usage===null?'Usage unavailable':usage>0&&usage<0.001?'<0.1%':Number((usage*100).toFixed(1))+'%';
 return <><button ref={trigger} type="button" className={'workroom-context-button '+className} aria-label="Conversation context" aria-haspopup="dialog" aria-expanded={expanded} title="View conversation context" onClick={()=>setExpanded(v=>!v)}><Layers3 size={15}/><span>Context</span></button>{expanded&&createPortal(<div ref={popup} tabIndex={-1} role="dialog" aria-label="Context" className="context-popover" style={position}>
  <header><strong>{percent}</strong><span title={Number.isFinite(used)?tokens(used)+' / '+tokens(scale)+' tokens':undefined}>{value?.estimated?'≈ ':''}{compactTokens(used)} / 1M tokens</span></header>
  <div className="context-pixel-bar"><PixelChart><div className="context-composition" role="img" aria-label={usage===null?percent:percent+' of 1M context used'}>
   {filled>0&&(total>0?rows.filter(row=>row.count>0).map(row=><i key={row.key} data-pixel-shape="rect" style={{'--context-color':row.color,width:(row.count/total*filled*100)+'%'}}/>):<i data-pixel-shape="rect" style={{'--context-color':'#6d83ed',width:(filled*100)+'%'}}/>)}
   {filled<1&&<i data-pixel-shape="rect" data-empty-track="true" style={{'--context-color':'#8b93a0',width:((1-filled)*100)+'%'}}/>}
  </div></PixelChart></div>
  {choices.size>1&&<select className="context-agent-picker" aria-label="Context agent" value={selectedAgent} onChange={event=>setSelectedAgent(event.target.value)}>
    <option value="">Latest agent</option>{[...choices].map(([id,name])=><option key={id} value={id}>{name}</option>)}
   </select>}
  {value?<>
   {snapshot?.model&&<p className="context-model-limit" title={snapshot.model}>Last request · {snapshot.model}{snapshot.contextWindow?' · '+tokens(snapshot.contextWindow)+' token limit':''}</p>}
   {snapshot?.inputBudget&&<p className="context-model-limit">{compactTokens(snapshot.inputBudget)} input budget{snapshot.compacted?' · History compacted':''}</p>}
   <ul>{rows.map(row=><li key={row.key} style={{'--context-color':row.color}}><i/><span>{row.label}</span><strong>{Number.isFinite(row.count)?'≈ '+compactTokens(row.count):'—'}</strong></li>)}<li style={{'--context-color':'#52b18c'}}><i/><span>Memory included</span><strong>{snapshot?.memories?.length??'—'}</strong></li><li style={{'--context-color':'#c7ab51'}}><i/><span>Skills included</span><strong>{snapshot?.skills?.length??'—'}</strong></li></ul>
   <p className="context-popup-note">{total?'Category counts are estimates. Memory and skills are included in the prompt.':'Category details were not recorded for this turn.'}</p>
  </>:<p className="context-popup-empty">Usage appears after the first request.</p>}
 </div>,document.querySelector('.studio')||document.body)}</>;
}
function Inspector({title,subtitle,icon:Icon=Layers3,close,children,width=380,setWidth,agent,running,actions}) {
 const panel=useRef(null),drag=useRef(null),closeRef=useRef(close);closeRef.current=close;
 useEffect(()=>{const previous=document.activeElement;panel.current?.querySelector('[data-close-inspector]')?.focus({preventScroll:true});const key=event=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('[role="dialog"][aria-modal="true"]')){event.preventDefault();closeRef.current();}};document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);if(previous?.isConnected&&document.activeElement===document.body)previous.focus({preventScroll:true});};},[]);
 const resize=value=>setWidth(Math.max(300,Math.min(680,Math.max(300,(panel.current?.parentElement.clientWidth||1100)-400),value)));
 return <aside ref={panel} className="workroom-inspector" aria-label={title} style={{'--workroom-width':width+'px'}}>
  <div className="workroom-resize" role="separator" tabIndex={0} aria-label="Resize conversation panel" aria-orientation="vertical" aria-valuemin={300} aria-valuemax={680} aria-valuenow={width}
   onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();drag.current={x:e.clientX,width:panel.current.getBoundingClientRect().width};e.currentTarget.setPointerCapture(e.pointerId);}}
   onPointerMove={e=>{if(drag.current)resize(drag.current.width+drag.current.x-e.clientX);}} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}
   onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();resize(e.key==='Home'?300:e.key==='End'?680:width+(e.key==='ArrowLeft'?24:-24));}}}/>
  <header className="workroom-panel-head">{running&&<PixelLoadingField color={agent?.color||'blue'}/>}<div><Icon size={17}/><span><strong>{title}</strong>{subtitle&&<small>{subtitle}</small>}</span></div><button data-close-inspector type="button" className="icon-btn" aria-label={'Close '+title.toLowerCase()} onClick={close}><X size={17}/></button></header>
  <div className="workroom-panel-body">{children}</div>{actions&&<footer className="workroom-panel-footer">{actions}</footer>}
 </aside>;
}
function Sources({title,items,icon:Icon,open}) {
 if(!items?.length)return null;
 return <section className="context-source-group"><h3>{title}<span>{items.length}</span></h3><ul>{items.map((item,i)=><li key={item.id||item.name||i}><Icon size={15}/>{open?<button type="button" className="text-btn" onClick={()=>open(item)}>{item.title||item.name||item}</button>:<span>{item.title||item.name||item}</span>}{item.kind&&<small>{item.kind}</small>}</li>)}</ul></section>;
}
export function ContextInspector({chat,close,width,setWidth,openDocument}) {
 const context=latestContext(chat),s=context?.snapshot;
 return <Inspector title="Context" subtitle={context?'Latest request · '+context.agent:'No model request recorded'} close={close} width={width} setWidth={setWidth}>
  {!context?<div className="workroom-empty"><Layers3 size={24}/><h3>No context recorded yet</h3><p>Send a message to a connected model to see its request details here.</p></div>:<>
   <div className="context-token-summary"><span>{context.estimated?'Estimated input':'Reported input'}</span><strong>{tokens(context.tokens)}<small>tokens</small></strong><p>{context.estimated?'Estimated from the prepared messages and tool schemas.':'Prompt tokens reported by the model provider.'}</p></div>
   <dl className="context-facts"><div><dt>Model</dt><dd>{s?.model||'Not recorded'}</dd></div><div><dt>Context window</dt><dd>{s?.contextWindow?tokens(s.contextWindow)+' tokens':'Not reported'}</dd></div>{s&&<><div><dt>Prepared messages</dt><dd>{s.messageCount}</dd></div><div><dt>Available tools</dt><dd>{s.toolCount}</dd></div><div><dt>Earlier history</dt><dd>{s.compacted?'Summarized':'No summary recorded'}</dd></div>{s.compactedToolResults>0&&<div><dt>Shortened tool results</dt><dd>{s.compactedToolResults}</dd></div>}</>}</dl>
   {s?<><Sources title="Instructions" items={s.instructions} icon={ListChecks}/><Sources title="Referenced files" items={s.files} icon={FileText}/><Sources title="Referenced artifacts" items={s.artifacts} icon={FileText} open={item=>openDocument(item.id)}/><Sources title="Memory included" items={s.memories} icon={Brain}/><Sources title="Skills included" items={s.skills} icon={ListChecks}/></>:<p className="context-footnote">Source details were not recorded for this older turn. New requests include source metadata.</p>}
   <p className="context-footnote">This shows the latest request prepared by GemBot. Model quota and billing are separate. Memory saved after a reply is not part of that request.</p>
  </>}
 </Inspector>;
}
export function WorkroomInspector({chat,runs=[],agents=[],documents=[],load,stop,openPlan,openRun,openDocument,close,width,setWidth}) {
 const recorded=chat.messages.filter(m=>m.missionRun).map(m=>({...m.missionRun,chatId:chat.id}));
 const list=[...new Map([...recorded,...runs.filter(r=>r.chatId===chat.id)].map(r=>[r.id,r])).values()].sort((a,b)=>(b.startedAt||0)-(a.startedAt||0));
 const [selection,setSelection]=useState(null),[detail,setDetail]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const selected=list.find(r=>r.id===selection)||list[0],id=selected?.id,loadRef=useRef(load);loadRef.current=load;
 useEffect(()=>{if(!id){setDetail(null);return;}let disposed=false;setError('');setDetail(null);Promise.resolve(loadRef.current(id)).then(v=>{if(!disposed)setDetail(v.run||v);}).catch(e=>{if(!disposed)setError(e.message||'Could not load this task.');});return()=>{disposed=true;};},[id]);
 const run=detail?.id===id&&(detail.revision||0)>=(selected?.revision||0)?detail:selected;
 const plan=run?.teamPlan?.tasks?.length?run.teamPlan:run?.mission,steps=plan?.tasks||plan?.steps||[];
 const agent=agents.find(a=>a.id===run?.agentId),message=chat.messages.findLast(m=>m.role==='assistant'&&!m.missionRun&&!m.taskInspection);
 const relevant=documents.filter(d=>d.chatId===chat.id||d.source?.chatId===chat.id);
 const workFiles=[...new Set([...steps.flatMap(t=>Array.isArray(t.files)?t.files.filter(f=>typeof f==='string'):[]),...(plan?.delivery||[]).map(d=>d.path).filter(Boolean)])];
 async function stopRun(){setBusy(true);try{await stop(run);const v=await loadRef.current(run.id);setDetail(v.run||v);}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <Inspector title="Tasks" icon={ListChecks} subtitle={run?run.agent||agent?.name||'Conversation work':'Conversation activity'} close={close} width={width} setWidth={setWidth} agent={agent} running={live.has(run?.status)}
  actions={run&&<>{steps.length>0&&<button type="button" className="text-btn" onClick={()=>openPlan(run.id,null)}>Open full plan<ArrowUpRight size={14}/></button>}<button type="button" className="text-btn" onClick={()=>openRun(run.id)}>Run details<ArrowUpRight size={14}/></button></>}>
  {list.length>1&&<label className="workroom-run-select">Conversation run<select aria-label="Conversation run" value={id} onChange={e=>setSelection(e.target.value)}>{list.map(r=><option key={r.id} value={r.id}>{r.lastUser?.content?.slice(0,65)||r.roomTitle||chat.title} · {r.startedAt?new Date(r.startedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):readable(r.status)}</option>)}</select></label>}
  {error&&<p className="run-error" role="status">{error}</p>}
  {run?<><div className="workroom-run-status" data-status={run.status}>{live.has(run.status)?<PixelLoader phase={run.phase} color={agent?.color||'blue'} small/>:run.status==='completed'?<Check size={16}/>:<Activity size={16}/>}<span>{live.has(run.status)?activityLabel(run.phase):readable(run.status)}</span>{live.has(run.status)&&<button type="button" className="text-btn" disabled={busy} onClick={stopRun}><Square size={12}/>{busy?'Stopping…':'Stop'}</button>}</div><h3 className="workroom-goal">{plan?.goal||run.lastUser?.content||run.roomTitle||chat.title}</h3>
   {steps.length>0&&<ol className="workroom-steps">{steps.slice(0,60).map((task,index)=>{const member=agents.find(a=>a.id===task.agentId),active=live.has(task.status);return <li key={task.id||index} data-status={task.status}><span className="workroom-step-mark">{active?<PixelLoader phase="tools" color={member?.color||agent?.color||'blue'} small/>:task.status==='completed'?<Check size={15}/>:<span>{index+1}</span>}</span><div><strong>{task.title||task.name||'Step '+(index+1)}</strong><small>{member?'@'+agentHandle(member)+' · ':''}{readable(task.status)}</small>{task.dependsOn?.length>0&&<span className="workroom-dependency">After {task.dependsOn.map(id=>steps.find(t=>t.id===id)?.title||id).join(', ')}</span>}</div></li>;})}</ol>}
   {steps.length>60&&<p className="context-footnote">Showing 60 of {steps.length} steps. Open the full plan for all steps.</p>}
   {!steps.length&&<ChatToolActivity events={run.answer?.events||message?.events}/>}
  </>:<><div className="workroom-empty"><ListChecks size={24}/><h3>No tracked task yet</h3><p>Plans and agent handoffs from this conversation appear here as work is recorded.</p></div>{message?.events?.length>0&&<ChatToolActivity events={message.events}/>}</>}
  {relevant.length>0&&<Sources title="Delivered in this conversation" items={relevant.slice(0,20)} icon={FileText} open={item=>openDocument(item.id)}/>}
  {workFiles.length>0&&<Sources title="Task file paths" items={workFiles.map(name=>({name}))} icon={FolderOpen}/>}
 </Inspector>;
}
