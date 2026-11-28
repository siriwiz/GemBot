import { useEffect, useId, useRef, useState } from "react";
import { BookOpen, Code2, Download, Eye, FileText, FolderPlus, GitCompareArrows, History, LoaderCircle, Pin, Plus, RefreshCw, Save, Sparkles, TextSelect, Trash2, Upload } from "lucide-react";
import { chartMarkdown } from "../lib/chart-report.mjs";
import { StudioCodeBlock } from "./report-artifact";
import { memoryKind, memoryKinds } from "../lib/memory-learning.mjs";
import { PrismMarkdown } from "./markdown";
import { Button, Dialog, PageHeading, Status } from "./visuals";
import { download } from "../lib/workspace";
import { ChangeReview } from "./change-review";
import { HtmlPreview } from "./html-preview";
import { TablePreview } from "./project-tools";
import { CodeCard } from "./code-card";
import { DocumentSourceEditor, SvgPreview } from "./document-source";
import { documentSyntax } from "../lib/code-highlight.mjs";
import { skillMetadata, skillSlug } from "../lib/workspace-skills.mjs";

export function LibraryPanel({ kind, items, chats, edit, remove, open, openChat, skillFolders = [], syncSkillFolder, unlinkSkillFolder, api }) {
  const [query, setQuery] = useState("");
  const input = useRef(null);
  const [folderEditor, setFolderEditor] = useState(false);
  const [folderPath, setFolderPath] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderStatus, setFolderStatus] = useState(null);

  async function scanFolder(path, add, useDefault = false) {
    setFolderBusy(true);
    setFolderStatus(null);
    try {
      const { skills, skipped, limited } = await syncSkillFolder(path, { add, useDefault });
      if (add) { setFolderEditor(false); setFolderPath(""); }
      setFolderStatus({ text: skills.length + (skills.length === 1 ? " skill loaded." : " skills loaded.") +
        (skipped.length ? " Skipped invalid SKILL.md files in " + skipped.slice(0, 5).join(", ") + "." : "") +
        (limited ? " Only the first 150 matching folders were scanned." : "") });
    } catch (error) { setFolderStatus({ text: error.message, error: true }); }
    finally { setFolderBusy(false); }
  }

  async function browseFolder() {
    setFolderBusy(true);
    setFolderStatus(null);
    try {
      const selected = await api({ action: "local_work", operation: "choose_folder", folder: folderPath.trim() });
      if (selected.root) setFolderPath(selected.root);
    } catch (error) { setFolderStatus({ text: error.message, error: true }); }
    finally { setFolderBusy(false); }
  }
  const isCanvas = kind === "documents";
  const title = isCanvas ? "Canvas library" : "Skills";
  const itemName = isCanvas ? "document" : "skill";
  const filtered = items.filter(item => [item.title, item.tags, item.description, item.content].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  async function importSkill(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 100_000) { window.alert("Choose a Markdown file under 100 KB."); return; }
    const content = await file.text();
    const metadata = skillMetadata(content);
    edit({ title: (metadata.name || file.name.replace(/\.(?:md|txt)$/i, "")).slice(0, 100), content, tags: metadata.tags.slice(0, 160), enabled: true });
  }

  return <section className="management advanced-page">
    <PageHeading title={title} detail={isCanvas ? "Open documents and code saved from your rooms." : "Agents can use skills from your linked project. Use /skill to pick one for a message."}
      action={<div className="action-row">{kind === "skills" && <><Button disabled={folderBusy || skillFolders.filter(folder => !folder.isDefault).length >= 20} onClick={() => setFolderEditor(value => !value)}><FolderPlus size={15} /> Add skills folder</Button>
        <Button onClick={() => input.current?.click()}><Upload size={15} /> Import Markdown</Button></>}<Button variant="primary" onClick={() => edit(null)}><Plus size={16} /> New {itemName}</Button></div>} />
    {kind === "skills" && <input hidden ref={input} type="file" accept=".md,.txt" onChange={importSkill} />}
    {kind === "skills" && <>
      {folderEditor && <form className="panel skill-folder-form" onSubmit={event => {
        event.preventDefault();
        if (folderPath.trim()) void scanFolder(folderPath.trim(), true);
      }}>
        <label>Skills folder<input value={folderPath} onChange={event => setFolderPath(event.target.value)} maxLength={1024}
          placeholder="Full path to the folder containing your skills" required /></label>
        <div className="action-row"><Button onClick={browseFolder} disabled={folderBusy}>Browse…</Button>
          <Button type="submit" variant="primary" disabled={folderBusy}>{folderBusy ? "Working…" : "Link folder"}</Button></div>
      </form>}
      {!!skillFolders.length && <div className="panel library-list skill-folders" aria-label="Linked skills folders">
        {skillFolders.map(folder => <article className="library-row" key={folder.id}>
          <span className="library-icon"><FolderPlus size={17} /></span>
          <div><strong>{folder.isDefault ? "GemBot skills folder" : folder.path.split(/[\\/]/).filter(Boolean).at(-1)}</strong><p title={folder.path}>{folder.path}</p></div>
          <div className="action-row"><Button disabled={folderBusy} onClick={() => void scanFolder(folder.path, false, folder.isDefault)}><RefreshCw size={14} /> Refresh</Button>
            {!folder.isDefault && <Button disabled={folderBusy} onClick={() => unlinkSkillFolder(folder.id)}>Unlink</Button>}</div>
        </article>)}
      </div>}
      <Status message={folderStatus} />
    </>}
    <div className="studio-filters"><input aria-label={"Search " + title.toLowerCase()} placeholder="Search…" value={query} onChange={event => setQuery(event.target.value)} />
    </div>
    <div className="panel library-list">
      {!filtered.length && <p className="empty-small">No {isCanvas ? "documents" : "skills"} found.</p>}
      {filtered.map(item => <article className="library-row" key={item.id}>
        <span className="library-icon">{isCanvas ? <FileText size={18} /> : <BookOpen size={18} />}</span>
        <div><strong>{item.title}{item.pinned && <Pin size={12} />}</strong><p>{String(item.description || item.content || "").slice(0, 165) || "Empty document"}</p>
          <small>{isCanvas ? item.language || "Markdown" : item.enabled ? "Enabled" : "Disabled"}{item.folderId ? " · Linked folder" : ""}{item.tags ? " · " + item.tags : ""}{item.updatedAt ? " · " + new Date(item.updatedAt).toLocaleDateString() : ""}</small>
          {!isCanvas && item.enabled && skillSlug(item.title) && <small><code>/skill {skillSlug(item.title)}</code></small>}
          {item.source?.chatId && chats.some(chat => chat.id === item.source.chatId) && <button className="text-btn" onClick={() => openChat(item.source.chatId)}>View source</button>}</div>
        <div className="action-row"><Button onClick={() => isCanvas ? open(item.id) : edit(item)}>{isCanvas ? "Open" : "Edit"}</Button>{isCanvas && <Button onClick={() => { if (window.confirm("Delete this Canvas document and its versions?")) remove(item.id); }}><Trash2 size={14} /></Button>}</div>
      </article>)}
    </div>
  </section>;
}

