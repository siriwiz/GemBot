import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Search } from "lucide-react";
import { providers } from "../lib/catalog";
import { isWorkBuddyConnection } from "../lib/model-logos.mjs";
import { checkCompatibleModel } from "../lib/compatible-probe.mjs";
import { thinkingDisplay, validEfforts } from "../lib/compatible-model.mjs";
import { conversationEffort, defaultConnection, modelCapabilityId, modelEffortChoices } from "../lib/model-connections";
import { ActionMenu, MenuItem } from "./menus";
import { ModelLogo } from "./model-logo";

const vendorName = provider => providers.find(item => item.id === provider)?.name || provider;
const connectionLabel = connection => isWorkBuddyConnection(connection.provider, connection.title)
  ? "WorkBuddy" : connection.title || vendorName(connection.provider);
const modelLabel = name => name?.replace(/^workbuddy\/|\s*\/\s*workbuddy$/gi, "") || name;
const catalogLifetime = 5 * 60 * 1000;

function Catalog({ connection, secret, currentModel, api, cache, back, pick }) {
  const [search, setSearch] = useState("");
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const input = useRef(null);
  const searchable = connection.provider !== "demo";

  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!searchable) return;
    const saved = cache.get(connection.id);
    if (!attempt && saved?.connection === connection && saved.secret === secret && saved.expires > Date.now()) {
      setResult(saved.result);
      return;
    }
    const controller = new AbortController();
    api({ action: "models", config: { ...connection, key: secret } }, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      .then(data => {
        if (controller.signal.aborted) return;
        const records = new Map((data.modelDetails || []).map(item => [item.id, item]));
        const models = (data.models || []).filter(id => typeof id === "string" && id.length > 0 && id.length <= 240)
          .map(id => records.get(id) || { id });
        const result = { models };
        cache.set(connection.id, { connection, secret, result, expires: Date.now() + catalogLifetime });
        setResult(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ models: [], unavailable: true });
      });
    return () => controller.abort();
  }, [api, attempt, cache, connection, searchable, secret]);

  const query = search.trim().toLowerCase();
  const models = new Map();
  for (const id of [currentModel, connection.model]) if (id) models.set(id, { id });
  for (const item of result?.models || []) models.set(item.id, item);
  const matches = [...models.values()].filter(item => !query || item.id.toLowerCase().includes(query) || item.name?.toLowerCase().includes(query));
  const manual = result && !result.models.length && query && matches.length === 0 && search.trim().length <= 240;

  return <>
    <div className="composer-model-head">
      <MenuItem keepOpen onClick={back}><ChevronLeft size={14} /><span>Providers</span></MenuItem>
      {searchable && <MenuItem keepOpen disabled={!result} onClick={() => { setResult(null); setAttempt(value => value + 1); }}><RefreshCw size={13} aria-hidden="true" /><span className="composer-model-sr">Refresh models</span></MenuItem>}
    </div>
    <div className="composer-model-provider"><ModelLogo provider={connection.provider} connectionName={connection.title} size={15} />{connectionLabel(connection)}</div>
    {searchable && <label className="composer-model-search"><Search size={14} aria-hidden="true" /><input ref={input} aria-label="Search models" placeholder="Search models" value={search} maxLength={240} onChange={event => setSearch(event.target.value)} /></label>}
    {!query && (connection.model || !searchable) && <MenuItem selected={currentModel === connection.model} onClick={() => pick(connection, models.get(connection.model))}>
      <ModelLogo provider={connection.provider} model={connection.model} />
      <span className="menu-agent-label"><strong>{connection.model || "Demo"}</strong><small>Connection default</small></span>
    </MenuItem>}
    {searchable && !result && <p className="composer-model-status" role="status">Loading models…</p>}
    {result?.unavailable && <p className="composer-model-status" role="status">Couldn’t list models. You can still enter a model ID.</p>}
    {result && !result.unavailable && !result.models.length && <p className="composer-model-status" role="status">This connection returned no models.</p>}
    {matches.filter(item => query || item.id !== connection.model).slice(0, 120).map(item => <MenuItem key={item.id}
      selected={item.id === currentModel} onClick={() => pick(connection, item)}>
      <ModelLogo provider={item.provider || connection.provider} model={item.id} />
      <span className="menu-agent-label"><strong>{item.name || item.id}</strong>{item.name && item.name !== item.id && <small>{item.id}</small>}</span>
    </MenuItem>)}
    {result?.models.length > 0 && !matches.length && <p className="composer-model-status" role="status">No models match your search.</p>}
    {matches.length > 120 && <p className="composer-model-status">Search to see more models.</p>}
    {manual && <MenuItem onClick={() => pick(connection, { id: search.trim() })}>Use model ID “{search.trim()}”</MenuItem>}
  </>;
}

