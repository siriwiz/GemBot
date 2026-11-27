import { useEffect, useRef } from "react";
import { PrismAvatar } from "./prism-avatar";
import { normalizePrismAvatar } from "../lib/prism-avatar.mjs";
import { AtSign, Brain, Copy, Layers3, MessageCircle, Pencil, Plug2, UserRound, X } from "lucide-react";
import { normalizeAvatar } from "../lib/avatar";
import { agentHandle } from "../lib/studio-data";
import { projectAccess } from "../lib/local-tool-catalog";
import { thinkingLevels } from "../lib/workspace";
import { Button, Tile } from "./visuals";

export const avatarIcons = [
  ["spark", "Spark"], ["code", "Code"], ["search", "Research"], ["pen", "Writing"],
  ["shield", "Security"], ["check", "Review"], ["box", "Builder"], ["wave", "Wave"],
];

import { agentAccent } from "../lib/agent-colors.mjs";
import { PixelBanner } from "./pixel-banner";
import { thinkingDisplay } from "../lib/compatible-model.mjs";

export function AgentAvatar({ agent, size = "medium" }) {
  const avatar = normalizeAvatar(agent.avatar);
  const className = "agent-avatar avatar-" + size;
  if (agent.avatarMode === "prism" && normalizePrismAvatar(agent.prismAvatar)) return <span className={className+" avatar-prism"}><PrismAvatar value={agent.prismAvatar} fitted/></span>;
  return avatar && agent.avatarMode !== "icon" ? <img className={className + " avatar-image"} src={avatar} alt="" />
    : <Tile icon={agent.icon} color={agent.color} accent={agent.color || "purple"} className={className} />;
}

export function AgentProfile({ agent, config, thinking, connectors, skills, builtins, activeDm, floating, embedded, run, onBack, onClose, onMessage, onEdit, onClone, onMemory }) {
  const pane = useRef(null);
  useEffect(() => {
    if (embedded && matchMedia("(max-width: 1000px)").matches) {
      pane.current?.scrollIntoView({ block: "nearest" });
    }
  }, [embedded]);
  const memoryAccess = { off: "Off", room: "Room, category and agent", all: "Workspace and assigned context" }[agent.memory || "all"];
  const allowedConnectors = connectors.filter(item => item.enabled && (agent.toolAccess === "all" ||
    (!agent.custom && !agent.toolAccess) || (agent.toolAccess !== "none" && (agent.connectorIds || []).includes(item.id))));
  const assignedSkills = skills.filter(item => item.enabled && (agent.skillIds || []).includes(item.id));
  const thinkingLabel = thinkingDisplay(config, agent.thinking || thinking);
  const handle = agentHandle(agent);
  return <aside ref={pane} id={embedded ? "directory-agent-profile" : undefined} className={"agent-profile " + (embedded ? "agent-profile-embedded" : floating ? "agent-profile-float" : "agent-profile-pane")} aria-label={agent.name + " profile"}>
    <header className="inspector-header">
      <span>{onBack && <button type="button" className="text-btn" onClick={onBack}>← Members</button>}<UserRound size={17} /> Agent profile</span>
      <button type="button" className="icon-btn" aria-label="Close agent profile" onClick={onClose}><X size={17} /></button>
    </header>
    <div className="inspector-content profile-content">
      <div data-agent-accent={agentAccent(agent.color).id} className={"agent-profile-hero " + (agent.color || "purple")}>
        <PixelBanner color={agent.color}/>
        <div className="profile-identity"><AgentAvatar agent={agent} size="large"/><h2>{agent.name}</h2><p className="agent-handle"><AtSign size={13}/>{handle}</p>{agent.detail&&<p className="agent-bio">{agent.detail}</p>}{run&&<small className="profile-live-status">Working · {run.phase || "Preparing"}</small>}</div>
      </div>
      <div className="profile-actions">
        {!activeDm && <Button variant="primary" onClick={onMessage}><MessageCircle size={16} />Open chat</Button>}
        <Button onClick={onEdit}><Pencil size={15} /> Edit profile</Button>
        <Button onClick={onMemory}><Brain size={15} /> Memory</Button>
        <Button onClick={onClone}><Copy size={15} /> Clone agent</Button>
      </div>
      <dl className="agent-profile-facts">
        <div><dt><Layers3 size={15} /> Model</dt><dd>{config.title || config.model || "Workspace default"}</dd></div>
        {["strata", "custom", "openrouter"].includes(config.provider) && <div><dt><Brain size={15} /> Thinking</dt><dd>{thinkingLabel}</dd></div>}
        <div><dt><Brain size={15} /> Memory</dt><dd>{memoryAccess || "Workspace default"}</dd></div>
        <div><dt><Plug2 size={15} /> Workspace access</dt><dd>{{ off: "Off", read: "Read only", write: "Read and edit", terminal: "Read, edit and PowerShell" }[projectAccess(agent)]}</dd></div>
        <div><dt><Plug2 size={15} /> Tools</dt><dd>{[builtins ? "Built-in tools" : "", ...allowedConnectors.map(item => item.name)].filter(Boolean).join(", ") || "None assigned"}</dd></div>
      </dl>
      {agent.personality && <section className="agent-profile-section"><h3>Personality</h3><p>{agent.personality}</p></section>}
      {assignedSkills.length > 0 && <section className="agent-profile-section"><h3>Skills</h3><div className="attachments">{assignedSkills.map(item => <span className="tag" key={item.id}>{item.title}</span>)}</div></section>}
      {agent.prompt && <details className="trace profile-instructions"><summary>System instructions</summary><p>{agent.prompt}</p></details>}
    </div>
  </aside>;
}