export function LibraryDialog({ kind, item, defaultScopeId, chats, agents, groups, close, save, remove }) {
  const isMemory = kind === "memories";
  const [draft, setDraft] = useState({ title: "", content: "", tags: "", enabled: true, scope: defaultScopeId ? "room" : "workspace", scopeId: defaultScopeId || "", ...item });
  const patch = values => setDraft(current => ({ ...current, ...values }));
  const choices = draft.scope === "room" ? chats : draft.scope === "agent" ? agents : groups;
  return <Dialog title={(item?.id ? "Edit " : "New ") + (isMemory ? "memory" : "skill")} close={close} wide>
    <form className="dialog-form" onSubmit={event => {
      event.preventDefault();
      if (draft.title.trim() && draft.content.trim() && (!isMemory || draft.scope === "workspace" || choices.some(item => item.id === draft.scopeId))) save({ ...draft, title: draft.title.trim(), content: draft.content.trim() });
    }}>
      <label>Title<input required autoFocus readOnly={Boolean(item?.folderId)} maxLength={100} value={draft.title} onChange={event => patch({ title: event.target.value })} /></label>
      <label>{isMemory ? "Markdown" : "Content"}<textarea required readOnly={Boolean(item?.folderId)} rows={isMemory ? 12 : 8} maxLength={isMemory ? 12000 : 50000} value={draft.content} onChange={event => patch({ content: event.target.value })} /></label>
      {item?.folderId && <p className="field-note">Edit SKILL.md in its folder, then refresh the linked folder to apply changes.</p>}
      {isMemory && <p className="field-note">Use [[Note title]] to link another memory.</p>}
      <label>Tags<input readOnly={Boolean(item?.folderId)} value={draft.tags || ""} maxLength={160} placeholder="API, testing, release" onChange={event => patch({ tags: event.target.value })} /></label>
      {isMemory ? <div className="form-columns">
        <label>Type<select value={memoryKind(draft)} onChange={event => patch({ kind: event.target.value })}>{Object.entries(memoryKinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Scope<select value={draft.scope} onChange={event => patch({ scope: event.target.value, scopeId: "" })}><option value="workspace">Workspace</option><option value="group">Category</option><option value="room">Room</option><option value="agent">Agent</option></select></label>
        {draft.scope !== "workspace" && <label>{draft.scope === "group" ? "Category" : draft.scope === "room" ? "Room" : "Agent"}<select required value={draft.scopeId} onChange={event => patch({ scopeId: event.target.value })}><option value="">Choose…</option>{choices.map(row => <option key={row.id} value={row.id}>{row.title || row.name}</option>)}</select></label>}
      </div> : <label className="check-row"><input type="checkbox" checked={draft.enabled} onChange={event => patch({ enabled: event.target.checked })} /> Enabled</label>}
      {isMemory && <label className="check-row"><input type="checkbox" checked={Boolean(draft.pinned)} onChange={event => patch({ pinned: event.target.checked })} /> Always consider this memory within its scope</label>}
      <div className="dialog-actions">{item?.id && !item.folderId && <Button variant="danger" onClick={() => remove(item.id)}><Trash2 size={15} /> Delete</Button>}<div className="push" /><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary"><Save size={15} /> Save</Button></div>
    </form>
  </Dialog>;
}

export function CanvasPanel({ document, onDirty, save, propose, remember }) {
  const [draft, setDraft] = useState(document.content || "");
  const [title, setTitle] = useState(document.title);
  const [language, setLanguage] = useState(document.language || "markdown");
  const [tab, setTab] = useState("preview");
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const editor = useRef(null);
  const [comparison, setComparison] = useState(null);
  const [range, setRange] = useState(null);
  const promptId = useId();
  const dirty = draft !== document.content || title !== document.title || language !== document.language;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const contentArea = useRef(null);
  useEffect(() => { if (contentArea.current) contentArea.current.scrollTop = 0; }, [tab]);

  function selection() {
    const input = editor.current;
    if (!input) return range || { start: 0, end: draft.length };
    if (input.selectionStart === input.selectionEnd) return { start: 0, end: draft.length };
    return { start: input.selectionStart, end: input.selectionEnd };
  }

  function commit(content = draft) {
    if (!title.trim()) { setNotice({ text: "A title is required.", error: true }); return; }
    if (content === document.content && title === document.title && language === document.language) return;
    save({ ...document, title: title.trim(), content, language, updatedAt: Date.now(), versions: [
      { title: document.title, language: document.language, content: document.content, at: document.updatedAt }, ...(document.versions || []),
    ].slice(0, 20) });
    setNotice({ text: "Version saved." });
  }

  async function requestEdit(event) {
    event.preventDefault();
    if (!instruction.trim() || busy) return;
    const { start, end } = selection();
    const before = draft.slice(start, end);
    setBusy(true);
    setNotice(null);
    setProposal(null);
    try {
      const after = await propose({ instruction: instruction.trim(), selection: before, language, title, chatId: document.chatId });
      setProposal({ start, end, after, base: draft, language });
      setComparison(null);
      setTab("changes");
    } catch (error) { setNotice({ text: error.message, error: true }); }
    finally { setBusy(false); }
  }

  const proposedText = proposal && proposal.base.slice(0, proposal.start) + proposal.after + proposal.base.slice(proposal.end);
  const stale = proposal && (draft !== proposal.base || language !== proposal.language);
  const activeProposal = comparison ? null : proposal;
  const changeBefore = activeProposal?.base ?? comparison?.content ?? document.content ?? "";
  const changeAfter = activeProposal ? proposedText : draft;
  const syntax = documentSyntax(document.source?.path || title, language);

  return <>
    <div className="canvas-view-tabs" role="group" aria-label="Canvas view">
      <button type="button" aria-pressed={tab === "preview"} onClick={() => setTab("preview")}><Eye size={16} /> Preview</button>
      <button type="button" aria-pressed={tab === "edit"} onClick={() => { if (tab !== "edit") setRange(null); setTab("edit"); }}><Code2 size={16} /> Editor</button>
      <button type="button" aria-pressed={tab === "history"} onClick={() => setTab("history")}><History size={16} /> Versions</button>
      <button type="button" aria-pressed={tab === "changes"} onClick={() => { setComparison(null); setTab("changes"); }}><GitCompareArrows size={15} /> Changes{proposal && <i className="canvas-tab-dot" aria-label="Proposal ready" />}</button>
      {tab === "preview" && language === "html" && <small><i /> Live preview</small>}
    </div>
    <div className="canvas-toolbar">
      <span className="canvas-doc-state" data-dirty={dirty}><i />{dirty ? "Unsaved draft" : "Saved version"}</span>
      <div className="action-row"><Button disabled={!draft.trim()} onClick={() => { const range = selection(); remember({ title, content: draft.slice(range.start, range.end), scopeId: document.chatId, source: { chatId: document.chatId, documentId: document.id } }); }}>Remember</Button>
        <Button onClick={() => {
          const name = (title || "canvas").replace(/[^\p{L}\p{N}._ -]/gu, "-");
          const extension = syntax === "svg" ? ".svg" : ({ markdown: ".md", html: ".html", csv: ".csv", tsv: ".tsv" }[language] || ".txt");
          const mediaType = syntax === "svg" ? "image/svg+xml;charset=utf-8" : language === "html" ? "text/html;charset=utf-8" : "text/plain";
          download(name.toLowerCase().endsWith(extension) ? name : name + extension, draft, mediaType);
        }}><Download size={14} /> Download</Button>
        <Button variant="primary" disabled={!dirty || !title.trim()} onClick={() => commit()}><Save size={14} /> Save version</Button>
      </div>
    </div>
    <div className="inspector-content canvas-workspace" ref={contentArea}>
      {tab === "edit" && <div className="canvas-fields"><label>Document title<input value={title} maxLength={100} onChange={event => setTitle(event.target.value)} /></label>
      <label>Format<select value={language} onChange={event => setLanguage(event.target.value)}><option value="markdown">Markdown</option><option value="html">HTML</option><option value="csv">CSV</option><option value="tsv">TSV</option><option value="code">Source code</option><option value="text">Plain text</option></select></label></div>}
      {tab === "edit" && <div className="canvas-code-editor"><header><span><Code2 size={14} /> Source editor</span><span>{draft ? (draft.match(/\n/g)?.length ?? 0) + 1 : 0} lines</span></header><DocumentSourceEditor inputRef={editor} syntax={language === "code" || language === "html" ? syntax : ""} className={"canvas-editor " + (language === "code" || language === "html" ? "is-code" : "")} aria-label="Canvas editor" rows={13} maxLength={180000} value={draft}
        onChange={event => { setRange(null); setDraft(event.target.value); }}
        onSelect={event => {
          const { selectionStart: start, selectionEnd: end } = event.currentTarget;
          setRange(start === end ? null : { start, end });
        }} /></div>}
      {tab === "preview" && (syntax === "svg" ? <SvgPreview source={draft} title={title || "SVG preview"} /> : language === "code" ? <CodeCard source={draft} language={syntax} /> : language === "html" ? <HtmlPreview source={draft} title={title.trim() || "HTML preview"} /> : ["csv", "tsv"].includes(language) ? <TablePreview source={draft} language={language} /> : <div className="canvas-preview markdown">{language === "markdown" ? <PrismMarkdown components={{ pre: StudioCodeBlock, img: ({ alt }) => <span>{alt}</span>, a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}>{chartMarkdown(draft)}</PrismMarkdown> : <pre>{draft}</pre>}</div>)}
      {tab === "history" && <div className="canvas-history">{!(document.versions || []).length && <p className="empty-small">No saved versions yet.</p>}
        {(document.versions || []).map((version, index) => <div className="split" key={index}><span>{version.title}<small>{new Date(version.at).toLocaleString()}</small></span><div className="action-row"><Button onClick={() => { setComparison(version); setTab("changes"); }}>Compare</Button><Button onClick={() => { setRange(null); setDraft(version.content); setLanguage(version.language || "markdown"); setTitle(version.title); setTab("edit"); }}>Restore to editor</Button></div></div>)}</div>}
      {tab === "changes" && <section className="canvas-review-card">
        <header className="canvas-review-heading"><div><h3>{activeProposal ? "Review proposed edit" : "Code changes"}</h3><p>{activeProposal ? "Review the edits before applying them to your draft." : comparison ? "Saved version compared with the current draft." : "Last saved version compared with the current draft."}</p></div><span>{activeProposal ? "Agent proposal" : comparison ? "Version compare" : "Draft"}</span></header>
        <ChangeReview before={changeBefore} after={changeAfter} label={activeProposal ? "Proposed code changes" : "Draft code changes"} />
        {activeProposal && <div className="action-row"><Button onClick={() => setProposal(null)}>Discard</Button><Button variant="primary" disabled={stale || proposedText === draft} onClick={() => { setRange(null); setDraft(proposedText); setProposal(null); setTab("edit"); setNotice({ text: "Applied to draft. Save version to keep it." }); }}>Apply to editor</Button></div>}
        {activeProposal && stale && <p className="review-note">The draft changed. Request a new proposal before applying.</p>}
      </section>}
    </div>
    <div className="canvas-assist">
      <form className="canvas-ai" onSubmit={requestEdit} aria-busy={busy}>
        <label className="canvas-ai-heading" htmlFor={promptId}><span className="canvas-ai-icon"><Sparkles size={15} /></span>Ask an agent to edit the selection</label>
        <textarea id={promptId} rows={2} value={instruction} onChange={event => setInstruction(event.target.value)} aria-describedby={promptId + "-scope"} placeholder="Describe what you’d like to change…" />
        <div className="canvas-ai-footer">
          <span className="canvas-ai-scope" id={promptId + "-scope"}>{range ? <TextSelect size={13} /> : <FileText size={13} />}{range ? (range.end - range.start).toLocaleString() + " characters selected" : "Entire document"}</span>
          <Button type="submit" variant="primary" disabled={!instruction.trim() || busy}>{busy && <LoaderCircle className="spin" size={14} />}{busy ? "Working…" : "Propose edit"}</Button>
        </div>
      </form>
      <Status message={notice} />
    </div>
  </>;
}
