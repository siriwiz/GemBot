import { activityEventLabel } from "../lib/activity-labels.mjs";
import { activityIcon } from "./activity-icons";
import { PixelBanner } from "./pixel-banner";
import { LivePlans } from "./task-plan";
import { useEffect, useRef, useState } from "react";
import { Activity, ArrowDown, Blocks, ChevronRight, Circle, CircleCheck, FileText, FolderOpen, GitBranch, Info, ListChecks, Maximize2, Minimize2, Plus, X } from "lucide-react";
import { ProjectBrowser, ProjectChanges } from "./drive";
import { ProjectJobsPanel } from "./project-jobs";
import { CanvasPanel } from "./library";
import { HtmlPreview } from "./html-preview";
import { PrismMarkdown } from "./markdown";
import { TablePreview } from "./project-tools";
import { SvgPreview } from "./document-source";
import { CodeCard } from "./code-card";
import { documentSyntax } from "../lib/code-highlight.mjs";
import { RunPulse } from "./run-usage";
import { Button } from "./visuals";

const minWidth = 320;
const defaultWidth = 480;
const tabs = [
  { id: "canvas", label: "Canvas", icon: FileText },
  { id: "files", label: "Files", icon: FolderOpen },
  { id: "changes", label: "Changes", icon: GitBranch },
  { id: "plans", label: "Plans", icon: ListChecks },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "room", label: "Details", icon: Info },
];

export function isDockTab(tab) {
  return tabs.some(item => item.id === tab);
}

function ActivityLog({ chat, jump, run }) {
  const activity = (chat?.messages || []).flatMap((message, index) => (message.events || []).map((event, eventIndex) => ({
    event, index, eventIndex, message,
  }))).reverse();
  if (!activity.length && !run) return <div className="dock-empty"><Activity size={24} /><strong>No tool activity yet</strong><p>Tool calls and their results appear here as agents work.</p></div>;
  return <div className="dock-content">
    <div className="dock-section-head"><h3>Tool activity</h3>{run ? <span className="pill"><RunPulse phase={run.phase} />{run.phase === "approval" ? "Awaiting approval" : "In progress"}</span> : <span className="pill">{activity.length}</span>}</div>
    {activity.map(({ event, index, eventIndex, message }) => {
      const Icon = activityIcon(event);
      return <details className="dock-event trace" key={index + ":" + eventIndex}>
        <summary><Icon size={14} strokeWidth={1.65} aria-hidden="true"/><strong>{activityEventLabel(event)}</strong><span>{event.status}</span></summary>
        <div>{event.detail && <p>{event.detail}</p>}
          {Number.isFinite(event.exitCode) && <small>Exit code {event.exitCode}</small>}
          {event.preview && <pre>{event.preview}</pre>}
          <button type="button" className="text-btn" onClick={() => jump(chat.id, message.id || "legacy:" + index)}>Go to message</button>
        </div>
      </details>;
    })}
  </div>;
}

