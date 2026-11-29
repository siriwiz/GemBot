import { activityEventLabel } from "../lib/activity-labels.mjs";
import { activityIcon } from "./activity-icons";
import { LivePlans } from "./task-plan";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Activity, FileText, FolderOpen, GitBranch, Info, ListChecks, Maximize2, Minimize2, Plus, X } from "lucide-react";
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

function previewTitle(item) {
  return item.document?.title || item.file?.path.split(/[\\/]/u).at(-1) || "Untitled document";
}

function FilePreview({ file, save }) {
  const { path, content, language } = file;
  const syntax = documentSyntax(path, language);
  return <>
    <div className="dock-file-head"><Button onClick={save}><Plus size={15} /> Save document</Button></div>
    <div className="dock-content dock-file-preview">
      {syntax === "svg" ? <SvgPreview source={content} title={path} />
        : language === "code" ? <CodeCard source={content} language={syntax} />
        : language === "html" ? <HtmlPreview source={content} title={path} />
        : ["csv", "tsv"].includes(language) ? <TablePreview source={content} language={language} />
        : language === "markdown" ? <div className="markdown"><PrismMarkdown>{content}</PrismMarkdown></div>
        : <pre>{content}</pre>}
    </div>
  </>;
}

export function WorkspaceDock({ run, tab, hidden, width, setWidth, previews, activePreview, selectPreview, closePreview, create, close, save, remember, project, api, openFile, configure, chat, livePlans, jump, details }) {
  const [expanded, setExpanded] = useState(false);
  const dirtyDocuments = useRef(new Set());
  const markDirty = useCallback((id, dirty) => {
    if (dirty) dirtyDocuments.current.add(id);
    else dirtyDocuments.current.delete(id);
  }, []);
  const tabPrefix = useId();
  const tabStrip = useRef(null);
  const tabId = id => tabPrefix + "-" + encodeURIComponent(id);
  const [dragging, setDragging] = useState(false);
  const aside = useRef(null);
  const planClose = useRef(null);
  planClose.current = close;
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
  function closeTab(item, index) {
    if (dirtyDocuments.current.has(item.documentId) && !window.confirm("Discard the unsaved edits to " + previewTitle(item) + "?")) return;
    dirtyDocuments.current.delete(item.documentId);
    if (item.id === activePreview) {
      const neighbor = previews[index + 1] || previews[index - 1];
      if (neighbor) window.document.getElementById(tabId(neighbor.id))?.focus({ preventScroll: true });
    }
    closePreview(item.id);
  }

  function navigateTabs(event, index) {
    const last = previews.length - 1;
    if (event.key === "Delete") {
      event.preventDefault();
      closeTab(previews[index], index);
      return;
    }
    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault();
    const { id } = previews[next];
    selectPreview(id);
    window.document.getElementById(tabId(id))?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (hidden) return;
    tabStrip.current?.querySelector('[aria-selected="true"]')?.parentElement.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activePreview, hidden]);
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
  return <>{tab === "plans" && <div className="overlay plan-popup-backdrop" onClick={() => change(close)} aria-hidden="true"/>}<aside ref={aside} hidden={hidden} className={"studio-inspector workspace-dock" + (tab === "plans" ? " plan-popup" : tab === "canvas" ? " document-preview-dock" : "") + (expanded ? " dock-expanded" : "") + (dragging ? " dock-dragging" : "")} style={{ "--dock-width": (width || preferredWidth) + "px" }} role={tab === "plans" ? "dialog" : undefined} aria-modal={tab === "plans" ? true : undefined} aria-label={tab === "plans" ? "Plan details" : "Document preview"}>
    <div role="separator" tabIndex={0} aria-orientation="vertical" aria-valuemin={minWidth} aria-valuenow={width || preferredWidth} aria-label="Resize side panel" className="dock-resize"
      onPointerDown={start} onPointerMove={event => { if (drag.current) resize(drag.current.width + drag.current.x - event.clientX); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onDoubleClick={() => resize(preferredWidth)}
      onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        resize(event.key === "Home" ? minWidth : event.key === "End" ? maxWidth() : aside.current.getBoundingClientRect().width + (event.key === "ArrowLeft" ? 24 : -24));
      }}><span /></div>
    <header className="dock-top">
      {tab === "canvas" ? <div className="preview-file-tabs" ref={tabStrip} role="tablist" aria-label="Open previews">
        {previews.map((item, index) => {
          const selected = item.id === activePreview;
          const title = previewTitle(item);
          const id = tabId(item.id);
          return <div className="preview-file-tab" data-active={selected} role="presentation" key={item.id}>
            <button type="button" id={id} role="tab" tabIndex={selected ? 0 : -1} aria-selected={selected} aria-controls={id + "-panel"}
              title={item.file?.path || title} onClick={() => selectPreview(item.id)} onKeyDown={event => navigateTabs(event, index)}>
              <FileText size={14} aria-hidden="true" /><span>{title}</span>
            </button>
            <button type="button" className="preview-tab-close" aria-label={"Close " + title} tabIndex={selected ? 0 : -1} onClick={() => closeTab(item, index)}><X size={13}/></button>
          </div>;
        })}
      </div> : <div className="artifact-view-title"><FileText size={17}/><strong>{tabs.find(item=>item.id===tab)?.label || "Preview"}</strong></div>}
      <div className="dock-controls">
        <button type="button" className="icon-btn dock-expand" title={expanded ? "Restore width" : "Expand preview"} aria-label={expanded ? "Restore width" : "Expand preview"} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
        <button type="button" className="icon-btn" title="Close preview" aria-label="Close preview" onClick={close}><X size={17} /></button>
      </div>
    </header>
    {tab === "canvas" && previews.map(item => <div className="dock-view dock-canvas-view" role="tabpanel" key={item.id} hidden={item.id !== activePreview}
      id={tabId(item.id) + "-panel"} aria-labelledby={tabId(item.id)}>
      {item.document ? <CanvasPanel document={item.document} onDirty={markDirty} save={save} remember={remember} />
        : <FilePreview file={item.file} save={() => {
          const { path, content, language, chatId } = item.file;
          create(path, content, language, chatId, { chatId, path });
          closePreview(item.id);
        }} />}
    </div>)}
    {tab === "files" && <div className="dock-view dock-content"><ProjectBrowser key={project?.projectFolder} project={project} api={api} openFile={openFile} configure={configure} compact /></div>}
    {tab === "changes" && <div className="dock-view"><ProjectChanges key={project?.projectFolder} project={project} api={api} configure={configure} /></div>}
    {tab === "plans" && <div className="dock-view">{livePlans.runs.length ? <LivePlans {...livePlans} /> : <div className="dock-empty"><ListChecks size={24} /><strong>ยังไม่มีแผนงานในห้องนี้</strong><p>ขอให้ agent วางแผนและเริ่มทำงานเป็นขั้นตอนได้จากแชต</p></div>}</div>}
    {tab === "activity" && <div className="dock-view"><ProjectJobsPanel key={project?.projectFolder} project={project} api={api} /><ActivityLog chat={chat} jump={jump} run={run} /></div>}
    {tab === "room" && <div className="dock-view"><div className="dock-content">{details}</div></div>}
  </aside></>;
}
