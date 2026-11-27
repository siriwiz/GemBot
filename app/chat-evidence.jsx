import { chatImageSource } from "../lib/chat-image.mjs";
import { useContext, useRef, useState } from "react";
import { FileIcon as UntitledFileIcon } from "@untitledui/file-icons";
import { StudioTheme } from "./studio-theme";
import { activityEventLabel } from "../lib/activity-labels.mjs";
import { activityIcon } from "./activity-icons";
import { activityTimeline } from "../lib/thought-timeline.mjs";
import { CodeCard } from "./code-card";
import { Activity, ArrowDownToLine, ArrowUpRight, BookOpen, Brain, Check, ChevronRight, CircleAlert, FileDiff, FileText, ShieldCheck, Terminal, Lightbulb, X, ZoomIn } from "lucide-react";
import { PatchPreview } from "./change-review";
import { messageFileChanges } from "../lib/chat-changes.mjs";

export function ChatDisclosure({ icon: Icon, label, count, aside, children, className = "", lazy = false }) {
  const [expanded, setExpanded] = useState(false);
  return <details className={"chat-disclosure " + className} onToggle={lazy ? event => {
    if (event.target === event.currentTarget) setExpanded(event.currentTarget.open);
  } : undefined}>
    <summary>
      <span className="chat-disclosure-icon"><Icon size={15} strokeWidth={1.65} aria-hidden="true" /></span>
      <strong>{label}</strong>
      {count !== undefined && <span className="chat-count">{count}</span>}
      <ChevronRight className="chat-chevron" size={13} aria-hidden="true" />
      {aside && <span className="chat-disclosure-aside">{aside}</span>}
    </summary>
    {(!lazy || expanded) && children}
  </details>;
}

function ThoughtRow({segment,truncated,legacy=false}) {
 const duration=Number.isFinite(segment.elapsedMs)?(segment.elapsedMs/1000).toFixed(1)+'s':null;
 return <details className="activity-thought chat-detail-item" data-thought-id={segment.id}><summary className="chat-detail-row"><Lightbulb size={14} strokeWidth={1.65} aria-hidden="true"/><span className="activity-tool-name">Think</span><span className="activity-detail">{segment.text.replace(/\s+/g,' ').slice(0,130)}</span>{duration&&<span className="activity-think-time">{duration}</span>}<ChevronRight size={12} className="chat-chevron"/></summary><div className="chat-tool-output">{legacy&&<p className="activity-thought-duration">Thought from an earlier conversation</p>}<div className="chat-thought-content" tabIndex={0}>{segment.text}{truncated&&<p>Additional thought text was truncated.</p>}</div></div></details>;
}

export function ChatToolActivity({ livePhase, ...props }) {
  const hasEvidence = props.events?.length || props.task || props.thought || props.thoughtSegments?.length || props.hasExtras;
  if (!livePhase && !hasEvidence) return null;

  const latestThought = livePhase ? props.thoughtSegments?.at(-1) : null;
  const currentlyThinking = latestThought
    ? Boolean(latestThought.text?.trim() && !latestThought.endedAt && latestThought.beforeEventIndex >= (props.events?.length || 0))
    : Boolean(livePhase === "thinking" && props.thought?.trim());
  const event = livePhase && !currentlyThinking && props.events?.findLast(item => item.tool || item.name);
  const liveLabel = currentlyThinking ? "Think" : event ? activityEventLabel(event) :
    livePhase === "answering" || livePhase === "finalizing" ? "Preparing the response" : "Analyzing the request";
  const Icon = currentlyThinking ? Lightbulb : event ? activityIcon(event) : Activity;
  const liveClass = "chat-live-activity gem-shimmer-row";
  if (!hasEvidence) {
    return <div className={liveClass}><Icon size={14} strokeWidth={1.65} aria-hidden="true" /><strong>{liveLabel}</strong></div>;
  }

  return <ChatDisclosure lazy icon={livePhase ? Icon : Activity} label={livePhase ? liveLabel : "Activity"}
    aside={event?.detail ? String(event.detail) : undefined}
    className={"chat-tools activity-timeline" + (livePhase ? " " + liveClass : "")}>
    <ActivityContents {...props} />
  </ChatDisclosure>;
}

