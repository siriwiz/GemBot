import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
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

const accountProviders = ["chatgpt", "antigravity", "claude-code"];

function remainingPercent(fraction) { return Number.isFinite(fraction) ? fraction * 100 : NaN; }

function tightestQuota(windows) {
  const now = Date.now();
  return windows.reduce((current, next) => (
    !Number.isFinite(next.remaining) || next.remaining < 0 || next.remaining > 100 ||
    (next.resetsAt > 0 && next.resetsAt <= now) || (current && current.remaining <= next.remaining) ? current : next
  ), null);
}

function UsageLogo({ provider, quota, web }) {
  return <span className="provider-usage-emblem" data-quota={quota ? "reported" : "unknown"} aria-hidden="true">
    <ModelLogo provider={provider} size={web ? 13 : 16} />
    <svg className="provider-usage-ring" viewBox="0 0 28 28" fill="none">
      <circle className="provider-usage-track" cx="14" cy="14" r="12.25" />
      {quota?.remaining > 0 && <circle className="provider-usage-arc" cx="14" cy="14" r="12.25" pathLength="100"
        strokeDasharray={quota.remaining + " 100"} transform="rotate(-90 14 14)" />}
    </svg>
  </span>;
}

export function useProviderUsageAccounts(api, loaded, inModelSettings) {
  const [accounts, setAccounts] = useState({});
  const refreshAccount = useRef(null);
  useEffect(() => {
    if (!loaded || inModelSettings) return;
    const controller = new AbortController();
    const inflight = new Set();
    let lastCheck = 0;
    function update(provider, value) {
      if (!controller.signal.aborted) setAccounts(previous => ({ ...previous, [provider]: { ...previous[provider], ...value } }));
    }
    async function refresh(provider) {
      if (inflight.has(provider)) return;
      inflight.add(provider);
      update(provider, { loading: true });
      try {
        const result = await api({ action: "native_auth", provider, operation: "check" }, controller.signal);
        const fetchGemini = provider === "antigravity" && result.state === "connected";
        if (fetchGemini) update(provider, { ...result, loading: true });
        const usage = fetchGemini ? await api({ action: "native_auth", provider, operation: "usage" }, controller.signal).catch(() => null) : null;
        update(provider, { ...result, limits: result.limits, usage, loading: false });
      } catch {
        update(provider, { state: "unavailable", usage: null, limits: [], loading: false });
      } finally { inflight.delete(provider); }
    }
    function check() {
      if (Date.now() - lastCheck < 30_000) return;
      lastCheck = Date.now();
      for (const provider of accountProviders) void refresh(provider);
    }
    refreshAccount.current = refresh;
    check();
    window.addEventListener("focus", check);
    return () => {
      refreshAccount.current = null;
      controller.abort();
      window.removeEventListener("focus", check);
    };
  }, [api, loaded, inModelSettings]);
  return { accounts, refreshUsage: provider => refreshAccount.current?.(provider) };
}

function ProviderUsagePopover({ title, logo, quota, loading, onRefresh, web, openModels, children }) {
  const id = useId();
  const anchor = useRef(null);
  const popup = useRef(null);
  const [open, setOpen] = useState(false);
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

  const label = title + " usage";
  const summary = quota ? number.format(quota.remaining) + "% left · " + quota.name : loading ? "Checking quota" : "Quota unavailable";
  return <>
    <button ref={anchor} type="button" className={"workroom-context-button provider-usage-trigger" + (web ? " web-context-button" : "")}
      aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={id} aria-description={summary} title={label + " · " + summary} popoverTarget={id}>
      <UsageLogo provider={logo} quota={quota} web={web} />
    </button>
    <div ref={popup} id={id} className="context-popover provider-usage-popup" popover="auto" role="dialog" aria-label={label}
      tabIndex={-1} onToggle={event => setOpen(event.newState === "open")}>
      {open && <>
        <header>
          <div><strong>{title} usage</strong><small>Remaining quota</small></div>
          {onRefresh && <button className="icon-btn" type="button" title="Refresh usage" aria-label={"Refresh " + label}
            disabled={loading} onClick={onRefresh}><RefreshCw size={14} /></button>}
        </header>
        <div className="provider-quota-list">{children}</div>
        <button className="provider-quota-settings" type="button" onClick={() => { popup.current.hidePopover(); openModels(); }}>
          Manage models <ArrowUpRight size={13} />
        </button>
      </>}
    </div>
  </>;
}

