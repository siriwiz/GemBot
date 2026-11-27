import { WorkspacePageActions } from "./workspace-page";
import { useEffect, useRef, useState } from "react";
import { Archive, ArrowUpRight, ChevronLeft, ChevronRight, BookOpen, Brain, Download, FileText, GitPullRequest, Network, Pencil, Pin, Plus, Search, Sparkles } from "lucide-react";
import { download } from "../lib/workspace";
import { memoryKind, memoryKinds, wikiLinks, titleKey } from "../lib/memory-learning.mjs";
import { MemoryGraph } from "./memory-graph";
import { PrismMarkdown } from "./markdown";
import { Button } from "./visuals";

function NoteMarkdown({ content, follow }) {
  const parts = content.split(/((?:\x60{3}|~{3})[^\n]*\n[\s\S]*?(?:\x60{3}|~{3})(?=\s|$)|\x60[^\x60\n]+\x60)/g);
  const text = parts.map((part, i) => i % 2 ? part : part.replace(/\[\[([^\]\n|]{1,100})(?:\|([^\]\n]{1,100}))?\]\]/gu,
    (_, title, label) => "[" + (label || title).replace(/[\\[\]]/g, "\\$&") + "](#note-" + encodeURIComponent(title.trim()).replace(/[()]/g, value => value === "(" ? "%28" : "%29") + ")")).join("");
  return <PrismMarkdown components={{
    img: ({ alt }) => <span>{alt}</span>,
    a: ({ href, children }) => href?.startsWith("#note-") ? <button type="button" className="memory-wikilink" onClick={() => { try { follow(decodeURIComponent(href.slice(6))); } catch {} }}>{children}</button>
      : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  }}>{text}</PrismMarkdown>;
}

function InstructionCard({ proposal, agent, chat, openChat, review, restore }) {
  const [text, setText] = useState(proposal.content);
  const pending = proposal.status === "pending";
  return <article className="panel memory-proposal">
    <div className="memory-proposal-head"><GitPullRequest size={20} /><div><h2>{proposal.title}</h2><p>{agent?.name || "Deleted agent"} · {new Date(proposal.at).toLocaleDateString()}</p></div><span className="memory-kind">{pending ? "Review requested" : proposal.status}</span></div>
    {pending ? <><label>Instruction to append<textarea maxLength={1200} rows={4} value={text} onChange={event => setText(event.target.value)} /></label>
      {agent && <details className="trace"><summary>Current instructions</summary><p>{agent.prompt}</p></details>}</>
      : <p className="memory-instruction-text">{proposal.acceptedText || proposal.content}</p>}
    <div className="action-row">
      {chat && <Button onClick={() => openChat(chat.id, proposal.source.messageId)}><ArrowUpRight size={14} /> Source</Button>}
      {pending && <><Button onClick={() => review(proposal.id, false, text)}>Decline</Button><Button variant="primary" disabled={!agent || !text.trim() || agent.prompt.trimEnd().length + 2 + text.trim().length > 12000} onClick={() => review(proposal.id, true, text)}>Accept instruction</Button></>}
      {proposal.status === "accepted" && agent?.prompt === proposal.nextPrompt && <Button onClick={() => restore(proposal.id)}>Restore previous instructions</Button>}
      {proposal.previousPrompt && <details className="trace"><summary>Previous instructions</summary><p>{proposal.previousPrompt}</p></details>}
    </div>
  </article>;
}