function ActivityContents({ events = [], task, onReply, openTask, openDocument, thought, thoughtMs, thoughtTruncated, thoughtSegments = [], children, documents }) {
  const changes = new Map(messageFileChanges(events).map(file => [file.path, file]));
  return <>
    {!thoughtSegments.some(segment=>segment.text?.trim()) && thought && <ThoughtRow segment={{id:'legacy-thought',text:thought,elapsedMs:thoughtMs}} truncated={thoughtTruncated} legacy/>}
    <div className="chat-detail-list">
      {task && <div className="chat-task-context">
        <button type="button" className="text-btn" onClick={() => openTask?.(task.runId + ":" + task.taskId)}>Open task</button>
        {task.replyTo && <button type="button" className="text-btn" onClick={() => onReply?.(task.replyTo.id)}>Reply to @{task.replyTo.handle || task.replyTo.agent}</button>}
        {!!task.recipients?.length && <small>To {task.recipients.map(member=>"@" + (member.handle || member.id)).join(", ")}</small>}
        {task.attempt > 1 && <small>Attempt {task.attempt}</small>}
      </div>}
      {activityTimeline(events,thoughtSegments).map((row,index) => {if(row.kind==='thought')return <ThoughtRow key={row.value.id} segment={row.value}/>;const event=row.value;const doc=documents?.get(event.documentId);const label=activityEventLabel(event);const Icon=activityIcon(event);const change=changes.get(event.detail);const failed=['Failed','Needs review','Declined','Stopped'].includes(event.status);return <details className="chat-detail-item" data-outcome={failed ? 'error' : undefined} key={event.id || index}>
        <summary className="chat-detail-row" aria-label={label + (failed ? ': ' + event.status : '')}>
          <Icon size={14} strokeWidth={1.65} className="activity-tool-icon" aria-hidden="true"/>
          <span className="activity-tool-name">{label}</span>
          {event.detail && <span className="activity-detail" title={String(event.detail)}>{String(event.detail)}</span>}
          {change && <LineCounts added={change.added} removed={change.removed}/>}
          <ChevronRight size={12} className="chat-chevron" aria-hidden="true" />
        </summary>
        <div className="chat-tool-output">
          {event.handoff && <div className="chat-task-context"><span>@{event.handoff.from?.handle || event.handoff.from?.id} → @{event.handoff.to?.handle || event.handoff.to?.id}</span><button type="button" className="text-btn" onClick={() => openTask?.(event.handoff.taskId)}>Open task</button></div>}
          {event.documentId && openDocument && <button type="button" className="text-btn" onClick={() => openDocument(event.documentId)}>Open artifact</button>}
          {(Number.isFinite(event.elapsedMs) || Number.isInteger(event.exitCode)) && <div className="chat-tool-meta">
            {Number.isFinite(event.elapsedMs) && <span>{event.elapsedMs < 1000 ? Math.round(event.elapsedMs) + " ms" : (event.elapsedMs / 1000).toFixed(2) + " s"}</span>}
            {Number.isInteger(event.exitCode) && <span><Terminal size={12} aria-hidden="true" />Exit code {event.exitCode}</span>}
          </div>}
          {doc && <CodeCard source={doc.content} language={doc.source?.path?.split('.').at(-1) || doc.language}/>}
          {change && <div className="activity-inline-diffs">{change.edits.map((edit,i)=>edit.diff?<PatchPreview key={i} text={edit.diff} label={'Changes to '+change.path}/>:null)}</div>}
          {!doc && (event.preview ? <pre tabIndex={0} aria-label={label + " output"}>{event.preview}</pre>
            : <p>{event.status === "Running" ? "Waiting for tool output…" : event.status === "Awaiting approval" ? "Review the approval in chat." : "No output recorded."}</p>)}
        </div>
      </details>})}
    </div>
    {children}
  </>;
}

export function ChatMemory({ references, saved = false }) {
  if (!references?.length) return null;
  return <ChatDisclosure icon={saved ? BookOpen : Brain} label={saved ? "Memory saved" : "Memory used"} count={references.length}>
    <ul className="chat-memory-list">
      {references.map((item, index) => <li key={item.id || index}><span>{item.title}</span></li>)}
    </ul>
  </ChatDisclosure>;
}

const basename = filename => filename.split(/[/\\]/).at(-1);
const suffix = filename => basename(filename).match(/\.([\w-]{1,12})$/)?.[1].toLowerCase();
const fileIconAliases = new Map([
  ["md", "document"], ["markdown", "document"], ["log", "txt"],
  ["cjs", "js"], ["mjs", "js"], ["jsx", "js"], ["ts", "code"], ["tsx", "code"],
  ["py", "code"], ["ps1", "code"], ["yaml", "code"], ["yml", "code"],
  ["htm", "html"], ["tsv", "csv"], ["7z", "zip"], ["tgz", "zip"], ["gz", "zip"],
]);

function FileIcon({ name }) {
  const theme = useContext(StudioTheme);
  const ext = suffix(name);
  const type = fileIconAliases.get(ext) ?? ext ?? "document";
  return <span className="chat-file-icon" data-file-icon={type}>
    <UntitledFileIcon type={type} theme={theme} size={32} aria-hidden="true" />
  </span>;
}

function Description({ name, path, detail }) {
  const format = suffix(name)?.toUpperCase();
  const folder = path && path !== name ? path.slice(0, -(name.length + 1)) : "";
  return <span className="chat-row-name">
    <strong title={path || name}>{name}</strong>
    {(folder || format || detail) && <small title={folder || undefined}>{[folder, format, detail].filter(Boolean).join(" · ")}</small>}
  </span>;
}

