import { PixelChart } from "./pixel-chart";
import { agentAccent } from "../lib/agent-colors.mjs";
import { PixelStatus } from "./pixel-motion";
import { PixelBanner } from "./pixel-banner";
import { AgentAvatar } from "./agent-profile";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowUpRight, Check, ChevronRight, Circle, CircleCheck, CirclePause, CirclePlay, CircleX, Clock3, Copy, GitBranch, LoaderCircle, MessageSquare, X } from "lucide-react";
import { PrismMarkdown } from "./markdown";
import { taskReference } from "../lib/task-run.mjs";
import "./task-conversation-popup.css";

export const taskStates = { pending: "Waiting", running: "Running", waiting: "Waiting for colleague", completed: "Done", failed: "Needs attention" };

const planTaskIcons = {
  completed: CircleCheck,
  running: CirclePlay,
  pending: Clock3,
  waiting: Clock3,
  failed: CircleX,
  stopped: CirclePause,
  interrupted: CirclePause,
};

function PlanTaskState({ status = "pending", children }) {
  const Icon = planTaskIcons[status] || Circle;
  const label = status === "completed" ? "Completed" : taskStates[status] || status.replaceAll("_", " ");
  return <span className="plan-task-status" data-state={status}><Icon size={14} aria-hidden="true" />{children || label}</span>;
}

const graphParents = task => task.parentTaskId ? [task.parentTaskId] : task.dependsOn;

function ranksFor(tasks) {
  const rank = new Map();
  const parents = task => graphParents(task).filter(id=>tasks.some(item=>item.id===id));
  for (let pass = 0; pass < tasks.length && rank.size < tasks.length; pass++) {
    for (const task of tasks) {
      if (!rank.has(task.id) && parents(task).every(id => rank.has(id))) rank.set(task.id, parents(task).length ? Math.max(...parents(task).map(id => rank.get(id))) + 1 : 0);
    }
  }
  return Array.from({ length: rank.size ? Math.max(...rank.values()) + 1 : 0 }, (_, level) => tasks.filter(task => rank.get(task.id) === level));
}

