import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, Gauge, RefreshCw } from "lucide-react";
import { ModelLogo } from "./model-logo";
import { RunPixelBar } from "./run-pixel-bar";

const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const resetFormat = new Intl.DateTimeFormat("en", {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short",
});
const claudeLabels = { requests: "Requests", "input-tokens": "Input tokens", "output-tokens": "Output tokens", tokens: "Combined tokens" };

function windowName(minutes) {
  if (!minutes) return "Usage window";
  if (minutes % 1440 === 0) return minutes / 1440 + "d";
  if (minutes % 60 === 0) return minutes / 60 + "h";
  return minutes + "m";
}

function QuotaRow({ name, fraction, amount, resetsAt, color, verb = "Resets" }) {
  const ratio = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : null;
  const remaining = ratio === null ? Number.isFinite(amount) ? number.format(amount) : "—" : number.format(ratio * 100) + "%";
  const date = Number.isFinite(resetsAt) && resetsAt > 0 ? new Date(resetsAt) : null;
  return <li className="provider-quota-row">
    <span className="provider-quota-window" title={name}>{name}</span>
    {ratio !== null && <RunPixelBar segments={ratio > 0 ? [{ value: ratio, color }] : []} label={name + " · " + remaining + " left"} />}
    <strong className="provider-quota-value">{remaining}</strong>
    {date && Number.isFinite(date.getTime()) && <small>{verb} <time dateTime={date.toISOString()}>{resetFormat.format(date)}</time></small>}
  </li>;
}

function QuotaCard({ title, provider, current, note, children }) {
  return <section className="provider-quota-card" aria-label={title}>
    <div className="provider-quota-card-heading">
      <ModelLogo provider={provider} size={16} />
      <strong>{title}</strong>
      {current && <span>Current</span>}
    </div>
    {note && <p>{note}</p>}
    {children}
  </section>;
}

function latestQuota(usage, quotaKey, matches) {
  let latest;
  for (const item of usage) {
    const quota = item[quotaKey];
    if (!matches(item) || !quota?.limits?.length || !Number.isFinite(quota.observedAt)
        || !Number.isFinite(new Date(quota.observedAt).getTime())) continue;
    if (!latest || quota.observedAt > latest[quotaKey].observedAt) latest = item;
  }
  return latest?.[quotaKey];
}

