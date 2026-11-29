import { copyText } from "../lib/copy-text";
import {withPersistedRunMemory} from "../lib/persisted-run-memory.mjs";
import { planView } from "../lib/plan-view.mjs";
import { LivePlans } from "./task-plan";
import { useEffect, useState } from "react";
import { Activity, ArrowLeft, ArrowUpRight, BarChart3, Check, Clock3, FileDiff, Play, ShieldCheck, Square, Terminal, X } from "lucide-react";
import { Button, PageHeading, Status } from "./visuals";
import { PatchPreview } from "./change-review";
import { MissionDetails } from "./mission";
import { runInProgress } from "./run-center-client";
import { RightPopup } from "./agent-surfaces";
import { RunDashboard, RunDiagnostics } from "./run-dashboard";

const labels = { queued: "Queued", running: "Running", approval: "Needs approval", completed: "Completed", failed: "Failed", stopped: "Stopped", interrupted: "Interrupted", review: "Needs review", needs_input: "Needs input", blocked: "Blocked", unverified: "Needs verification" };

export function RunCenter({ memories = [], center, openChat, openDocument, keys, connectorKeys, runEval, agents, openRequest, consumeOpenRequest, replyTask, copyTask }) {
  const [analytics, setAnalytics] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailTab,setDetailTab]=useState("plan");
  const [selectedTask,setSelectedTask]=useState(null);
  useEffect(()=>{setDetailTab("plan");setSelectedTask(null);},[center.detail?.id]);
  useEffect(() => {
    if (openRequest?.id && center.detail?.id === openRequest.id) {
      setDetailOpen(true);consumeOpenRequest();
    }
  }, [openRequest, center.detail?.id, consumeOpenRequest]);
  const [checkpoints, setCheckpoints] = useState({});
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const { runs: rawRuns, detail: rawDetail, setDetail, available, act } = center;
  const runs=rawRuns.map(run=>withPersistedRunMemory(run,memories));
  const detail=withPersistedRunMemory(rawDetail,memories);

  const run = detail;
  const plan = planView(run);
  const previewDocument = id => { setDetailOpen(false); openDocument(id); };

  async function request(operation, fields) {
    setBusy(true);
    setNotice(null);
    try { return await act(operation, fields); }
    catch (error) { setNotice({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }

  async function inspect(id) {
    const value = await request("inspect", { id: run.id, checkpointId: id });
    if (value) setCheckpoints(current => ({ ...current, [id]: value.files }));
  }

  async function selectRun(id) {
    const value = await request("get", { id });
    if (value) { setDetail(value.run);setDetailOpen(true); }
  }

  return <section className="management run-center">
    <PageHeading title={analytics ? "Run analytics" : "Run history"}
      action={analytics ? <div className="rc-history-actions">
        <Button onClick={() => setAnalytics(false)}><ArrowLeft size={15} /> Run history</Button>
        <Button onClick={runEval}><Terminal size={15} /> Evals</Button>
      </div> : <Button onClick={() => setAnalytics(true)}><BarChart3 size={15} /> Analytics</Button>} />
    {!detailOpen && <Status message={notice}/>}
    <RunDashboard key={analytics ? "analytics" : "history"} mode={analytics ? "analytics" : "history"}
      runs={runs} agents={agents} available={available} selected={run?.id} select={selectRun}/>
    {detailOpen && run && <RightPopup title="Run details" close={() => setDetailOpen(false)} className="rc-detail-popup">
      <article className="panel run-detail" aria-label="Run details">
        {run ? <>
          <header><div><h2>{run.missionTitle || run.roomTitle}</h2><p>{run.mission ? run.roomTitle + " · " : ""}{run.agent} · {run.model || run.provider}</p></div><span className="run-state" data-state={run.status}>{labels[run.status]}</span></header>
          <div className="action-row">
            {(!run.workflowId || run.workflow?.chatId) && <Button onClick={() => openChat(run.chatId, run.mission ? "mission:" + run.id : run.answer?.id)}><ArrowUpRight size={15} /> {run.questions?.length ? "Answer in chat" : "Open conversation"}</Button>}
            {runInProgress(run) && <Button disabled={busy} onClick={() => void request("stop", { id: run.id })}><Square size={14} /> {run.mission ? "Pause" : "Stop"}</Button>}
            {(["failed", "interrupted", "review"].includes(run.status) || ((run.workflowId || run.mission) && run.status === "stopped") || (run.mission && ["unverified", "needs_input"].includes(run.status))) && !run.uncertain?.length && <Button variant="primary" disabled={busy} onClick={() => void request("resume", { id: run.id, keys, connectorKeys })}><Play size={14} /> Resume</Button>}
          </div>
          <Status message={notice} />
          {plan && <div className="run-detail-tabs" role="tablist" aria-label="Run detail views"><button type="button" role="tab" aria-selected={detailTab === "plan"} onClick={()=>setDetailTab("plan")}>Plan · {plan.mission.tasks.length} tasks</button><button type="button" role="tab" aria-selected={detailTab === "activity"} onClick={()=>setDetailTab("activity")}>Run activity</button></div>}
          {plan && detailTab === "plan" && <LivePlans compact agents={agents} runs={[plan]} selectedRun={run.id} selectedTask={selectedTask} select={(_,id)=>setSelectedTask(id)} copy={copyTask || copyText} loadTask={taskId=>center.request("get_task",{taskId,chatId:run.chatId})} replyTask={replyTask} openDocument={previewDocument}/>}
          {(!plan || detailTab === "activity") && <>
          <RunDiagnostics run={run}/>
          {run.error && <p className="run-error">{run.error}</p>}
          {run.pending && <Button onClick={() => openChat(run.chatId)}>Review approval in chat <ArrowUpRight size={14} /></Button>}
          {run.uncertain?.map(item => <section className="run-evidence" key={item.step}>
            <h3><ShieldCheck size={16} /> {item.title}</h3>
            <p>GemBot stopped before it recorded the result. Check the files or command output before continuing.</p>
            <div className="action-row">
              {item.checkpointId && <Button disabled={busy} onClick={() => void inspect(item.checkpointId)}>Check files</Button>}
              {item.checkpointId && checkpoints[item.checkpointId]?.every(file => file.state === "applied") &&
                <Button disabled={busy} onClick={() => void request("resolve", { id: run.id, step: item.step })}>Use verified result</Button>}
              <Button disabled={busy} onClick={() => {
                if (window.confirm("Have you reviewed what happened? GemBot will continue without repeating this action.")) void request("resolve", { id: run.id, step: item.step, acknowledged: true });
              }}>Mark reviewed</Button>
            </div>
          </section>)}
          {run.checkpoints?.map(item => <section className="run-evidence" key={item.id}>
            <h3><FileDiff size={16} /> File checkpoint</h3>
            <p>{item.paths.join(", ")}</p>
            {checkpoints[item.id] && <ul>{checkpoints[item.id].map(file => <li key={file.path}>{file.path} · {file.state}</li>)}</ul>}
            <div className="action-row"><Button disabled={busy || runInProgress(run)} onClick={() => void inspect(item.id)}>Verify files</Button>
              <Button disabled={busy || runInProgress(run) || item.restored || !item.verified} onClick={async () => {
                if (!window.confirm("Restore the files listed in this checkpoint? GemBot checks for later edits first.")) return;
                const value = await request("restore", { id: run.id, checkpointId: item.id });
                if (value) setCheckpoints(current => ({ ...current, [item.id]: value.files }));
              }}>{item.restored ? "Restored" : "Restore checkpoint"}</Button></div>
          </section>)}
          {run.mission && <MissionDetails key={run.id} run={run} openDocument={previewDocument} request={request} busy={busy} />}
          {run.workflow && !run.mission && <section className="run-evidence"><h3><Activity size={16} /> Plan steps</h3><ol>{run.workflow.steps.map((step, index) => <li key={index}>{step.title} · {step.status === "completed" ? "Completed" : "Pending"}</li>)}</ol></section>}
          {!run.workflow && !run.mission && <section className="run-evidence"><h3><Activity size={16} /> Tool results</h3>
            {!(run.answers?.length ? run.answers : [run.answer]).some(answer => answer?.events?.length) && <p>No tool results yet.</p>}
            {(run.answers?.length ? run.answers : [run.answer]).flatMap(answer => answer?.events || []).map((item, index) => <details className="trace" key={index}><summary>{item.status === "Completed" ? <Check size={14} /> : item.status === "Failed" ? <X size={14} /> : <Clock3 size={14} />}{item.name} · {item.status}{Number.isInteger(item.exitCode) ? " · exit " + item.exitCode : ""}</summary>
              {item.detail && <p>{item.detail}</p>}
              {item.preview && (item.preview.includes("\n@@ ") ? <PatchPreview text={item.preview} label="File diff" /> : <pre>{item.preview}</pre>)}
            </details>)}
          </section>}
          </>}
        </> : <div className="run-empty"><Activity size={28} /><p>Select a run to view its progress and evidence.</p></div>}
      </article>
    </RightPopup>}
  </section>;
}