export function TaskGraph({ tasks, selected, onSelect }) {
  const rows = useMemo(() => ranksFor(tasks), [tasks]);
  const graph = useRef(null);
  const nodes = useRef(new Map());
  const [edges, setEdges] = useState([]);
  useLayoutEffect(() => {
    const root = graph.current;
    if (!root) return;
    const measure = () => {
      const base = root.getBoundingClientRect();
      const measured = tasks.flatMap(to => {
        const target = nodes.current.get(to.id)?.getBoundingClientRect();
        if (!target) return [];
        return graphParents(to).flatMap(id => {
          const source = nodes.current.get(id)?.getBoundingClientRect();
          if (!source) return [];
          const x1 = source.left - base.left + source.width / 2;
          const x2 = target.left - base.left + target.width / 2;
          const y1 = source.bottom - base.top;
          const y2 = target.top - base.top - 4;
          const middle = (y1 + y2) / 2;
          return [{ id: id + "/" + to.id, active: to.status === "running", path: "M" + x1 + " " + y1 + " C" + x1 + " " + middle + " " + x2 + " " + middle + " " + x2 + " " + y2 }];
        });
      });
      setEdges(current => JSON.stringify(current) === JSON.stringify(measured) ? current : measured);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const node of nodes.current.values()) observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [tasks]);
  return <div className="task-graph-scroll"><div ref={graph} className="task-graph" aria-label="Task dependency graph">
    <svg aria-hidden="true" className="task-edges">{edges.map(edge => <g key={edge.id} data-active={edge.active}>
      <path d={edge.path} /><path d={edge.path} className="task-edge-flow" />
    </g>)}</svg>
    {rows.map((row, index) => <div className="task-rank" key={index}>{row.map(task => {
      const waiting = task.dependsOn.filter(id => tasks.find(item => item.id === id)?.status !== "completed").length;
      return <button type="button" key={task.id} className="task-node" data-state={task.status} aria-pressed={selected === task.id}
        ref={node => { if (node) nodes.current.set(task.id, node); else nodes.current.delete(task.id); }} onClick={() => onSelect(task.id)}>
        <strong>{task.title}</strong><small title={[task.agentName, task.model].filter(Boolean).join(" · ")}>{[task.agentName, task.model].filter(Boolean).join(" · ")}</small>
        <PlanTaskState status={task.status}>{task.status === "pending" && waiting ? "Waiting on " + waiting : null}</PlanTaskState>
      </button>;
    })}</div>)}
  </div></div>;
}

export function TaskInspection({ task, openPlan, copy, openDocument, documents = [], inPlan = false }) {
  return <section className="task-inspection" data-status={task.status} aria-label="Task details">
    <div className="task-inspection-heading"><Activity size={16} /><strong>{task.title}</strong>{inPlan ? <PlanTaskState status={task.status} /> :
      <PixelStatus status={task.status}>{task.status === "completed" ? "Completed" : taskStates[task.status] || task.status}</PixelStatus>}</div>
    <div className="task-inspection-meta"><span>{[task.agent, task.model].filter(Boolean).join(" · ")}</span>{task.attempts > 0 && <span>Attempt {task.attempts}</span>}</div>
    <button type="button" className="task-id-button" onClick={() => copy(task.id)} title="Copy Task ID" aria-label="Copy Task ID"><code>{task.id}</code><Copy size={13} /></button>
    {!!task.dependencies?.length && <p className="task-inspection-meta">After {task.dependencies.map(item => item.title).join(", ")}</p>}
    {task.prompt && <details className="task-assignment"><summary>Assignment</summary><div className="markdown"><PrismMarkdown>{task.prompt}</PrismMarkdown></div></details>}
    {task.summary && (inPlan
      ? <div className="markdown task-inspection-result"><PrismMarkdown>{task.summary}</PrismMarkdown></div>
      : <p className="task-inspection-result">{task.summary}</p>)}
    {!!task.evidence?.length && <details><summary>Tool evidence · {task.evidence.length}</summary><ul>{task.evidence.map((item, index) => <li key={index}>{item.detail || item.name} · {item.status}{Number.isInteger(item.exitCode) ? " · exit " + item.exitCode : ""}</li>)}</ul></details>}
    {!!task.files?.length && <details><summary>Files · {task.files.length}</summary><ul>{task.files.map(file => <li key={typeof file === "string" ? file : file.path || file.id}>{typeof file === "string" ? file : file.path || file.title}{(() => { const doc=documents.find(doc=>doc.id===(file.documentId||file.id)||doc.source?.path===(typeof file==="string"?file:file.path));return doc && openDocument ? <button type="button" className="text-btn" onClick={()=>openDocument(doc.id)}>Open file</button>:null; })()}</li>)}</ul></details>}
    {openPlan && <button className="text-btn" onClick={() => openPlan(task.runId, task.key)}>Open in Plans <ArrowUpRight size={13} /></button>}
  </section>;
}

export function LivePlans({ agents = [], runs, selectedRun, selectedTask, select, openRun, copy, loadTask, replyTask, openDocument, compact = false }) {
  const [dependenciesOpen, setDependenciesOpen] = useState(false);
  const view = runs.find(run => run.id === selectedRun) || runs.find(run => ["running", "approval"].includes(run.status)) || runs[0];
  const tasks = view?.mission.tasks || [];
  const task = tasks.find(task => view?.id === selectedRun && task.id === selectedTask) || tasks.find(task => task.status === "running") || tasks.find(task => task.status === "pending") || tasks.at(-1);
  if (!view) return null;
  const completed = tasks.filter(item => item.status === "completed").length;
  const assignedAgent = agents.find(agent => agent.id === task?.agentId) || {
    name: task?.agentName || "Agent", icon: "spark", color: "blue",
  };
  const planAgent = agents.find(agent => agent.id === view.agentId) ||
    agents.find(agent => agent.id === tasks[0]?.agentId) || assignedAgent;
  const progressColor = agentAccent(view.status === "completed" ? "mint" : planAgent.color).light;
  return <section className="dock-content live-plans" aria-label="Live plans">
    {!compact && <div className="plan-popup-hero">
      <PixelBanner color={planAgent.color}/>
      <div className="plan-popup-identity">
        <AgentAvatar agent={planAgent} size="large"/>
        <div><small>Plan</small><h1>{view.mission.goal.split("\n")[0].slice(0, 160)}</h1>
          <p>{planAgent.name}</p>
        </div>
      </div>
    </div>
    }
    {runs.length > 1 && <select aria-label="Plan run" value={view.id} onChange={event => select(event.target.value, null)}>
      {runs.map(run => <option key={run.id} value={run.id}>{run.mission.goal.split("\n")[0].slice(0, 55)} · {new Date(run.startedAt).toLocaleTimeString()}</option>)}
    </select>}
    <div className="plan-progress-row">
      <PlanTaskState status={view.status} />
      <div className="plan-pixel-progress" role="progressbar" aria-label="Plan completion"
        aria-valuemin={0} aria-valuemax={tasks.length || 1} aria-valuenow={completed}
        style={{ "--plan-progress-color": progressColor }}>
        <PixelChart key={view.id + ":" + progressColor}><div className="plan-pixel-track">
          <span className="plan-pixel-activity" data-pixel-shape="rect"/>
          <span className="plan-pixel-fill" data-pixel-shape="rect" style={{ width: `${tasks.length ? completed / tasks.length * 100 : 0}%` }}/>
        </div></PixelChart>
      </div>
      <span className="plan-progress-count">{completed}/{tasks.length}</span>
      {!compact && openRun && <button type="button" className="text-btn" onClick={() => openRun(view.id)}>Run details <ArrowUpRight size={13}/></button>}
    </div>
    <div className="plan-workspace">
      <nav className="plan-task-list" aria-label="Plan tasks">
        <header><h2>Tasks</h2><span>{tasks.length}</span></header>
        <div className="plan-task-rows">
        {tasks.map(item => {
          const member = agents.find(agent => agent.id === item.agentId);
          const agentName = member?.name || item.agentName || "Agent";
          return <button type="button" className="plan-task-row" key={item.id}
            data-status={item.status} aria-pressed={task?.id === item.id}
            onClick={() => select(view.id, item.id)}>
            <span className="plan-task-main">
              <strong title={item.title}>{item.title}</strong>
              {item.title !== agentName && <small>{agentName}</small>}
              <PlanTaskState status={item.status} />
            </span>
            <ChevronRight className="plan-task-chevron" size={14} aria-hidden="true" />
          </button>;
        })}
        </div>
      </nav>
      <div className="plan-task-content">
        {task && <>
          <TaskInspection inPlan openDocument={openDocument} documents={view.documents || []} copy={copy} task={{ ...task, agent: assignedAgent.name, runId: view.id, key: task.id, id: taskReference(view.id, task.id),
            dependencies: task.dependsOn.map(id => ({ title: tasks.find(item => item.id === id)?.title || id })) }} />
          {!!task.checklist?.length && <section className="plan-checklist-section"><h2>Checklist</h2>
            <ol className="task-checklist">{task.checklist.map((step, index) => <li key={index} data-status={step.status}>
              {step.status === "completed" ? <Check size={14} /> : step.status === "in_progress" ? <LoaderCircle size={14} /> : <Circle size={14} />}
              <span>{step.title}</span>
            </li>)}</ol>
          </section>}
          {loadTask && <TaskConversation key={taskReference(view.id, task.id)} task={{ ...task, agentName:assignedAgent.name, chatId:view.chatId || view.room?.id, runId: view.id, id: taskReference(view.id, task.id) }}
            revision={runs.map(run => run.id + ":" + (run.revision || run.updatedAt)).join("|")}
            loadTask={loadTask} replyTask={replyTask} openDocument={openDocument} />}
        </>}
      </div>
    </div>
    {tasks.some(item => graphParents(item).length > 0) && <details className="plan-dependencies" onToggle={event => setDependenciesOpen(event.currentTarget.open)}>
      <summary><GitBranch size={15}/><span>Dependencies</span></summary>
      {dependenciesOpen && <TaskGraph tasks={tasks} selected={task?.id} onSelect={id => select(view.id,id)} />}
    </details>}
  </section>;
}


function TaskConversation({ task, revision, loadTask, replyTask, openDocument }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showLatest, setShowLatest] = useState(false);
  const popup = useRef(null);
  const follow = useRef(true);
  const contents = useRef(null);
  const [detail, setDetail] = useState(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const latestLoader = useRef(loadTask);
  latestLoader.current = loadTask;
  const thread = useRef(null);
  useEffect(() => {
    setText("");
    setError("");
  }, [task.id]);
  useEffect(() => {
    let disposed = false;
    let fetching = false;
    async function refresh() {
      if (fetching) return;
      fetching = true;
      try { const value = await latestLoader.current(task.id); if (!disposed) { setDetail(value.task); setError(""); } }
      catch (error) { if (!disposed) setError(error.message); }
      finally { fetching = false; if (!disposed) setLoading(false); }
    }
    refresh();
    const timer = open && ["pending", "running", "waiting"].includes(task.status) ? setInterval(refresh, 1500) : null;
    return () => { disposed = true; clearInterval(timer); };
  }, [task.id, task.status, revision, open]);
  const messages = detail?.id === task.id ? detail.conversation || [] : [];
  useLayoutEffect(() => {
    if (!open) return;
    follow.current = true;
    setShowLatest(false);
    popup.current?.showModal();
    return () => popup.current?.close();
  }, [open]);
  useLayoutEffect(() => {
    if (open && follow.current && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [open, messages]);
  useEffect(() => {
    if (!open || !contents.current) return;
    const observer = new ResizeObserver(() => { if (follow.current && thread.current) thread.current.scrollTop = thread.current.scrollHeight; });
    observer.observe(contents.current);
    return () => observer.disconnect();
  }, [open]);
  async function send(event) {
    event.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setError("");
    try { await replyTask({ ...task, agentId: detail?.agentId || task.agentId }, text.trim()); setText(""); }
    catch (error) { setError(error.message); }
    finally { setSending(false); }
  }
  const working = ["pending", "running", "waiting"].includes(task.status);
  return <section className="task-conversation" aria-label="Task conversation">
    <button type="button" className="task-conversation-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <MessageSquare size={16}/><span>View conversation</span><small>{loading ? "Loading…" : messages.length + " messages"}</small><ArrowUpRight size={14}/>
    </button>
    <dialog ref={popup} className="task-thread-dialog" aria-label="Task conversation" onClose={() => setOpen(false)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); setOpen(false); }} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
      onClick={event => { if (event.target !== event.currentTarget) return; const rect=event.currentTarget.getBoundingClientRect(); if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)setOpen(false); }}>
    <div className="task-thread-layout">
    <header className="task-thread-header"><div><small>Task conversation</small><h2>{task.title || "Task"}</h2><p>{task.agentName} · {messages.length} messages</p></div>
      <button type="button" className="icon-btn" aria-label="Close task conversation" onClick={() => setOpen(false)}><X size={18}/></button>
    </header>
    <div className="task-thread-status"><PlanTaskState status={task.status} /><span>{working ? "Updates live" : "Task history"}</span></div>
    <div className="task-conversation-messages" ref={thread} aria-live={working ? "polite" : "off"} onScroll={event => { const node=event.currentTarget;follow.current=node.scrollHeight-node.scrollTop-node.clientHeight<64;setShowLatest(!follow.current); }}>
      <div ref={contents}>
      {!messages.length && <p className="field-note">The assignment and its replies appear here.</p>}
      {messages.map(message => <article key={message.id} data-role={message.role}>
        <div><b>{message.role === "user" ? "You" : message.agentName || task.agentName}</b>
          {message.at && <time>{new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>}</div>
        <div className="markdown"><PrismMarkdown>{message.content}</PrismMarkdown></div>
        {!!message.events?.length && <details className="task-thread-tools"><summary>Tool activity · {message.events.length}</summary>{message.events.map((event,index)=><div key={event.id || index}><span>{event.name || event.tool} · {event.status}</span>{event.preview && <pre>{event.preview}</pre>}</div>)}</details>}
        {openDocument && [...new Set((message.events || []).map(event=>event.documentId).filter(Boolean))].map(id=><button type="button" className="text-btn" key={id} onClick={()=>{setOpen(false);openDocument(id);}}>Open artifact</button>)}
      </article>)}
      </div>
    </div>
    {showLatest && <button type="button" className="task-thread-latest" onClick={()=>{follow.current=true;setShowLatest(false);thread.current.scrollTop=thread.current.scrollHeight;}}>Jump to latest</button>}
    {replyTask && <form onSubmit={send}>
      <textarea aria-label="Message about this task" rows={2} maxLength={12000} placeholder={"Follow up with " + (task.agentName || "this agent") + "…"} value={text} onChange={event => setText(event.target.value)} />
      <div><small>{working ? "Waiting for this task to finish" : "Replies stay linked to this task"}</small><button type="submit" className="task-send" aria-label="Send task follow-up" disabled={sending || working || !text.trim()}>{sending ? <LoaderCircle size={15} className="task-spinning" /> : <ArrowUpRight size={15} />}</button></div>
    </form>}
    {error && <p role="status" className="run-error">{error}</p>}
    </div>
    </dialog>
  </section>;
}