function ChatImages({ images }) {
  const viewer = useRef(null);
  const [selected, setSelected] = useState(null);
  return <>
    <div className={"chat-images" + (images.length > 1 ? " chat-images-multiple" : "")}>
      {images.map(({ src, name }, index) => <button type="button" className="chat-image-open" key={index}
        aria-label={"Open image: " + name} aria-haspopup="dialog" onClick={() => {
          setSelected({ src, name });
          viewer.current.showModal();
        }}>
        <img src={src} alt={name} decoding="async" />
        <span className="chat-image-zoom" aria-hidden="true"><ZoomIn size={17} /></span>
      </button>)}
    </div>
    <dialog ref={viewer} className="chat-image-viewer" aria-label="Image preview" onClose={() => setSelected(null)}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="chat-image-viewer-content">
        <header>
          <span title={selected?.name}>{selected?.name}</span>
          <button type="button" aria-label="Close image preview" autoFocus onClick={() => viewer.current.close()}><X size={19} /></button>
        </header>
        {selected && <img src={selected.src} alt={selected.name} />}
      </div>
    </dialog>
  </>;
}

export function ChatFiles({ attachments = [], files = [], exports = [], openDocument }) {
  const images = [];
  const documents = [];
  for (const file of attachments) {
    const src = chatImageSource(file.image);
    if (src) images.push({ src, name: file.name });
    else documents.push(file);
  }
  return <>
    {!!images.length && <ChatImages images={images} />}
    <ChatFileList attachments={documents} files={files} exports={exports} openDocument={openDocument} />
  </>;
}

function ChatFileList({ attachments, files, exports, openDocument }) {
  const count = attachments.length + files.length + exports.length;
  if (!count) return null;
  return <section className="chat-files" aria-label="Files">
    <header><FileText size={14} aria-hidden="true" /><strong>Files</strong><span className="chat-count">{count}</span></header>
    <div className="chat-file-list">
      {attachments.map((file, index) => {
        const row = <><FileIcon name={file.name} /><Description name={file.name} detail="Attachment" /></>;
        return typeof file.text === "string" && file.text ? <details key={index} className="chat-detail-item">
          <summary className="chat-file-row" aria-label={"Preview " + file.name}>{row}<ChevronRight className="chat-chevron" size={15} aria-hidden="true" /></summary>
          <div className="chat-tool-output"><pre tabIndex={0} aria-label={file.name + " text preview"}>{file.text.slice(0, 10000)}</pre>
            {file.text.length > 10000 && <p>Preview limited to the first 10,000 characters.</p>}
          </div>
        </details> : <div key={index} className="chat-file-row">{row}</div>;
      })}
      {files.map(file => {
        const path = file.source?.path || file.title;
        return <button type="button" className="chat-file-row" key={file.id} onClick={() => openDocument(file.id)} aria-label={"Open " + file.title + " in Canvas"}>
          <FileIcon name={path} /><Description name={basename(path)} path={path} />
          <ArrowUpRight className="chat-file-action" size={15} aria-hidden="true" />
        </button>;
      })}
      {exports.map((file, index) => <a className="chat-file-row" key={index} download={file.filename}
        href={"data:" + file.mediaType + ";base64," + file.data} aria-label={"Download " + file.filename}>
        <FileIcon name={file.filename} /><Description name={file.filename} detail="Download" />
        <ArrowDownToLine className="chat-file-action" size={15} aria-hidden="true" />
      </a>)}
    </div>
  </section>;
}

function LineCounts({ added, removed }) {
  if (!added && !removed) return null;
  return <span className="chat-line-counts" aria-label={added + " lines added, " + removed + " lines removed"}>
    <span>+{added}</span><span>−{removed}</span>
  </span>;
}

export function ChatEditedFiles({ events }) {
  const files = messageFileChanges(events);
  if (!files.length) return null;
  const totals = files.reduce((sum, file) => ({ added: sum.added + file.added, removed: sum.removed + file.removed }), { added: 0, removed: 0 });
  return <ChatDisclosure icon={FileDiff} label="Edited files" count={files.length} aside={<LineCounts {...totals} />} className="chat-edits">
    <div className="chat-detail-list">
      {files.map(file => <details className="chat-detail-item" key={file.path}>
        <summary className="chat-file-row">
          <FileIcon name={file.path} /><Description name={basename(file.path)} path={file.path} detail={file.edits.at(-1).kind} />
          <LineCounts added={file.added} removed={file.removed} />
          <ChevronRight size={15} className="chat-chevron" aria-hidden="true" />
        </summary>
        <div className="chat-file-diffs">
          {file.edits.map((edit, index) => <div key={index}>
            {file.edits.length > 1 && <p className="chat-diff-label">{index + 1}. {edit.kind}</p>}
            {edit.from && <p className="chat-diff-label">Moved from <code>{edit.from}</code></p>}
            {edit.diff ? <PatchPreview text={edit.diff} label={"Changes to " + file.path} /> :
              !edit.from && <p className="chat-diff-label">File change verified.</p>}
          </div>)}
        </div>
      </details>)}
    </div>
  </ChatDisclosure>;
}

