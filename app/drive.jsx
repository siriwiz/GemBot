import { useEffect, useMemo, useState } from "react";
import { Search, Clock3, Layers3, ArrowUpRight, ChevronRight, File, FileText, Folder, FolderOpen, RefreshCw, LayoutGrid, List, X } from "lucide-react";
import { AgentAvatar } from "./agent-profile";
import { Button, PageHeading, Status } from "./visuals";
import { PatchPreview } from "./change-review";

async function readProject(api, folder, tool, args, signal) {
  const request = (operation, fields, requestSignal = signal) => api({ action: "local_work", operation, ...fields }, requestSignal);
  const { grant } = await request("open", { folder, access: "read" });
  try { return await request("read", { grant, tool, args }); }
  finally { void request("close", { grant }, AbortSignal.timeout(3000)).catch(() => {}); }
}

function formatFor(file) {
  return ({ html: "html", htm: "html", md: "markdown", markdown: "markdown", csv: "csv", tsv: "tsv", txt: "text" })[file.split(".").at(-1).toLowerCase()] || "code";
}

export function ProjectBrowser({ project, api, openFile, configure, compact = false }) {
  const [folder, setFolder] = useState(".");
  const [listing, setListing] = useState(null);
  const [notice, setNotice] = useState(null);
  const [request, setRequest] = useState(null);
  const busy = Boolean(request);
  const [revision, setRevision] = useState(0);
  const parts = folder === "." ? [] : folder.split("/");
  const root = project?.projectFolder;

  useEffect(() => {
    if (!root) return;
    const controller = new AbortController();
    readProject(api, root, "list_files", { path: folder }, controller.signal).then(setListing).catch(error => {
      if (!controller.signal.aborted) setNotice({ error: true, text: error.message });
    });
    return () => controller.abort();
  }, [api, root, folder, revision]);

  useEffect(() => () => request?.abort(), [request]);

  function navigate(path) {
    setNotice(null);
    setListing(null);
    if (path === folder) setRevision(value => value + 1);
    else setFolder(path);
  }

  async function handleEntry(entry) {
    if (entry.type === "directory") { navigate(entry.path); return; }
    const controller = new AbortController();
    setNotice(null);
    setRequest(controller);
    try {
      const { content } = await readProject(api, root, "publish_artifact", { path: entry.path }, controller.signal);
      if (!controller.signal.aborted) openFile(entry.path, content, formatFor(entry.path), project.id);
    } catch (error) {
      if (!controller.signal.aborted) setNotice({ error: true, text: error.message });
    } finally { if (!controller.signal.aborted) setRequest(null); }
  }

  async function more() {
    const controller = new AbortController();
    setRequest(controller);
    setNotice(null);
    try {
      const next = await readProject(api, root, "list_files", { path: folder, offset: listing.nextOffset }, controller.signal);
      if (!controller.signal.aborted) setListing({ items: [...listing.items, ...next.items], nextOffset: next.nextOffset });
    } catch (error) { if (!controller.signal.aborted) setNotice({ error: true, text: error.message }); }
    finally { if (!controller.signal.aborted) setRequest(null); }
  }

  if (!root) return <div className="dock-empty"><FolderOpen size={24} /><strong>No project folder linked</strong>
    {configure && <Button onClick={configure}>Link project folder</Button>}
  </div>;

  const items = [...(listing?.items || [])].sort((a, b) => a.type.localeCompare(b.type) || a.path.localeCompare(b.path, undefined, { numeric: true }));
  return <div className={"project-browser" + (compact ? " project-browser-compact" : "")}>
    <div className="project-browser-bar">
      <nav aria-label="Project folder path">
        <button type="button" title={root} onClick={() => navigate(".")} disabled={busy || !parts.length}><FolderOpen size={16} /><span>{project.title}</span></button>
        {parts.map((part, index) => <span key={index}><ChevronRight size={13} /><button type="button" onClick={() => navigate(parts.slice(0, index + 1).join("/"))} disabled={busy || index === parts.length - 1}>{part}</button></span>)}
      </nav>
      <button type="button" className="icon-btn" aria-label="Refresh project files" disabled={busy} onClick={() => navigate(folder)}><RefreshCw size={15} /></button>
    </div>
    {!compact && <code className="workspace-path">{root}</code>}
    <Status message={notice} />
    {!listing && !notice && <p className="empty-small" role="status">Loading files…</p>}
    {listing && !items.length && <p className="empty-small">This folder is empty.</p>}
    <div className="workspace-file-list">
      {items.map(entry => <button type="button" className="workspace-file-row" key={entry.path} disabled={busy} onClick={() => handleEntry(entry)}>
        {entry.type === "directory" ? <Folder size={17} /> : <File size={17} />}
        <span>{entry.path.split("/").at(-1)}</span>{entry.type === "directory" ? <ChevronRight size={15} /> : <ArrowUpRight size={15} />}
      </button>)}
    </div>
    {listing?.nextOffset != null && <Button disabled={busy} onClick={more}>Load more files</Button>}
  </div>;
}

