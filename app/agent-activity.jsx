import { ArrowUpRight, ChevronDown, ShieldCheck } from "lucide-react";
import { agentAccent, agentAccentClass } from "../lib/agent-colors.mjs";
import { AgentAvatar } from "./agent-profile";
import { ActionMenu, MenuItem } from "./menus";
import { activityPhase, activityLabel } from "../lib/activity-phase.mjs";

// Decorative dither field and stepped loading cells; no JS animation loop.
export function PixelLoadingField({ color = "purple" }) {
  return <span className="pixel-loading-field" data-agent-accent={agentAccent(color).id} aria-hidden="true"><span className="pixel-field-mesh"/><span className="pixel-field-scan"/></span>;
}
export function PixelLoader({ phase = "tools", small = false, color = "purple" }) {
  return <span className={"pixel-loader" + (small ? " pixel-loader-small" : "")} data-agent-accent={agentAccent(color).id} data-phase={activityPhase(phase)} aria-hidden="true">
    {[[0,0],[1,0],[2,0],[2,1],[2,2],[1,2],[0,2],[0,1]].map(([x,y],i)=><i key={i} style={{"--pixel":i,"--pixel-x":x,"--pixel-y":y}}/>)}
  </span>;
}
export function AgentActivityBadge({ phase, name, open, agent }) {
  return <button type="button" className="agent-name-activity" data-phase={activityPhase(phase)} onClick={open} aria-label={"View activity for " + name} title="Open live task activity"><PixelLoader phase={phase} color={agent?.color}/></button>;
}
export function WorkspaceApprovalSwitch({ mode, busy, ready, change, compact = false }) {
  const automatic=mode === "auto";
  return <button type="button" role="switch" aria-checked={automatic} disabled={busy || !ready} aria-label="Automatic approvals for all chats" className={"workspace-approval-switch" + (compact ? " compact" : "")} data-mode={mode}
    title="Applies to all Chats, Agent Chats and Rooms. Uses each agent’s configured file and terminal access." onClick={()=>change(automatic ? "ask" : "auto")}>
    <ShieldCheck size={15} /><span>{busy ? "Saving…" : automatic ? "Auto approvals" : "Ask first"}</span><span className="approval-switch-track" aria-hidden="true"><i /></span>
  </button>;
}
export function WorkforceIndicator({ runs = [], fallback, agents = [], open, overview, compact = false }) {
  const active=runs.filter(run=>["queued","running","approval"].includes(run.status));
  const entries=active.length ? active : fallback ? [{...fallback,id:fallback.runId||fallback.id,chatId:fallback.id,status:"running",transient:true}] : [];
  if (!entries.length) return null;
  const current=entries[0];
  const currentAgent=agents.find(agent=>agent.id === current.agentId || agent.name === current.agent) || {name:current.agent||"Agent",icon:"spark",color:"blue"};
  return <button type="button" aria-label="Active agent activity" title="Open live tasks" className={"menu-trigger workforce-trigger " + agentAccentClass(currentAgent.color) + (compact ? " workforce-icon-only" : "")} onClick={()=>overview ? overview(current) : open?.(current)}>
    {compact ? <PixelLoader phase={current.phase} color={currentAgent.color}/> : <><PixelLoadingField color={currentAgent.color}/><AgentAvatar agent={currentAgent} size="small"/><span className="workforce-identity"><strong><span>{current.agent || "Agent working"}</span><PixelLoader phase={current.phase} color={currentAgent.color} small/></strong><small>{activityLabel(current.phase)}</small></span>{entries.length > 1 && <b>{entries.length}</b>}<ArrowUpRight size={12}/></>}
  </button>;
}