export function ProviderUsageButtons({ usage, provider, connectionId, model, quotaConnections, accounts, refreshUsage, openModels, web = false }) {
  const codex = accounts.chatgpt;
  const gemini = accounts.antigravity;
  const geminiConnected = gemini?.state === "connected";
  const geminiApiConnected = quotaConnections.some(item => item.provider === "gemini");
  const geminiGroups = gemini?.usage?.groups || [];
  const claudeAccount = accounts["claude-code"];
  const claudeCodeConnected = claudeAccount?.state === "connected" && claudeAccount.billing === "subscription";
  const claudeConnections = useMemo(() => quotaConnections.filter(item => item.provider === "anthropic"), [quotaConnections]);
  const claudePlan = claudeAccount?.plan;
  const codeQuota = useMemo(() => claudeCodeConnected ? latestQuota(usage, "claudeCodeQuota",
    item => item.provider === "claude-code" && item.claudeCodeQuota?.plan === claudePlan) : null,
  [usage, claudeCodeConnected, claudePlan]);
  const apiQuota = useMemo(() => claudeConnections.length ? latestQuota(usage, "claudeQuota", item => {
    if (item.provider !== "anthropic") return false;
    const id = item.connectionId || "workspace-default";
    return claudeConnections.some(config => config.id === id && (provider === "anthropic"
      ? id === (connectionId || "workspace-default") && item.model === model
      : !config.model || config.model === item.model));
  }) : null, [usage, claudeConnections, provider, connectionId, model]);

  const props = { openModels, web };
  if (codex?.state !== "connected" && !geminiConnected && !geminiApiConnected && !claudeCodeConnected && !claudeConnections.length) return null;
  const codexGauge = tightestQuota((codex?.limits || []).map(limit => ({
    name: windowName(limit.windowDurationMins), remaining: Number.isFinite(limit.usedPercent) ? 100 - limit.usedPercent : NaN, resetsAt: limit.resetsAt * 1000,
  })));
  const geminiGauge = geminiConnected ? tightestQuota(geminiGroups.flatMap(group => group.buckets.map(bucket => ({
    name: "Antigravity · " + group.name + " · " + bucket.name, remaining: remainingPercent(bucket.remainingFraction), resetsAt: bucket.resetsAt,
  })))) : null;
  const codeWindows = (codeQuota?.limits || []).map(limit => ({
    name: "Claude Code · " + limit.label, remaining: remainingPercent(limit.remainingFraction), resetsAt: limit.resetsAt,
  }));
  const apiWindows = (apiQuota?.limits || []).map(limit => ({
    name: "Claude API · " + (claudeLabels[limit.kind] || limit.kind), remaining: remainingPercent(limit.remainingFraction), resetsAt: limit.resetsAt,
  }));
  const claudeGauge = tightestQuota(provider === "anthropic" ? apiWindows : provider === "claude-code" ? codeWindows : [...codeWindows, ...apiWindows]);

  return <div className={"provider-usage-buttons" + (web ? " provider-usage-web" : "")} role="group" aria-label="Provider usage">
    {codex?.state === "connected" && <ProviderUsagePopover {...props} title="Codex" logo="chatgpt"
      quota={codexGauge} loading={codex.loading} onRefresh={() => refreshUsage("chatgpt")}>
      <QuotaCard title="Codex account" provider="chatgpt" current={provider === "chatgpt"}
        note={codex.limits?.length ? null : codex.loading ? "Checking quota…" : "Account quota unavailable."}>
        {!!codex.limits?.length && <ul>{codex.limits.map((limit, index) => <QuotaRow key={index} name={windowName(limit.windowDurationMins)}
          fraction={(100 - limit.usedPercent) / 100} resetsAt={limit.resetsAt * 1000} color="mint" />)}</ul>}
      </QuotaCard>
    </ProviderUsagePopover>}
    {(geminiConnected || geminiApiConnected) && <ProviderUsagePopover {...props} title="Gemini" logo="gemini"
      quota={geminiGauge} loading={gemini?.loading} onRefresh={geminiConnected ? () => refreshUsage("antigravity") : null}>
      {geminiConnected && <QuotaCard title="Google Antigravity" provider="gemini" current={provider === "antigravity"}
        note={geminiGroups.length ? null : gemini.loading ? "Checking quota…" : "Account quota unavailable."}>
        {geminiGroups.map((group, index) => <div className="provider-quota-group" key={group.name + index}>
          <h4>{group.name}</h4>
          <ul>{group.buckets.map((bucket, row) => <QuotaRow key={bucket.name + row} name={bucket.name} fraction={bucket.remainingFraction}
            amount={bucket.remainingAmount} resetsAt={bucket.resetsAt} color="blue" />)}</ul>
        </div>)}
      </QuotaCard>}
      {geminiApiConnected && <QuotaCard title="Gemini API" provider="gemini" current={provider === "gemini"}>
        <a className="provider-quota-link" href="https://aistudio.google.com/usage" target="_blank" rel="noreferrer">AI Studio usage <ArrowUpRight size={12} /></a>
      </QuotaCard>}
    </ProviderUsagePopover>}
    {(claudeCodeConnected || claudeConnections.length > 0) && <ProviderUsagePopover {...props} title="Claude" logo="anthropic" quota={claudeGauge}>
      {claudeCodeConnected && <QuotaCard title="Claude Code" provider="claude-code" current={provider === "claude-code"}
        note={claudePlan ? "Plan · " + claudePlan : "Claude subscription"}>
        {codeQuota ? <ul>{codeQuota.limits.map(limit => <QuotaRow key={limit.kind} name={limit.label}
          fraction={limit.remainingFraction} resetsAt={limit.resetsAt} color="orange" />)}</ul>
          : <p>Quota appears when Claude Code reports it.</p>}
        <a className="provider-quota-link" href="https://claude.ai/settings/usage" target="_blank" rel="noreferrer">Claude plan usage <ArrowUpRight size={12} /></a>
      </QuotaCard>}
      {!!claudeConnections.length && <QuotaCard title="Claude API" provider="anthropic" current={provider === "anthropic"}
        note={apiQuota ? "Last API response · " + resetFormat.format(apiQuota.observedAt) : "Rate limits appear after a Claude API request."}>
        {apiQuota && <ul>{apiQuota.limits.map(limit => <QuotaRow key={limit.kind} name={claudeLabels[limit.kind] || limit.kind}
          fraction={limit.remainingFraction} resetsAt={limit.resetsAt} color="orange" verb="Refill" />)}</ul>}
        <a className="provider-quota-link" href="https://platform.claude.com/usage/limits" target="_blank" rel="noreferrer">Claude Console limits <ArrowUpRight size={12} /></a>
      </QuotaCard>}
    </ProviderUsagePopover>}
  </div>;
}