export function ProjectChanges({ project, api, configure }) {
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState(null);
  const [revision, setRevision] = useState(0);
  const root = project?.projectFolder;
  useEffect(() => {
    if (!root) return;
    const controller = new AbortController();
    readProject(api, root, "git_diff", { path: "." }, controller.signal).then(setResult).catch(error => {
      if (!controller.signal.aborted) setNotice({ error: true, text: error.message });
    });
    return () => controller.abort();
  }, [api, root, revision]);

  if (!root) return <div className="dock-empty"><FolderOpen size={24} /><strong>No project folder linked</strong>{configure && <Button onClick={configure}>Link Git worktree</Button>}</div>;
  return <div className="dock-content">
    <div className="dock-section-head"><h3>Working tree changes</h3><button type="button" className="icon-btn" aria-label="Refresh changes" onClick={() => { setResult(null); setNotice(null); setRevision(value => value + 1); }}><RefreshCw size={15} /></button></div>
    <Status message={notice} />
    {!result && !notice && <p className="empty-small" role="status">Reading changes…</p>}
    {result?.diff && <PatchPreview text={result.diff} label="Git working tree changes" />}
    {result && !result.diff && <p className="empty-small">No tracked text changes found.</p>}
    {(result?.truncated || result?.omitted > 0) && <p className="empty-small">Showing the available text diff.{result.omitted > 0 ? " " + result.omitted + " files skipped." : ""}</p>}
  </div>;
}

