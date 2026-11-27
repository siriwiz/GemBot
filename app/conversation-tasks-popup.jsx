import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, ChevronRight, Clock3, ListChecks, X } from "lucide-react";
import { AgentAvatar } from "./agent-profile";
import { PixelLoader, PixelLoadingField } from "./agent-activity";
import { agentHandle } from "../lib/agent-identity.mjs";
import { conversationRuns, conversationTaskRows, taskCategory, taskElapsed } from "../lib/conversation-task-list.mjs";
import "./conversation-tasks-popup.css";

const tabs = [["running", "Running"], ["waiting", "Waiting"], ["completed", "Completed"]];
const labels = { pending: "Pending", queued: "Queued", waiting: "Waiting for colleague", approval: "Awaiting approval", needs_input: "Needs your input", blocked: "Blocked", review: "Needs review", unverified: "Needs verification", failed: "Failed", interrupted: "Interrupted", stopped: "Stopped", changes_requested: "Changes requested", running: "Running", completed: "Completed" };

export function ConversationTasksPopup({ chat, runs, agents, anchor, load, openPlan, openRun, openRunCenter, close }) {
  const popup = useRef(null), loadRef = useRef(load), closeRef = useRef(close);
  loadRef.current = load; closeRef.current = close;
  const [details, setDetails] = useState({}), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState(null), [now, setNow] = useState(Date.now());
  const recorded = useMemo(() => conversationRuns(chat, runs), [chat, runs]);
  const wanted = recorded.filter(run => run.taskProgress && !run.teamPlan && !run.mission && (!details[run.id] || (details[run.id].revision || 0) < (run.revision || 0))).slice(0, 30);
  const signature = wanted.map(run => run.id + ":" + run.revision).join("|");
  useEffect(() => {
    let disposed = false;
    async function hydrate() {
      setError("");
      for (let start = 0; start < wanted.length && !disposed; start += 3) {
        const results = await Promise.allSettled(wanted.slice(start, start + 3).map(run => loadRef.current(run.id)));
        if (disposed) return;
        setDetails(previous => ({ ...previous, ...Object.fromEntries(results.filter(result => result.status === "fulfilled").map(({ value }) => { const run = value.run || value; return [run.id, run]; })) }));
        if (results.some(result => result.status === "rejected")) setError("Some task details could not be loaded.");
      }
    }
    hydrate();
    return () => { disposed = true; };
  }, [signature, retry]);
  const rows = conversationTaskRows(recorded.map(run => details[run.id] && (details[run.id].revision || 0) >= (run.revision || 0) ? details[run.id] : run));
  const counts = Object.fromEntries(tabs.map(([key]) => [key, rows.filter(row => taskCategory(row.status) === key).length]));
  const selected = filter || (counts.running ? "running" : counts.waiting ? "waiting" : "completed");
  useEffect(() => { if (!counts.running) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [Boolean(counts.running)]);
  useLayoutEffect(() => {
    const panel = popup.current;
    if (!panel) return;
    const previous = document.activeElement;
    function position() {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const view = window.visualViewport, left = (view?.offsetLeft || 0) + 8, top = (view?.offsetTop || 0) + 8;
      const right = left + (view?.width || innerWidth) - 16, bottom = top + (view?.height || innerHeight) - 16;
      panel.style.left = Math.max(left, Math.min(rect.right - panel.offsetWidth, right - panel.offsetWidth)) + "px";
      panel.style.top = Math.max(top, Math.min(rect.bottom + 10, bottom - panel.offsetHeight)) + "px";
    }
    function outside(event) { if (!panel.contains(event.target) && !anchor.current?.contains(event.target)) closeRef.current(); }
    function key(event) { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeRef.current(); } }
    position(); panel.focus({ preventScroll: true });
    const observer = new ResizeObserver(position); observer.observe(panel);
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", key, true); window.addEventListener("resize", position); window.visualViewport?.addEventListener("resize", position);
    return () => { observer.disconnect(); document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key, true); window.removeEventListener("resize", position); window.visualViewport?.removeEventListener("resize", position); if (panel.contains(document.activeElement) || document.activeElement === document.body) previous?.isConnected && previous.focus({ preventScroll: true }); };
  }, [anchor]);
  const host = typeof document !== "undefined" ? document.querySelector(".studio") : null;
  if (!host) return null;
  return createPortal(<section ref={popup} tabIndex={-1} className="conversation-tasks-popup" role="dialog" aria-label="Conversation tasks">
    <header><div><strong>Conversation tasks</strong><small>{chat.direct ? "Agent chat" : chat.kind === "chat" ? "Chat" : "Room"} · {chat.title}</small></div><button type="button" className="icon-btn" aria-label="Close conversation tasks" onClick={close}><X size={17}/></button></header>
    <div className="ct-tabs" role="tablist" aria-label="Task status" onKeyDown={event => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault(); const index = tabs.findIndex(([key]) => key === selected); const next = event.key === "Home" ? 0 : event.key === "End" ? 2 : (index + (event.key === "ArrowRight" ? 1 : 2)) % 3; setFilter(tabs[next][0]); event.currentTarget.querySelectorAll("button")[next].focus(); }}>
      {tabs.map(([key, title]) => <button key={key} type="button" role="tab" aria-selected={selected === key} tabIndex={selected === key ? 0 : -1} onClick={() => setFilter(key)}>{title}<span>{counts[key]}</span></button>)}
    </div>
    <div className="ct-list" role="tabpanel" aria-label={tabs.find(([key]) => key === selected)[1] + " tasks"}>
      {rows.filter(row => taskCategory(row.status) === selected).map(row => {
        const agent = agents.find(agent => agent.id === row.agentId) || { name: row.agentName || "Agent", icon: "spark", color: "blue" };
        const running = row.status === "running";
        const elapsed = taskElapsed(row, now);
        return <button type="button" key={row.id} className="ct-row" data-status={row.status} onClick={() => { close(); row.taskId ? openPlan(row.runId, row.taskId) : openRun(row.runId); }}>
          {running && <PixelLoadingField color={agent.color}/>}
          <AgentAvatar agent={agent} size="small"/><span className="ct-copy"><strong>{row.title}</strong><small>@{agentHandle(agent)}{elapsed && <><span>·</span>{elapsed}</>}</small></span>
          <span className="ct-state">{running ? <PixelLoader small color={agent.color} phase={row.phase}/> : row.status === "completed" ? <Check size={13}/> : <Clock3 size={13}/>}<small>{labels[row.status] || row.status}</small></span><ChevronRight size={13}/>
        </button>;
      })}
      {!counts[selected] && <div className="ct-empty"><ListChecks size={22}/><strong>{rows.length ? "No " + selected + " tasks" : "No tasks yet"}</strong><p>{rows.length ? "Tasks appear here as their status changes." : "Work from this conversation will appear here."}</p></div>}
    </div>
    {error && <div className="ct-error" role="status">{error}<button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
    <footer><span>{rows.length} {rows.length === 1 ? "task" : "tasks"} in this conversation</span><button type="button" onClick={openRunCenter}>Run history<ArrowUpRight size={13}/></button></footer>
  </section>, host);
}
