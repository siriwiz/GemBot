import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowUpRight, ChevronDown, CircleGauge, Cpu } from "lucide-react";
import { AntigravityUsage } from "./antigravity-usage";
import { ModelLogo } from "./model-logo";
import { ActionMenu, MenuItem } from "./menus";
import { compactNumber, fullNumber, money, totals } from "../lib/report-data";
import { PixelLoader } from "./agent-activity";
import { activityLabel } from "../lib/activity-phase.mjs";
import { defaultConnection, openRouterUrl } from "../lib/model-connections";

const phaseLabels = { waiting: "Waiting for model", thinking: "Thinking", finalizing: "Finishing answer", answering: "Responding", tools: "Using tools", approval: "Awaiting approval", learning: "Updating memory" };

export function RunPulse({ phase }) {
  return <span className={"run-pulse" + (phase === "approval" ? " paused" : "")} aria-hidden="true"><i /><i /><i /><i /></span>;
}

export function AgentWorkStatus({ run, agent, compact = false }) {
  if (run?.agentId !== agent.id) return null;
  const label = activityLabel(run.phase);
  return <span className="agent-work-status" data-phase={run.phase} title={agent.name + " · " + label} aria-label={label}>
    <PixelLoader phase={run.phase} color={agent.color} small />{!compact && <span>{label}</span>}
  </span>;
}

export function RunIndicator({ run, open }) {
  if (!run) return null;
  return <button type="button" className="top-run" title={(run.agent ? run.agent + " · " : "") + phaseLabels[run.phase]} onClick={open}>
    <RunPulse phase={run.phase} /><span role="status">{phaseLabels[run.phase]}</span>
  </button>;
}

export function UsageIndicator({ usage, config, api, open, compact = false }) {
  const [balance, setBalance] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState(false);
  const since = new Date().setHours(0, 0, 0, 0);
  const rows = useMemo(() => usage.filter(row => row.at >= since), [usage, since]);
  const all = useMemo(() => totals(rows), [rows]);
  const selected = useMemo(() => totals(rows.filter(row => config.id ? row.connectionId === config.id : !row.connectionId && row.provider === config.provider && row.model === config.model)), [rows, config.id, config.provider, config.model]);
  const antigravity = config.provider === "antigravity";
  const nativeToday = useMemo(() => totals(rows.filter(row => row.provider === "antigravity")), [rows]);
  const headline = antigravity ? nativeToday : all;
  const canRead = config.provider === "openrouter" && config.url.replace(/\/$/, "") === openRouterUrl && Boolean(config.key);

  useEffect(() => {
    setBalance(null);
    setError(false);
    if (!canRead) return;
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching) return;
      fetching = true;
      try {
        const result = await api({ action: "openrouter_usage", key: config.key }, controller.signal);
        if (!controller.signal.aborted) { setBalance(result); setError(false); }
      } catch { if (!controller.signal.aborted) setError(true); }
      finally { fetching = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [api, canRead, config.key]);

  return <ActionMenu label={antigravity ? "Antigravity usage today" : "Usage today"} onOpenChange={setMenuOpen} align="end" caret={false} className={"usage-indicator" + (compact ? " usage-icon-only" : "")} trigger={compact ? <CircleGauge size={18}/> : <><CircleGauge size={17} /><span><strong>{compactNumber(headline.tokens ?? (headline.requests ? undefined : 0))}</strong><small> today</small></span><ChevronDown size={12} /></>}>
    <div className="usage-popover">
      <div><span>Workspace today</span><strong>{fullNumber(all.tokens ?? (all.requests ? undefined : 0))} tokens</strong><small>{all.requests} calls · {all.known} reported totals</small></div>
      {antigravity ? <>
        <div><span>Antigravity in GemBot today</span><strong>{fullNumber(nativeToday.tokens ?? (nativeToday.requests ? undefined : 0))} tokens</strong><small>{nativeToday.requests} calls · {nativeToday.known} reported totals</small></div>
        <AntigravityUsage api={api} active={menuOpen} />
      </> : <div><span>Selected model today</span><strong>{config.title || config.model || config.provider}</strong><small>{fullNumber(selected.tokens ?? (selected.requests ? undefined : 0))} tokens · {selected.requests} calls</small></div>}
      {canRead && <div><span>OpenRouter key</span>{error ? <small>Provider usage unavailable</small> : balance ? <><strong>{money(balance.usage_daily)} spent today</strong>{balance.limit_remaining != null && <small>{money(balance.limit_remaining)} remaining on this key</small>}</> : <small>Fetching provider usage…</small>}</div>}
    </div>
    <MenuItem onClick={open}><Activity size={15} /> Open Reports <ArrowUpRight size={13} /></MenuItem>
  </ActionMenu>;
}

export function ModelMenu({ workspace, current, selection, choose, manage, disabled, placement = "above" }) {
  const followsDefault = selection == null;
  const model = current.title || current.model || "Model";
  return <ActionMenu label="Choose a chat model" placement={placement} caret disabled={disabled} className="model-option model-menu" trigger={<><ModelLogo provider={current.provider} model={current.model} size={15} /><span>{followsDefault ? "Auto · " + model : model}</span></>}>
    <MenuItem selected={followsDefault} onClick={() => choose(undefined)}>Use agent or workspace default</MenuItem>
    <MenuItem selected={selection === defaultConnection} onClick={() => choose(defaultConnection)}><ModelLogo provider={workspace.config.provider} model={workspace.config.model} /> Base configuration</MenuItem>
    {workspace.modelConnections.map(item => <MenuItem key={item.id} selected={selection === item.id} onClick={() => choose(item.id)}><ModelLogo provider={item.provider} model={item.model} /><span className="menu-agent-label"><strong>{item.title}</strong><small>{item.model} · {item.provider}</small></span></MenuItem>)}
    <MenuItem onClick={manage}><Cpu size={15} /> Manage models</MenuItem>
  </ActionMenu>;
}
