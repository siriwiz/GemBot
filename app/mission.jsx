import { useState } from "react";
import { ArrowUpRight, Check, ChevronRight, FileText, GitBranch, Play, RotateCcw, ShieldCheck, Square } from "lucide-react";
import { Button, Dialog, Status } from "./visuals";


const roles = [["builder", "Builder"], ["reviewer", "Reviewer"], ["qa", "QA"]];
const dataPath = goal => goal.match(/[\p{L}\p{N}_./\\-]+\.csv\b/iu)?.[0] || "";

export function missionDefaults(room, goal) {
  const csvPath = dataPath(goal);
  const kind = csvPath && /(?:\b(?:html|chart|report)\b|กราฟ|รายงาน)/iu.test(goal) ? "csv" : "general";
  return { form: { goal, kind, csvPath, column: "", minutes: 30, maxRepairs: 2, tokenBudget: null },
    team: { builder: "builder", reviewer: "reviewer", qa: "qa", ...room.missionTeam } };
}

export function MissionDialog({ room, draft, agents, close, plan, start }) {
  const defaults = missionDefaults(room, draft);
  const [form, setForm] = useState(defaults.form);
  const [team, setTeam] = useState(defaults.team);
  const [tasks, setTasks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const patch = values => { setForm(current => ({ ...current, ...values })); setTasks(null); };
  const changeTask = (id, prompt) => setTasks(current => current.map(task => task.id === id ? { ...task, prompt } : task));
  async function submit(event, run) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (run) await start({ ...form, tasks }, team);
      else setTasks(await plan(form, team));
    } catch (error) { setError({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }

  return <Dialog title="New Mission" close={close} wide>
    <form className="dialog-form mission-form" onSubmit={event => void submit(event, Boolean(tasks))}>
      <div className="mission-context"><GitBranch size={18} /><div><strong>{room.title}</strong><small>{room.projectFolder}</small></div></div>
      <label>Goal<textarea autoFocus rows={4} required maxLength={8000} value={form.goal} onChange={event => patch({ goal: event.target.value, csvPath: form.csvPath || dataPath(event.target.value) })} placeholder="What should the team deliver? Include files and checks if you know them." /></label>
      <div className="form-columns">
        <label>Mission type<select value={form.kind} onChange={event => patch({ kind: event.target.value })}>
          <option value="general">Custom Local Work</option><option value="csv">Verified CSV report</option>
        </select></label>
        <label>Time budget · minutes<input type="number" min={1} max={180} required value={form.minutes} onChange={event => patch({ minutes: Number(event.target.value) })} /></label>
      </div>
      {form.kind === "csv" && <div className="form-columns">
        <label>Source CSV<input required value={form.csvPath} onChange={event => patch({ csvPath: event.target.value })} placeholder="sales.csv" /></label>
        <label>Numeric column<input value={form.column} onChange={event => patch({ column: event.target.value })} placeholder="Auto-detect" /></label>
        <small className="field-note">Start authorizes a new output folder for the report and verification record in this workspace.</small>
      </div>}
      <details className="mission-options">
        <summary><ChevronRight size={15} /> Team and limits</summary>
        <div className="mission-team">{roles.map(([id, name]) => <label key={id}>{name}<select aria-label={name + " agent"} value={team[id]} onChange={event => { setTeam({ ...team, [id]: event.target.value }); setTasks(null); }}>
          {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select></label>)}</div>
        <div className="form-columns">
          <label>Repair attempts<input type="number" min={0} max={4} required value={form.maxRepairs} onChange={event => patch({ maxRepairs: Number(event.target.value) })} /></label>
          <label>Token budget · optional<input type="number" min={1000} max={500000} step={1000} value={form.tokenBudget ?? ""} placeholder="Unlimited" onChange={event => patch({ tokenBudget: event.target.value === "" ? null : Number(event.target.value) })} /></label>
        </div>
      </details>
      {tasks && <section className="mission-plan" aria-label="Mission plan">
        <h3>Mission plan</h3>
        <ol>{tasks.map(task => <li key={task.id}><details open={form.kind === "general" ? undefined : false}>
          <summary><strong>{task.title}</strong><span>{roles.find(([id]) => id === task.role)?.[1]}</span></summary>
          <p>{task.dependsOn.length ? "After " + task.dependsOn.map(id => tasks.find(item => item.id === id)?.title).join(", ") : "Ready at start"}</p>
          {form.kind === "general" ? <label>Instructions<textarea value={task.prompt} rows={3} maxLength={4000} required onChange={event => changeTask(task.id, event.target.value)} /></label> : null}
        </details></li>)}</ol>
      </section>}
      <Status message={error} />
      <div className="dialog-actions"><Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}><Play size={15} />{busy ? (tasks ? "Starting…" : "Planning…") : tasks ? "Start Mission" : "Build plan"}</Button>
      </div>
    </form>
  </Dialog>;
}

function MissionGraph({ tasks }) {
  const ranks = new Map();
  for (let pass = 0; pass < tasks.length && ranks.size < tasks.length; pass++) {
    for (const task of tasks) if (!ranks.has(task.id) && task.dependsOn.every(id => ranks.has(id))) {
      ranks.set(task.id, task.dependsOn.length ? Math.max(...task.dependsOn.map(id => ranks.get(id))) + 1 : 0);
    }
  }
  return <div className="mission-graph" role="group" aria-label="Dependency graph">
    {Array.from({ length: Math.max(...ranks.values()) + 1 }, (_, rank) => <div className="mission-rank" key={rank}>
      {tasks.filter(task => ranks.get(task.id) === rank).map(task => <a key={task.id} href={"#mission-" + task.id} data-state={task.status}>
        <strong>{task.title}</strong><small>{task.agentName || roles.find(([id]) => task.role === id)?.[1]}</small>
      </a>)}
    </div>)}
  </div>;
}

export function MissionDetails({ run, openDocument, request, busy, inline = false }) {
  const [editTask, setEditTask] = useState(null);
  const { mission } = run;
  const labels = { pending: "Waiting", running: "Running", completed: "Complete", failed: "Needs attention" };
  const tokenCount = run.usage?.reduce((sum, row) => sum + (row.totalTokens || (row.promptTokens || 0) + (row.completionTokens || 0)), 0) || 0;
  const changing = ["general", "plan", "workflow"].includes(mission.kind) && ["stopped", "failed", "needs_input", "unverified"].includes(run.status);
  const duration = Math.max(0, Math.floor(((mission.completedAt || run.updatedAt) - (mission.beganAt || run.startedAt)) / 1000));
  return <div className="mission-details">
    <section className="run-evidence">
      <h3><GitBranch size={17} /> Mission plan</h3>
      {!inline && <p className="mission-goal">{mission.goal}</p>}
      <div className="mission-metrics"><span>{mission.tasks.filter(task => task.status === "completed").length}/{mission.tasks.length} tasks</span>
        <span>{Math.floor(duration / 60)}m {duration % 60}s</span><span>{tokenCount.toLocaleString()} tokens</span><span>{mission.repairs}/{mission.maxRepairs} repairs</span></div>
      <MissionGraph tasks={mission.tasks} />
      <ol className="mission-tasks">{mission.tasks.map(task => <li key={task.id} id={"mission-" + task.id} data-state={task.status}>
        <details><summary><strong>{task.title}</strong><small>{task.agentName || roles.find(([id]) => id === task.role)?.[1]}</small><span>{labels[task.status]}</span></summary>
          <p>{task.dependsOn.length ? "After " + task.dependsOn.map(id => mission.tasks.find(item => item.id === id)?.title).join(", ") : "Independent task"}</p>
          {task.summary && <p className="mission-goal">{task.summary}</p>}
          {task.files?.length > 0 && <p>{task.files.join(", ")}</p>}
          {task.evidence?.map((event, index) => <p key={index}>{event.name} · {event.status}{Number.isInteger(event.exitCode) ? " · exit " + event.exitCode : ""}{event.detail ? " · " + event.detail : ""}</p>)}
          {changing && task.status !== "completed" && (editTask?.id === task.id ?
            <form onSubmit={async event => { event.preventDefault(); if (await request("revise_mission", { id: run.id, taskId: task.id, prompt: editTask.prompt })) setEditTask(null); }}>
              <label>Task instructions<textarea required value={editTask.prompt} onChange={event => setEditTask({ ...editTask, prompt: event.target.value })} rows={3} /></label>
              <Button type="submit" disabled={busy}>Save instructions</Button>
            </form> : <Button onClick={() => setEditTask({ id: task.id, prompt: task.prompt })}>Edit instructions</Button>)}
        </details>
      </li>)}</ol>
      {run.status === "unverified" && (/budget was reached/i.test(run.error || "") || (Number.isFinite(mission.tokenBudget) && tokenCount >= mission.tokenBudget)) && <Button disabled={busy} onClick={() => void request("extend_mission", { id: run.id })}>{/time budget/i.test(run.error) ? "Add 15 minutes" : "Add 25,000 tokens"}</Button>}
      {Number.isFinite(mission.tokenBudget) && <Button disabled={busy} onClick={() => void request("remove_token_budget", { id: run.id })}>Remove token limit</Button>}
      {mission.lastCorrection && <p><RotateCcw size={14} /> {mission.lastCorrection}</p>}
    </section>
    {mission.verification && <section className="run-evidence"><h3><ShieldCheck size={17} /> QA verification</h3>
      <p>{mission.verification.passed ? "Passed" : "Needs correction"} · {mission.verification.rows} rows · Total {mission.verification.total}</p>
    </section>}
    {!inline && <MissionDelivery mission={mission} openDocument={openDocument} />}
  </div>;
}


function MissionDelivery({ mission, openDocument }) {
  if (!mission.delivery?.length) return null;
  return <section className="run-evidence"><h3><Check size={17} /> Final Delivery</h3>
    <ul className="mission-delivery">{mission.delivery.map(item => <li key={item.path}><FileText size={15} /><div><strong>{item.title}</strong><small>{item.path}</small></div>
      <Button onClick={() => openDocument(item.documentId)}><ArrowUpRight size={14} /> Open in Canvas</Button></li>)}</ul>
  </section>;
}

export function ChatMission({ run, openDocument, act, openRun, openPlan }) {
  const [planOpen, setPlanOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { mission, pending } = run;
  const labels = { queued: "Queued", running: "Working", approval: "Needs approval", completed: run.mission.delivery?.length ? "Delivered" : "Complete", failed: "Failed", stopped: "Paused", interrupted: "Interrupted", review: "Needs review", needs_input: "Needs input", blocked: "Blocked", unverified: "Needs verification" };
  const running = ["queued", "running", "approval"].includes(run.status);
  const resumable = ["stopped", "failed", "interrupted", "needs_input", "unverified", "review"].includes(run.status) && !run.uncertain?.length;
  const completed = mission.tasks.filter(task => task.status === "completed").length;
  const activeTasks = mission.tasks.filter(task => task.status === "running");
  const kind = ["plan", "workflow"].includes(mission.kind) ? "Plan" : mission.kind === "collaboration" ? "Team work" : mission.kind === "task" ? "Task" : "Mission";
  async function request(operation, params) {
    setBusy(true);
    try { return await act(operation, params); }
    catch { return null; }
    finally { setBusy(false); }
  }
  return <section className="chat-mission pixel-card" data-state={run.status} aria-label="Mission result">
    <header className="chat-mission-header">
      <div className="chat-mission-icon"><GitBranch size={18} /></div>
      <div className="chat-mission-title">
        <small>{kind}</small><strong title={mission.goal}>{mission.goal.split("\n")[0].slice(0, 110)}</strong>
      </div>
      <span className="run-state" data-state={run.status} role="status">{labels[run.status] || run.status}</span>
    </header>
    <div className="chat-mission-progressline"><span>{completed} of {mission.tasks.length} tasks complete</span>
      <button type="button" className="text-btn" onClick={openPlan}>View plan <ArrowUpRight size={13} /></button>
    </div>
    <div className="chat-task-track" role="progressbar" aria-label="Mission tasks completed" aria-valuemin={0} aria-valuenow={completed} aria-valuemax={mission.tasks.length}>
      {mission.tasks.map(task => <i key={task.id} title={task.title} data-status={task.status} />)}
    </div>
    {!!activeTasks.length && <div className="chat-task-activity" aria-live="polite">{activeTasks.map(task => <div key={task.id}>
      <i aria-hidden="true" /><span><b>{task.agentName || task.role}</b><small>{task.title}</small></span><em>{run.status === "approval" ? "Awaiting approval" : "Working"}</em>
    </div>)}</div>}
    {run.error && <p className="run-error" role="status">{run.error}</p>}
    <MissionDelivery mission={mission} openDocument={openDocument} />
    <details className="chat-mission-plan" onToggle={event => {
      if (event.target === event.currentTarget) setPlanOpen(event.currentTarget.open);
    }}>
      <summary><ChevronRight size={15} /> Plan and activity</summary>
      {planOpen && <MissionDetails run={run} inline openDocument={openDocument} request={request} busy={busy} />}
    </details>
    <footer className="chat-mission-actions">
      {running && <Button disabled={busy} onClick={() => void request("stop", { id: run.id })}><Square size={14} /> Pause</Button>}
      {resumable && <Button disabled={busy} onClick={() => void request("resume", { id: run.id })}><Play size={14} /> Resume</Button>}
      <button type="button" className="text-btn" onClick={() => openRun(run.id)}>Run details <ArrowUpRight size={13} /></button>
    </footer>
  </section>;
}