export function ProviderUsageButton({ api, usage, provider, connectionId, model, quotaConnections, openModels, web = false }) {
  const id = useId();
  const anchor = useRef(null);
  const popup = useRef(null);
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [codex, setCodex] = useState(null);
  const [gemini, setGemini] = useState(null);
  const [claudeAccount, setClaudeAccount] = useState(null);

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = anchor.current.getBoundingClientRect();
      const panel = popup.current;
      panel.style.top = rect.bottom + 6 + "px";
      panel.style.left = Math.max(8, Math.min(rect.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8)) + "px";
      panel.style.maxHeight = Math.max(100, Math.min(444, window.innerHeight - rect.bottom - 14)) + "px";
    }
    place();
    popup.current.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const check = (provider, operation, setResult) => {
      api({ action: "native_auth", provider, operation }, controller.signal).then(result => {
        if (!controller.signal.aborted) setResult(result);
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ state: "unavailable" });
      });
    };
    check("chatgpt", "check", setCodex);
    check("antigravity", "usage", setGemini);
    check("claude-code", "check", setClaudeAccount);
    return () => controller.abort();
  }, [api, open, refresh]);

  const claudeConnections = quotaConnections.filter(item => item.provider === "anthropic");
  const claudeApiConnected = claudeConnections.length > 0;
  const geminiApiConnected = quotaConnections.some(item => item.provider === "gemini");
  const claudeCodeConnected = claudeAccount?.state === "connected" && claudeAccount.billing === "subscription";
  const codexConnected = codex?.state === "connected";
  const geminiConnected = Boolean(gemini?.groups?.length);
  const loading = !codex || !gemini || !claudeAccount;
  const hasConnections = codexConnected || geminiConnected || geminiApiConnected || claudeApiConnected || claudeCodeConnected;
  const claude = open && claudeApiConnected ? latestQuota(usage, "claudeQuota", item => {
    if (item.provider !== "anthropic") return false;
    const id = item.connectionId || "workspace-default";
    return provider === "anthropic"
      ? id === (connectionId || "workspace-default") && item.model === model && claudeConnections.some(config => config.id === id)
      : claudeConnections.some(config => config.id === id && config.model === item.model);
  }) : null;
  const claudeCode = open && claudeCodeConnected ? latestQuota(usage, "claudeCodeQuota",
    item => item.provider === "claude-code" && item.claudeCodeQuota?.plan === claudeAccount.plan) : null;

  function resetAccounts() {
    setCodex(null);
    setGemini(null);
    setClaudeAccount(null);
  }

  return <>
    <button ref={anchor} type="button" className={"workroom-context-button provider-usage-trigger" + (web ? " web-context-button" : "")}
      aria-label="Provider usage" aria-haspopup="dialog" aria-expanded={open} aria-controls={id} title="View provider usage" popoverTarget={id}>
      <Gauge size={15} aria-hidden="true" /><span>Usage</span>
    </button>
    <div ref={popup} id={id} className="context-popover provider-usage-popup" popover="auto" role="dialog" aria-label="Provider usage"
      tabIndex={-1} onToggle={event => {
        const visible = event.newState === "open";
        setOpen(visible);
        if (!visible) resetAccounts();
      }}>
      {open && <>
        <header>
          <div><strong>Usage</strong><small>Remaining quota</small></div>
          <button className="icon-btn" type="button" title="Refresh usage" aria-label="Refresh provider usage"
            disabled={loading} onClick={() => { resetAccounts(); setRefresh(value => value + 1); }}><RefreshCw size={14} /></button>
        </header>
        <div className="provider-quota-list">
          {codexConnected && <QuotaCard title="Codex" provider="chatgpt" current={provider === "chatgpt"}
            note={codex.limits?.length ? null : "Account quota unavailable."}>
            {!!codex.limits?.length && <ul>{codex.limits.map((limit, index) => <QuotaRow key={index} name={windowName(limit.windowDurationMins)}
              fraction={(100 - limit.usedPercent) / 100} resetsAt={limit.resetsAt * 1000} color="mint" />)}</ul>}
          </QuotaCard>}
          {geminiConnected && <QuotaCard title="Gemini" provider="gemini" current={provider === "antigravity"} note="Google Antigravity account">
            {gemini.groups.map((group, index) => <div className="provider-quota-group" key={group.name + index}>
              <h4>{group.name}</h4>
              <ul>{group.buckets.map((bucket, row) => <QuotaRow key={bucket.name + row} name={bucket.name} fraction={bucket.remainingFraction}
                amount={bucket.remainingAmount} resetsAt={bucket.resetsAt} color="blue" />)}</ul>
            </div>)}
          </QuotaCard>}
          {geminiApiConnected && <QuotaCard title="Gemini API" provider="gemini" current={provider === "gemini"}>
            <a className="provider-quota-link" href="https://aistudio.google.com/usage" target="_blank" rel="noreferrer">AI Studio usage <ArrowUpRight size={12} /></a>
          </QuotaCard>}
          {claudeCodeConnected && <QuotaCard title="Claude Code" provider="claude-code" current={provider === "claude-code"}
            note={claudeAccount.plan ? "Plan · " + claudeAccount.plan : "Claude subscription"}>
            {claudeCode ? <ul>{claudeCode.limits.map(limit => <QuotaRow key={limit.kind} name={limit.label}
              fraction={limit.remainingFraction} resetsAt={limit.resetsAt} color="orange" />)}</ul>
              : <p>Quota appears when Claude Code reports it.</p>}
            <a className="provider-quota-link" href="https://claude.ai/settings/usage" target="_blank" rel="noreferrer">Claude plan usage <ArrowUpRight size={12} /></a>
          </QuotaCard>}
          {claudeApiConnected && <QuotaCard title="Claude API" provider="anthropic" current={provider === "anthropic"}
            note={claude ? "Last API response · " + resetFormat.format(claude.observedAt) : "Rate limits appear after a Claude API request."}>
            {claude && <ul>{claude.limits.map(limit => <QuotaRow key={limit.kind} name={claudeLabels[limit.kind] || limit.kind}
              fraction={limit.remainingFraction} resetsAt={limit.resetsAt} color="orange" verb="Refill" />)}</ul>}
            <a className="provider-quota-link" href="https://platform.claude.com/usage/limits" target="_blank" rel="noreferrer">Claude Console limits <ArrowUpRight size={12} /></a>
          </QuotaCard>}
          {!hasConnections && <p className="context-popup-empty" role="status">{loading ? "Checking connected accounts…" : "No connected providers to show."}</p>}
        </div>
        <button className="provider-quota-settings" type="button" onClick={() => { popup.current.hidePopover(); openModels(); }}>
          Manage models <ArrowUpRight size={13} />
        </button>
      </>}
    </div>
  </>;
}