const driveTypes=["All","Images","Documents","Code","Spreadsheets","Audio & video","Other"];
function documentType(item){
 const ext=(item.source?.path||item.title||"").split(".").at(-1).toLowerCase(),lang=item.language;
 if(["png","jpg","jpeg","webp","gif","svg"].includes(ext)||lang==="image")return "Images";
 if(["csv","tsv","xlsx","xls"].includes(ext)||["csv","tsv"].includes(lang))return "Spreadsheets";
 if(["mp3","wav","mp4","webm","m4a"].includes(ext))return "Audio & video";
 if(["html","code","javascript","typescript","css"].includes(lang)||["js","ts","jsx","tsx","py","cjs","mjs","json","css"].includes(ext))return "Code";
 if(["markdown","text"].includes(lang)||["md","txt","pdf","docx"].includes(ext))return "Documents";
 return "Other";
}
function filePresentation(item) {
 const path=item.source?.path||item.title||'',kind=documentType(item),ext=path.includes('.')?path.split('.').at(-1).toLowerCase():item.language||'doc';
 const date=Number.isFinite(item.updatedAt)&&item.updatedAt>0?new Date(item.updatedAt):null;
 return {kind,ext,badge:ext.slice(0,4).toUpperCase(),path,date:date&&!Number.isNaN(date.getTime())?date:null,
  excerpt:(item.content||'').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>|[#*`~]/g,' ').replace(/\s+/g,' ').trim().slice(0,180),
  image:kind==='Images'&&/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(item.content||'')?item.content:null};
}
function FileBadge({file}) { return <span className="gem-file-extension" data-ext={file.ext} data-type={file.kind}>{file.badge}</span>; }
const modifiedDate=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',year:'numeric'});
function DriveFile({item,layout,openDocument}) {
 const file=filePresentation(item),date=file.date&&<time dateTime={file.date.toISOString()} title={file.date.toLocaleString()}>{modifiedDate.format(file.date)}</time>;
 if(layout==='list')return <li><button type="button" className="gem-drive-list-row" aria-label={'Open '+item.title} onClick={()=>openDocument(item.id)}>
  <span className="gem-drive-list-name"><FileBadge file={file}/><span><strong title={item.title}>{item.title}</strong>{item.source?.path&&<small>{item.source.path}</small>}</span></span><span className="gem-drive-list-kind">{file.kind}</span><span className="gem-drive-list-date">{date||'—'}</span><ArrowUpRight size={15} aria-hidden="true"/>
 </button></li>;
 return <button className="gem-drive-card" type="button" aria-label={'Open '+item.title} onClick={()=>openDocument(item.id)}>
  {file.image&&<img src={file.image} alt="" loading="lazy"/>}<div className="gem-drive-card-title"><FileBadge file={file}/><strong title={item.title}>{item.title}</strong></div>
  <p>{file.image?'Image file':file.excerpt||'Open document'}</p><footer><span>{file.kind}</span>{date}<ArrowUpRight size={14} aria-hidden="true"/></footer>
 </button>;
}

export function DrivePanel({ api, chats, current, documents, openDocument, openFile, agents=[] }) {
 const projects=chats.filter(chat=>chat.projectFolder);
 const [selected,setSelected]=useState(""),[query,setQuery]=useState(""),[type,setType]=useState("All"),[view,setView]=useState("all");
 const [layout,setLayout]=useState('grid');
 useEffect(()=>{try{const saved=localStorage.getItem('gembot.drive.view');if(saved==='grid'||saved==='list')setLayout(saved);}catch{}},[]);
 const changeLayout=value=>{setLayout(value);try{localStorage.setItem('gembot.drive.view',value);}catch{}};
 const project=projects.find(item=>item.id===selected);
 const authors=useMemo(()=>{const map=new Map();for(const chat of chats)for(const message of chat.messages||[])for(const event of message.events||[])if(event.documentId&&message.agentId)map.set(event.documentId,message.agentId);return map;},[chats]);
 const owner=item=>item.source?.agentId||authors.get(item.id);
 const scoped=documents.filter(item=>(view!=="recent"||(item.updatedAt||0)>=Date.now()-7*86400000)&&(view!=="unfiled"||!item.source?.path)&&(!view.startsWith("agent:")||owner(item)===view.slice(6))&&(!query||[item.title,item.source?.path,item.content].join(" ").toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
 const list=scoped.filter(item=>type==="All"||documentType(item)===type);
 const libraryTitle=view==='recent'?'Recent files':view==='unfiled'?'Not in a folder':view.startsWith('agent:')?(agents.find(agent=>agent.id===view.slice(6))?.name||'Agent')+' files':'All files';
 const rail=(id,label,Icon,count)=> <button type="button" key={id} aria-pressed={view===id&&!selected} onClick={()=>{setView(id);setSelected("");}}><Icon size={15}/><span>{label}</span>{count!=null&&<small>{count}</small>}</button>;
 return <section className="management drive-page">
  <PageHeading title="Drive" detail="Everything your team creates, in one place."/>
  <div className="gem-drive-layout"><aside className="gem-drive-rail"><label className="gem-drive-search"><Search size={15}/><input aria-label="Search library" placeholder="Search library…" value={query} onChange={event=>setQuery(event.target.value)}/>{query&&<button type="button" className="gem-drive-clear" aria-label="Clear library search" onClick={()=>setQuery('')}><X size={13}/></button>}</label>
   <nav aria-label="Library views">{rail("all","All files",Layers3,documents.length)}{rail("recent","Recent",Clock3)}{rail("unfiled","Not in a folder",FolderOpen)}</nav>
   <h3>Agents</h3><nav aria-label="Agent files">{agents.map(agent=><button type="button" key={agent.id} aria-pressed={view==="agent:"+agent.id&&!selected} onClick={()=>{setView("agent:"+agent.id);setSelected("");}}><AgentAvatar agent={agent} size="tiny"/><span>{agent.name}</span><small>{documents.filter(item=>owner(item)===agent.id).length}</small></button>)}</nav>
   <h3>Linked workspaces</h3><nav aria-label="Linked workspaces">{projects.map(item=><button key={item.id} type="button" aria-pressed={selected===item.id} onClick={()=>setSelected(item.id)}><FolderOpen size={15}/><span>{item.title}</span></button>)}</nav>{!projects.length&&<p>Link a folder in Room settings to browse project files.</p>}
  </aside><div className="gem-drive-main">{project?<><header className="gem-drive-folder"><FolderOpen size={19}/><div><h2>{project.title}</h2><p>{project.projectFolder}</p></div></header><ProjectBrowser key={project.id+project.projectFolder} project={project} api={api} openFile={openFile}/></>:<>
   <div className="gem-drive-library-head"><div><h2>{libraryTitle}</h2><span role="status">{list.length} {list.length===1?'file':'files'}{query?' matching your search':''}</span></div><div className="gem-drive-view-switch" role="group" aria-label="File view"><button type="button" aria-label="Grid view" title="Grid view" aria-pressed={layout==='grid'} onClick={()=>changeLayout('grid')}><LayoutGrid size={17}/></button><button type="button" aria-label="List view" title="List view" aria-pressed={layout==='list'} onClick={()=>changeLayout('list')}><List size={18}/></button></div></div>
   <nav className="gem-drive-types" aria-label="File types">{driveTypes.map(label=><button type="button" key={label} aria-pressed={type===label} onClick={()=>setType(label)}>{label}<span>{label==="All"?scoped.length:scoped.filter(item=>documentType(item)===label).length}</span></button>)}</nav>
   {layout==='grid'?<div className="gem-drive-grid">{list.map(item=><DriveFile key={item.id} item={item} layout={layout} openDocument={openDocument}/>)}</div>:list.length>0&&<div className="gem-drive-list"><div className="gem-drive-list-heading" aria-hidden="true"><span>Name</span><span>Type</span><span>Modified</span><span/></div><ul aria-label="Files">{list.map(item=><DriveFile key={item.id} item={item} layout={layout} openDocument={openDocument}/>)}</ul></div>}
   {!list.length&&<div className="gem-drive-empty"><FolderOpen size={30}/><h2>{documents.length?"No matching files":"Your library starts here"}</h2><p>{documents.length?"Try another search or file type.":"Documents and files shared by your agents will appear here."}</p>{query&&<button type="button" className="text-btn" onClick={()=>setQuery('')}>Clear search</button>}</div>}
  </>}</div></div>
 </section>;
}
