import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, FolderOpen, FolderPlus, LoaderCircle } from "lucide-react";
import "./workspace-folder.css";

const folderName = value => value.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || value;

export function WorkspaceFolder({ folder, chats, api, select, disabled }) {
  const id = useId(), anchor = useRef(null), panel = useRef(null), pathInput = useRef(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [editing, setEditing] = useState(false);
  const [path, setPath] = useState(folder || ""), [error, setError] = useState("");
  const recent = [...new Set([folder, ...chats.map(chat => chat.projectFolder)].filter(Boolean))].slice(0, 4);
  useEffect(() => {
    if (!open) return;
    function position() {
      if (!anchor.current || !panel.current) return;
      const rect = anchor.current.getBoundingClientRect(), popup = panel.current, view = window.visualViewport;
      const left = (view?.offsetLeft || 0) + 8, top = (view?.offsetTop || 0) + 8;
      const right = left + (view?.width || innerWidth) - 16, bottom = top + (view?.height || innerHeight) - 16;
      popup.style.left = Math.max(left, Math.min(rect.left, right - popup.offsetWidth)) + "px";
      popup.style.maxHeight = Math.max(120, Math.min(380, bottom - top)) + "px";
      popup.style.top = Math.max(top, Math.min(rect.top - popup.offsetHeight - 8, bottom - popup.offsetHeight)) + "px";
      popup.dataset.positioned = "true";
    }
    position();
    const observer = new ResizeObserver(position); observer.observe(panel.current);
    window.addEventListener("resize", position); window.addEventListener("scroll", position, true);
    window.visualViewport?.addEventListener("resize", position);
    return () => { observer.disconnect(); window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); window.visualViewport?.removeEventListener("resize", position); };
  }, [open]);
  async function useFolder(value, checked = false) {
    const result = checked ? { root: value } : await api({ action: "local_work", operation: "check", folder: value });
    select(result.root);
    panel.current?.hidePopover(); anchor.current?.focus();
  }
  async function choose(value) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (value) await useFolder(value);
      else {
        const result = await api({ action: "local_work", operation: "choose_folder", folder: folder || "" });
        if (!result.canceled) await useFolder(result.root, true);
      }
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <div className="workspace-folder-control">
    <button ref={anchor} type="button" className="composer-folder" title={folder || "Choose workspace folder"} aria-label="Choose workspace folder"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={id} popoverTarget={id} disabled={disabled}>
      <FolderOpen size={14}/><span dir="ltr">{folder || "Connect workspace"}</span><ChevronDown size={11}/>
    </button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label="Workspace folder" className="workspace-folder-popover"
      onToggle={event => { const next = event.newState === "open"; setOpen(next); if (next) { setError(""); setPath(folder || ""); } else delete event.currentTarget.dataset.positioned; }}>
      <header>Workspace folder</header>
      {recent.length > 0 && <div className="workspace-folder-recents">{recent.map(value => <button key={value} type="button" disabled={busy} onClick={() => choose(value)} title={value} aria-pressed={value === folder}>
        <FolderOpen size={16}/><span><strong>{folderName(value)}</strong><small dir="ltr">{value}</small></span>{value === folder && <Check size={14}/>}
      </button>)}</div>}
      <button className="workspace-folder-choose" type="button" disabled={busy} onClick={() => choose()}>
        {busy ? <LoaderCircle size={16} className="spin"/> : <FolderPlus size={16}/>}<span>{busy ? "Choosing folder…" : "Choose folder…"}</span>
      </button>
      <button className="workspace-folder-enter" type="button" disabled={busy} aria-expanded={editing} onClick={() => { setEditing(!editing); requestAnimationFrame(() => pathInput.current?.focus()); }}>Enter a path</button>
      {editing && <form onSubmit={event => { event.preventDefault(); if (path.trim()) choose(path.trim()); }}><input ref={pathInput} aria-label="Folder path" placeholder="F:\Bot\my-project" value={path} onChange={event => setPath(event.target.value)} maxLength={1024} disabled={busy}/><button type="submit" disabled={busy || !path.trim()}>Use folder</button></form>}
      {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}