export function WorkspaceDock({ run, tab, setTab, width, setWidth, closeRequest, items, document, preview, closePreview, scope, create, open, close, save, propose, remember, project, api, openFile, configure, chat, livePlans, jump, details }) {
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [dragging, setDragging] = useState(false);
  const aside = useRef(null);
  const planClose = useRef(null);
  planClose.current = () => change(close);
  const drag = useRef(null);
  const maxWidth = () => {
    const available = tab === "canvas" && window.innerWidth > 1100 ? (aside.current?.parentElement.clientWidth || window.innerWidth) - 400 : window.innerWidth - 32;
    return Math.max(minWidth, Math.min(1000, available));
  };
  function resize(value) {
    setWidth(Math.max(minWidth, Math.min(maxWidth(), value)));
    setExpanded(false);
  }
  function start(event) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    drag.current = { x: event.clientX, width: aside.current.getBoundingClientRect().width };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function end() {
    drag.current = null;
    setDragging(false);
  }
  function change(action) {
    if (dirty && !window.confirm("Discard the unsaved Canvas edits?")) return;
    setDirty(false);
    action();
  }
  useEffect(() => {
    closeRequest.current = next => change(typeof next === "function" ? next : close);
    return () => { closeRequest.current = null; };
  });
  useEffect(() => {
    if (!dragging) return;
    const previous = window.document.body.style.cursor;
    window.document.body.style.cursor = "col-resize";
    return () => { window.document.body.style.cursor = previous; };
  }, [dragging]);

  useEffect(() => {
    if (tab !== "plans") return;
    const previous = window.document.activeElement;
    aside.current?.querySelector("button")?.focus({ preventScroll: true });
    function onKey(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        planClose.current();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = [...aside.current.querySelectorAll('button:not(:disabled),input,select,textarea,a[href],[tabindex="0"]')]
        .filter(element => element.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && window.document.activeElement === first) { event.preventDefault();last?.focus(); }
      else if (!event.shiftKey && window.document.activeElement === last) { event.preventDefault();first?.focus(); }
    }
    window.document.addEventListener("keydown", onKey, true);
    return () => {
      window.document.removeEventListener("keydown", onKey, true);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [tab]);

  const preferredWidth = tab === "canvas" ? 640 : defaultWidth;
  const previewTitle = preview?.path || document?.title || "Document preview";
  const visible = tabs.filter(item => item.id !== "room" || chat);
  return <>{tab === "plans" && <div className="overlay plan-popup-backdrop" onClick={() => change(close)} aria-hidden="true"/>}<aside ref={aside} className={"studio-inspector workspace-dock" + (tab === "plans" ? " plan-popup" : tab === "canvas" ? " document-preview-dock" : "") + (expanded ? " dock-expanded" : "") + (dragging ? " dock-dragging" : "")} style={{ "--dock-width": (width || preferredWidth) + "px" }} role={tab === "plans" ? "dialog" : undefined} aria-modal={tab === "plans" ? true : undefined} aria-label={tab === "plans" ? "Plan details" : "Document preview"}>
    <div role="separator" tabIndex={0} aria-orientation="vertical" aria-valuemin={minWidth} aria-valuenow={width || preferredWidth} aria-label="Resize side panel" className="dock-resize"
      onPointerDown={start} onPointerMove={event => { if (drag.current) resize(drag.current.width + drag.current.x - event.clientX); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onDoubleClick={() => resize(preferredWidth)}
      onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        resize(event.key === "Home" ? minWidth : event.key === "End" ? maxWidth() : aside.current.getBoundingClientRect().width + (event.key === "ArrowLeft" ? 24 : -24));
      }}><span /></div>
    <header className="dock-top">{tab === "canvas" && <PixelBanner color="blue"/>}
      {tab === "canvas" ? <div className="artifact-view-title"><span className="document-title-icon"><FileText size={18}/></span><div><small>DOCUMENT PREVIEW</small><strong title={previewTitle}>{previewTitle}</strong></div></div> : <div className="artifact-view-title"><FileText size={17}/><strong>{tabs.find(item=>item.id===tab)?.label || "Preview"}</strong></div>}
      <div className="dock-controls">
        <button type="button" className="icon-btn dock-expand" title={expanded ? "Restore width" : "Expand preview"} aria-label={expanded ? "Restore width" : "Expand preview"} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
        <button type="button" className="icon-btn" title="Close preview" aria-label="Close preview" onClick={() => change(close)}><X size={17} /></button>
      </div>
    </header>
    <div className="dock-view dock-canvas-view" hidden={tab !== "canvas"}>
      {preview ? <>
        <div className="dock-file-head"><FileText size={17} /><strong title={preview.path}>{preview.path}</strong><Button onClick={() => change(() => { create(preview.path, preview.content, preview.language, preview.chatId, { chatId: preview.chatId, path: preview.path }); closePreview(); })}><Plus size={15} /> Save document</Button><button type="button" className="icon-btn" aria-label="Close file preview" onClick={closePreview}><X size={15} /></button></div>
        <div className="dock-content dock-file-preview">{documentSyntax(preview.path, preview.language) === "svg" ? <SvgPreview source={preview.content} title={preview.path} /> : preview.language === "code" ? <CodeCard source={preview.content} language={documentSyntax(preview.path, preview.language)} /> : preview.language === "html" ? <HtmlPreview source={preview.content} title={preview.path} /> : ["csv", "tsv"].includes(preview.language) ? <TablePreview source={preview.content} language={preview.language} /> : preview.language === "markdown" ? <div className="markdown"><PrismMarkdown>{preview.content}</PrismMarkdown></div> : <pre>{preview.content}</pre>}</div>
      </> : <>
        <div className="canvas-document-bar">
          <label><span title={scope}>{scope}</span>
            <select aria-label="Document" value={document?.id || ""} onChange={event => { if (event.target.value) change(() => open(event.target.value)); }}>
              {!document && <option value="">Select a document…</option>}
              {items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <button type="button" className="icon-btn" title="New Document" aria-label="New Document" onClick={() => change(() => create("Untitled document"))}><Plus size={18} /></button>
        </div>
        {document ? <CanvasPanel key={document.id} document={document} onDirty={setDirty} save={save} propose={propose} remember={remember} />
          : <div className="dock-empty"><FileText size={25} /><strong>{items.length ? "Choose a Document" : "No Documents yet"}</strong>
            <p>Create a document or open an agent’s output alongside the chat.</p><Button variant="primary" onClick={() => create("Untitled document")}><Plus size={16} /> New document</Button></div>}
      </>}
    </div>
    {tab === "files" && <div className="dock-view dock-content"><ProjectBrowser key={project?.projectFolder} project={project} api={api} openFile={(...args) => change(() => openFile(...args))} configure={configure} compact /></div>}
    {tab === "changes" && <div className="dock-view"><ProjectChanges key={project?.projectFolder} project={project} api={api} configure={configure} /></div>}
    {tab === "plans" && <div className="dock-view">{livePlans.runs.length ? <LivePlans {...livePlans} /> : <div className="dock-empty"><ListChecks size={24} /><strong>ยังไม่มีแผนงานในห้องนี้</strong><p>ขอให้ agent วางแผนและเริ่มทำงานเป็นขั้นตอนได้จากแชต</p></div>}</div>}
    {tab === "activity" && <div className="dock-view"><ProjectJobsPanel key={project?.projectFolder} project={project} api={api} /><ActivityLog chat={chat} jump={jump} run={run} /></div>}
    {tab === "room" && <div className="dock-view"><div className="dock-content">{details}</div></div>}
  </aside></>;
}