export function ComposerModelMenu({ workspace, room, agent, current, keys, api, change, manage, disabled, recordProbeUsage, saveCapability }) {
  const [view, setView] = useState("summary");
  const [providerId, setProviderId] = useState(null);
  const cache = useRef(new Map());
  const submenu = useRef(null);
  useEffect(() => {
    if ((view === "providers" || view === "effort") && submenu.current) {
      submenu.current.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [view]);
  const base = useMemo(() => ({ ...workspace.config, id: defaultConnection }), [workspace.config]);
  const connections = [base, ...workspace.modelConnections];
  const activeId = current.id || defaultConnection;
  const connection = connections.find(item => item.id === providerId);
  const choices = modelEffortChoices(current);
  const effort = conversationEffort(workspace, room, agent, current);
  const effortLabel = choices.length ? choices.find(item => item.id === effort)?.label || thinkingDisplay(current, effort) : "Auto";
  const [probe, setProbe] = useState(null);
  const [probeRequest, setProbeRequest] = useState(null);
  const canCheck = current.provider === "custom" && current.reasoningMode !== "default" && Boolean(current.model && current.url);
  const probeKey = modelCapabilityId(current);
  const cached = workspace.modelCapabilities?.some(item => item.id === probeKey);
  const legacyChecked = room.modelCapability?.connectionId === activeId &&
    room.modelCapability.provider === current.provider && room.modelCapability.url === current.url &&
    room.modelCapability.result?.model === current.model;
  const checked = cached || legacyChecked;
  const retainLegacy = useEffectEvent(() => saveCapability({ ...room.modelCapability, id: probeKey }, false));
  useEffect(() => {
    if (legacyChecked && !cached) retainLegacy();
  }, [legacyChecked, cached, probeKey]);
  const runProbe = useEffectEvent(async controller => {
    const { key, ...connection } = current;
    setProbe({ key: probeKey, state: "checking" });
    try {
      const result = await checkCompatibleModel({
        config: { ...connection, key }, send: api,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
        onUsage: row => recordProbeUsage?.({ ...row, id: crypto.randomUUID(), at: Date.now(), provider: connection.provider,
          model: connection.model, connectionId: connection.id, purpose: "capability_check" }),
      });
      if (controller.signal.aborted) return;
      saveCapability({ id: probeKey, connectionId: activeId, provider: connection.provider, url: connection.url, result });
      setProbe(null);
    } catch {
      if (!controller.signal.aborted) setProbe({ key: probeKey, state: "failed" });
    }
  });

  useEffect(() => {
    if (probeRequest?.key !== probeKey || !canCheck || choices.length || checked) return;
    const controller = new AbortController();
    void runProbe(controller);
    return () => controller.abort();
  }, [canCheck, choices.length, checked, probeKey, probeRequest, current.key]);

  function openEffort() {
    setView("effort");
    if (canCheck && !checked && !choices.length && probeRequest?.key !== probeKey) setProbeRequest({ key: probeKey });
  }

  const label = modelLabel(current.model) || (current.provider === "demo" ? "Demo" : "Choose model");

  function pick(connection, item) {
    const override = item && item.id !== connection.model
      ? { model: item.id, provider: connection.provider, url: connection.url, context: item.context }
      : undefined;
    const model = item?.id || connection.model;
    const declared = item?.reasoning;
    if (connection.provider === "custom" && [undefined, "auto", "effort"].includes(connection.reasoningMode) &&
        declared?.protocol === "effort" && Array.isArray(declared.efforts)) {
      const supportedEfforts = [...new Set(declared.efforts.filter(value => validEfforts.includes(value)))];
      if (supportedEfforts.length) {
        const id = modelCapabilityId({ ...connection, model });
        const result = { model, url: connection.url, protocol: "effort", checkedAt: Date.now(), effortAccepted: true,
          supportedEfforts, defaultEffort: supportedEfforts.includes(declared.default) ? declared.default : supportedEfforts[0] };
        saveCapability({ id, connectionId: connection.id, provider: connection.provider, url: connection.url, result }, false);
      }
    }
    const sameModel = connection.id === activeId && (item?.id || connection.model) === current.model;
    change({ modelConnectionId: connection.id, modelOverride: override, ...(!sameModel ? { modelEffort: undefined, modelCapability: undefined } : {}) });
  }

  function openCatalog(id) {
    setProviderId(id);
    setView("catalog");
  }

  return <ActionMenu label="Model and effort" placement="above" align="end" caret disabled={disabled}
    panelClassName={"composer-model-popover composer-model-" + view}
    className="model-option model-menu" onOpenChange={open => { if (!open) setView("summary"); }}
    trigger={<><ModelLogo provider={current.provider} model={current.model} connectionName={current.model ? undefined : current.title} size={15} /><span>{label}</span></>}>
    {view === "summary" && <>
      <MenuItem keepOpen onClick={() => openCatalog(activeId)}><strong>Model</strong><span className="composer-model-value">{label}</span><ChevronRight size={13} /></MenuItem>
      <MenuItem keepOpen onClick={openEffort}><strong>Effort</strong><span className="composer-model-value">{effortLabel}</span><ChevronRight size={13} /></MenuItem>
    </>}
    {view === "catalog" && connection && <>
      <Catalog key={connection.id} connection={connection} secret={keys[connection.id]} currentModel={activeId === connection.id ? current.model : undefined}
        api={api} cache={cache.current} back={() => setView("providers")} pick={pick} />
    </>}
    {view === "providers" && <div ref={submenu}>
      <div className="composer-model-head"><MenuItem keepOpen onClick={() => setView("summary")}><ChevronLeft size={14} /> Providers</MenuItem></div>
      <MenuItem selected={room.modelConnectionId == null} onClick={() => change({ modelConnectionId: undefined, modelOverride: undefined, modelEffort: undefined, modelCapability: undefined })}>Use agent or workspace default</MenuItem>
      {connections.map(item => <MenuItem keepOpen key={item.id} onClick={() => openCatalog(item.id)}>
        <ModelLogo provider={item.provider} model={item.model} connectionName={item.title} />
        <span className="menu-agent-label"><strong>{connectionLabel(item)}</strong>{item.title && <small>{vendorName(item.provider)}</small>}</span>
        <ChevronRight size={13} className="composer-model-arrow" />
      </MenuItem>)}
      <MenuItem onClick={manage}><Plus size={14} /> Connect a provider</MenuItem>
    </div>}
    {view === "effort" && <div ref={submenu}>
      <div className="composer-model-head"><MenuItem keepOpen onClick={() => setView("summary")}><ChevronLeft size={14} /> Effort</MenuItem></div>
      {choices.length > 0 ? <>
        <MenuItem selected={!room.modelEffort} onClick={() => change({ modelEffort: undefined })}>Use agent or workspace default</MenuItem>
        {choices.map(item => <MenuItem key={item.id} selected={item.id === room.modelEffort} onClick={() => change({ modelEffort: item.id })}>{item.label}</MenuItem>)}
      </> : canCheck && !checked ? <>
        <p className="composer-model-status" role="status">{probe?.key === probeKey && probe.state === "failed"
          ? "Couldn’t verify Effort for this model." : "Checking Effort for this model…"}</p>
        {probe?.key === probeKey && probe.state === "failed" && <MenuItem keepOpen onClick={() => setProbeRequest({ key: probeKey })}><RefreshCw size={13} /> Retry check</MenuItem>}
      </> : <p className="composer-model-status" role="status">{!current.model && current.provider !== "demo"
        ? "Choose a model in chat first." : "This connection has no verified Effort controls for this model."}</p>}
    </div>}
  </ActionMenu>;
}
