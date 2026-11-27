import { useState } from "react";
import { Button, Dialog, Status } from "./visuals";
import { agentHandle } from "../lib/studio-data";

export function RoomDialog({ item, parent, initialMode, projectSetup, api, groups, agents, close, save }) {
  const [draft, setDraft] = useState({ title: "", groupId: "", agentId: parent?.agentId || "prism", projectFolder: parent?.projectFolder || "", ...item, mode: initialMode || item?.mode || parent?.mode || "chat" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const patch = values => setDraft(previous => ({ ...previous, ...values }));
  const name = draft.direct ? "Conversation" : draft.kind === "chat" ? "Chat" : "Room";
  return <Dialog title={projectSetup ? "Connect workspace" : item ? name + " settings" : parent ? "New thread" : "Create room"} close={close}>
    <form className="dialog-form" onSubmit={async event => {
      event.preventDefault();
      if (!draft.title.trim() || busy) return;
      setBusy(true);
      setNotice(null);
      try {
        const project = draft.mode !== "pentest" && draft.projectFolder?.trim() ? await api({ action: "local_work", operation: "check", folder: draft.projectFolder.trim() }) : null;
        save({ ...draft, title: draft.title.trim(), groupId: parent?.groupId || draft.groupId, mode: draft.mode === "pentest" ? "pentest" : project ? "local" : "chat", projectFolder: project?.root });
      } catch (error) { setNotice({ error: true, text: error.message }); }
      finally { setBusy(false); }
    }}>
      {!projectSetup && <><label>{parent ? "Thread name" : name + " name"}<input required autoFocus maxLength={80} value={draft.title} onChange={event => patch({ title: event.target.value })} placeholder="api-review" /></label>
      {!parent && !draft.direct && draft.kind !== "chat" && <label>Category<select value={draft.groupId || ""} onChange={event => patch({ groupId: event.target.value })}><option value="">Rooms</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>}
      {!draft.direct && <label>Default agent<select value={draft.agentId} onChange={event => patch({ agentId: event.target.value })}>{agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name} · @{agentHandle(agent)}</option>)}</select></label>}
      {!draft.direct && draft.kind !== "chat" && <fieldset className="room-agent-picker"><legend>Room agents</legend>
        {agents.map(agent => {
          const selected = draft.memberAgentIds || [...new Set([draft.agentId, ...(item?.messages || []).filter(message => message.role === "assistant").map(message => message.agentId)])];
          return <label key={agent.id}><input type="checkbox" checked={agent.id === draft.agentId || selected.includes(agent.id)} disabled={agent.id === draft.agentId}
            onChange={event => patch({ memberAgentIds: event.target.checked ? [...selected, agent.id] : selected.filter(id => id !== agent.id) })} /><span>{agent.name}<small>@{agentHandle(agent)}</small></span></label>;
        })}
      </fieldset>}
      <label>{name} mode<select value={draft.mode === "pentest" ? "pentest" : "chat"} onChange={event => patch({ mode: event.target.value })}><option value="chat">Chat</option>{!draft.direct && <option value="pentest">Pentest</option>}</select></label></>}
      {draft.mode !== "pentest" && <label>Workspace folder <span className="optional">{projectSetup ? "" : "Optional"}</span><input required={projectSetup} autoFocus={projectSetup} value={draft.projectFolder || ""} onChange={event => patch({ projectFolder: event.target.value })} placeholder={"F:\\Bot\\my-project"} maxLength={1024} /><small className="field-note">Connect a folder here to let agents read, edit and run tools according to their profile access.</small></label>}
      <Status message={notice} />
      <div className="dialog-actions"><div className="push" /><Button onClick={close} disabled={busy}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{projectSetup ? "Link folder" : item ? "Save changes" : parent ? "Create thread" : "Create room"}</Button></div>
    </form>
  </Dialog>;
}