export function MemoryLibrary({ items, agents, chats, groups, proposals, edit, save, openChat, review, restore, initialAgent }) {
  const [view, setView] = useState("notes");
  const indexList = useRef(null);
  const [pageSize, setPageSize] = useState(8);
  useEffect(() => {
    const list = indexList.current;
    if (!list) return;
    const measure = () => setPageSize(Math.max(1, Math.floor((list.clientHeight - 8) / 58)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [view]);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [scope, setScope] = useState("");
  const [agentId, setAgentId] = useState(initialAgent || "");
  const [archived, setArchived] = useState(false);
  const [notice, setNotice] = useState("");
  const ordered = [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const filtered = ordered.filter(note => Boolean(note.archived) === archived && (!kind || memoryKind(note) === kind) && (!scope || note.scope === scope) &&
    (!agentId || note.agentId === agentId || (note.scope === "agent" && note.scopeId === agentId)) &&
    [note.title, note.tags, note.content].some(value => titleKey(value).includes(titleKey(query))));
  const current = filtered.find(note => note.id === selected) || filtered[0];
  const selectedIndex = Math.max(0, filtered.findIndex(note => note.id === current?.id));
  const page = Math.floor(selectedIndex / pageSize);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageNotes = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const changePage = next => { const note = filtered[next * pageSize]; if (note) { setSelected(note.id); setNotice(""); } };
  const scopeLabel = note => note.scope === "room" ? chats.find(item => item.id === note.scopeId)?.title || "Room"
    : note.scope === "agent" ? agents.find(item => item.id === note.scopeId)?.name || "Agent"
    : note.scope === "group" ? groups.find(item => item.id === note.scopeId)?.name || "Deleted category" : "Workspace";
  const source = current && chats.find(item => item.id === current.source?.chatId);
  const outgoing = new Set(current ? wikiLinks(current.content) : []);
  const related = current ? ordered.filter(note => !note.archived && note.id !== current.id &&
    (outgoing.has(titleKey(note.title)) || wikiLinks(note.content).includes(titleKey(current.title)))).slice(0, 16) : [];
  const reviewItems = proposals.filter(item => !agentId || item.agentId === agentId);
  const pendingCount = reviewItems.filter(item => item.status === "pending").length;

  function openNote(note) {
    setSelected(note.id);
    setQuery("");
    setKind("");
    setScope("");
    setAgentId("");
    setArchived(Boolean(note.archived));
    setView("notes");
    setNotice("");
  }
  function follow(title) {
    const note = ordered.find(item => !item.archived && titleKey(item.title) === titleKey(title));
    if (note) openNote(note);
    else setNotice("No active note named “" + title + "”.");
  }
  const create = () => edit(agentId ? { title: "", content: "", scope: "agent", scopeId: agentId } : null);

  return <section className="management memory-library">
    <header className="memory-header">
      <div className="memory-title"><div><h1>Memory library</h1><p>Decisions, facts, preferences and lessons from your workspace.</p></div></div>
      <div className="page-heading-actions"><WorkspacePageActions/><div className="page-primary-actions"><Button variant="primary" onClick={create}><Plus size={17} /> New memory</Button></div></div>
    </header>
    <div className="memory-toolbar">
      <div className="memory-tabs" role="group" aria-label="Memory view">
        {[["notes", BookOpen, "Notes"], ["graph", Network, "Memory Graph"], ["review", GitPullRequest, "Instruction review"]].map(([id, Icon, label]) =>
          <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}><Icon size={16} />{label}{id === "review" && pendingCount > 0 && <b>{pendingCount}</b>}</button>)}
      </div>
      <label className="memory-agent-filter"><span>Agent</span><select aria-label="Filter memories by agent" value={agentId} onChange={event => setAgentId(event.target.value)}><option value="">All agents</option>{agents.map(agent => <option value={agent.id} key={agent.id}>{agent.name}</option>)}</select></label>
    </div>
    {view !== "review" && <div className="memory-filters">
      <label className="memory-search"><Search size={16} /><input aria-label="Search memories" placeholder="Search title, tags or Markdown…" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <select aria-label="Memory type" value={kind} onChange={event => setKind(event.target.value)}><option value="">All types</option>{Object.entries(memoryKinds).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select>
      <select aria-label="Memory scope" value={scope} onChange={event => setScope(event.target.value)}><option value="">All scopes</option><option value="workspace">Workspace</option><option value="room">Room</option><option value="group">Category</option><option value="agent">Agent</option></select>
      <button type="button" className="button secondary" aria-pressed={archived} onClick={() => setArchived(!archived)}><Archive size={15} /> Archive</button>
    </div>}
    {view === "review" ? <div className="memory-review-list">
      {!reviewItems.length && <div className="panel memory-empty"><GitPullRequest size={28} /><h2>No instruction proposals</h2><p>Repeated lessons and requests to update an agent’s instructions appear here for review.</p></div>}
      {reviewItems.map(proposal => <InstructionCard key={proposal.id} proposal={proposal} agent={agents.find(item => item.id === proposal.agentId)}
        chat={chats.find(item => item.id === proposal.source?.chatId)} openChat={openChat} review={review} restore={restore} />)}
    </div> : view === "graph" ? <MemoryGraph items={filtered} scopeLabel={scopeLabel} openNote={openNote} /> : <div className="memory-notes-layout">
      <aside className="panel memory-index" aria-label="Memories">
        <header><BookOpen size={16} /><strong>{archived ? "Archived memories" : "Memories"}</strong><span>{filtered.length}</span></header>
        <div className="memory-index-scroll" ref={indexList}>{pageNotes.map(note => <button key={note.id} type="button" className="memory-index-item" aria-pressed={current?.id === note.id} onClick={() => { setSelected(note.id); setNotice(""); }}>
          <FileText size={16} /><span><strong>{note.title}</strong><small>{memoryKinds[memoryKind(note)]} · {scopeLabel(note)}</small></span>{note.pinned && <Pin size={13} />}
        </button>)}
        {!filtered.length && <p className="empty-small">{items.length ? "No notes match your filters." : "Your saved notes will appear here."}</p>}</div>
        <footer className="memory-index-pagination" aria-label="Memory pages">
          <span>{filtered.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, filtered.length)} of {filtered.length}</span>
          <div><button type="button" className="icon-btn" aria-label="Previous memories" title="Previous page" disabled={page === 0} onClick={() => changePage(page - 1)}><ChevronLeft size={15}/></button>
            <small>{page + 1} / {pageCount}</small><button type="button" className="icon-btn" aria-label="Next memories" title="Next page" disabled={page + 1 >= pageCount} onClick={() => changePage(page + 1)}><ChevronRight size={15}/></button></div>
        </footer>
      </aside>
      <article className="panel memory-reader" aria-label="Memory details">
        {current ? <>
          <div className="memory-reader-bar"><span className={"memory-kind kind-" + memoryKind(current)}>{memoryKinds[memoryKind(current)]}</span><span>{scopeLabel(current)}</span>{current.learned && <span><Sparkles size={12} /> Learned</span>}
            <div className="action-row"><Button onClick={() => save({ ...current, pinned: !current.pinned })}><Pin size={14} /> {current.pinned ? "Unpin" : "Pin"}</Button><Button onClick={() => edit(current)}><Pencil size={14} /> Edit</Button></div>
          </div>
          <div className="memory-reader-body" key={current.id}><h2>{current.title}</h2>
            <div className="memory-note-meta">{current.updatedAt && <span>Updated {new Date(current.updatedAt).toLocaleDateString()}</span>}{current.occurrences > 1 && <span>{current.occurrences} observations</span>}</div>
            <div className="markdown memory-reader-markdown"><NoteMarkdown content={current.content} follow={follow} /></div>
            {notice && <p className="field-note" role="status">{notice}</p>}
            {current.tags && <div className="memory-tags">{current.tags.split(/[,#;]+/u).map(tag => tag.trim()).filter(Boolean).map((tag, index) =>
              <button type="button" key={index} onClick={() => setQuery(tag)}>#{tag}</button>)}</div>}
            {related.length > 0 && <section className="memory-backlinks"><h3>Linked notes</h3>{related.map(note => <button className="workspace-file-row" key={note.id} onClick={() => openNote(note)}><FileText size={15} /><span>{note.title}</span><ArrowUpRight size={13} /></button>)}</section>}
          </div>
          <footer className="memory-reader-footer action-row">
            {source && <Button onClick={() => openChat(source.id, current.source.messageId)}><ArrowUpRight size={15} /> Open source</Button>}
            <Button onClick={() => download(current.title.replace(/[^\p{L}\p{N}._ -]/gu, "-") + ".md", "# " + current.title + "\n\n" + current.content, "text/markdown;charset=utf-8")}><Download size={15} /> Markdown</Button>
            <Button onClick={() => save({ ...current, archived: !current.archived })}><Archive size={15} /> {current.archived ? "Restore note" : "Archive note"}</Button>
          </footer>
        </> : <div className="memory-empty"><Brain size={32} /><h2>{items.length ? "No matching notes" : "Start your second brain"}</h2><p>Create a Markdown note, save a message from chat, or tell an agent something to remember.</p>
          <Button onClick={create}><Plus size={15} /> New memory</Button></div>}
      </article>
    </div>}
  </section>;
}

