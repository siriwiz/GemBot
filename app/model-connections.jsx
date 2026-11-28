import { contextModelMetadata, contextProfile } from "../lib/context-profile.mjs";
import { checkModelToolUse } from "../lib/tool-use-probe.mjs";
import { capabilityMatches, reasoningModes } from "../lib/compatible-model.mjs";
import { checkCompatibleModel } from "../lib/compatible-probe.mjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, CirclePlus, KeyRound, RefreshCw, Trash2 } from "lucide-react";
import { providers } from "../lib/catalog";
import { defaultConnection, deviceProviders, huggingFaceUrl, openRouterUrl } from "../lib/model-connections";
import { ModelLogo } from "./model-logo";
import { ModelPicker } from "./model-picker";
import { DeviceLogin } from "./device-login";
import { NativeLogin } from "./native-login";
import { localRouterProfile, routerOwner } from "./router-credentials";
import { nativeProvider } from "../lib/native-provider-config.mjs";
import { Button, PageHeading, Status } from "./visuals";

const byProvider = id => providers.find(item => item.id === id) || providers[0];
const providerOptions = providers.map(item => ({ value: item.id, label: item.name, provider: item.id }));
const blank = provider => ({ id: "", title: "", provider: provider.id, url: provider.url, model: provider.model });
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export function ModelsPanel({ workspace, keys, save, activate, remove, api, recordProbeUsage }) {
  const [draft, setDraft] = useState(() => workspace.modelConnections.find(item => item.id === workspace.defaultModelId) || { ...workspace.config, id: defaultConnection });
  const [key, setKey] = useState(keys[draft.id] || "");
  const keyEdited = useRef(false);
  const [localKeys, setLocalKeys] = useState(false);
  useEffect(() => setLocalKeys(localRouterProfile()), []);
  const [models, setModels] = useState([]);
  const [modelDetails, setModelDetails] = useState([]);
  const [catalogSource, setCatalogSource] = useState(null);
  const [openCodeServer, setOpenCodeServer] = useState(null);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [toolChecking, setToolChecking] = useState(false);
  const probeRef = useRef(null);
  useEffect(() => () => probeRef.current?.abort(), []);
  const [auth, setAuth] = useState(null);
  const [code, setCode] = useState("");
  const verifierRef = useRef("");
  const provider = byProvider(draft.provider);
  const native = nativeProvider(provider.id);
  const claude = provider.id === "anthropic";
  const discovered = models.map(model => {
    const details = modelDetails.find(item => item.id === model);
    return {value:model,label:details?.name || model,detail:details ? details.provider + (details.context ? " · " + Math.round(details.context/1000) + "K context" : "") : undefined,model,provider:details?.provider || provider.id};
  });
  const [expiresAt, setExpiresAt] = useState(0);
  const acceptDevice = useCallback(result => {
    keyEdited.current = true;
    setKey(result.key);
    setExpiresAt(result.expiresAt);
    setDraft(value => ({ ...value, auth: "oauth", url: value.provider === "huggingface" ? huggingFaceUrl : value.url }));
  }, []);
  const activeId = workspace.defaultModelId || defaultConnection;
  const configs = [{ ...workspace.config, id: defaultConnection, title: "Base configuration" }, ...workspace.modelConnections];
  const catalogMatches = catalogSource?.provider === draft.provider && catalogSource.url === draft.url;
  const metadata = (catalogMatches ? contextModelMetadata(draft, modelDetails.find(item => item.id === draft.model)?.context) : undefined) || draft.contextMetadata;
  const context = contextProfile({ ...draft, contextMetadata: metadata });
  const rememberedKey = keys[draft.id];
  const savedRouter = draft.provider === "openrouter" && draft.auth === "oauth" && key.startsWith("prism-router:");
  useEffect(() => {
    if (!keyEdited.current && rememberedKey) setKey(rememberedKey);
  }, [draft.id, draft.auth, draft.provider, rememberedKey]);

  useEffect(() => {
    const saved = [{...workspace.config,id:defaultConnection},...workspace.modelConnections].some(item => item.id === draft.id && item.provider === "opencode");
    if (draft.provider !== "opencode" || !saved) return;
    const controller = new AbortController();
    setBusy(true);
    api({action:"models",config:{provider:"opencode"}},controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setModels(result.models);setModelDetails(result.modelDetails || []);setOpenCodeServer(result.server || null);
    }).catch(error => { if (!controller.signal.aborted) setStatus({text:error.message,error:true}); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [draft.id,draft.provider,workspace.config,workspace.modelConnections,api]);

  function select(value, keepKey = true) {
    keyEdited.current = !keepKey;
    setDraft(value);
    setKey(keepKey ? keys[value.id] || "" : "");
    setExpiresAt(0);
    setModels([]);
    setModelDetails([]);
    setCatalogSource(null);
    setOpenCodeServer(null);
    setStatus(null);
    setAuth(null);
    setCode("");
    verifierRef.current = "";
  }

  async function discover(config = draft, secret = key) {
    if (config.provider === "anthropic" && !secret.trim()) {
      setStatus({ error: true, text: "Enter your Claude Console API key first." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const result = await api({ action: "models", config: { ...config, key: secret } });
      setModels(result.models);
      setModelDetails(result.modelDetails || []);
      setCatalogSource({ provider: config.provider, url: config.url });
      if (config.provider === "opencode") setOpenCodeServer(result.server || null);
      if (!nativeProvider(config.provider) && !config.model && result.models.length) setDraft(current => ({ ...current, model: result.models[0] }));
      setStatus({ text: result.models.length ? result.models.length + " models found." : "Connection succeeded. No models were listed." });
    } catch (error) { setStatus({ text: error.message, error: true }); }
    finally { setBusy(false); }
  }

  async function startOAuth() {
    try {
      const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      verifierRef.current = verifier;
      const url = new URL("https://openrouter.ai/auth");
      url.search = new URLSearchParams({ code_challenge: challenge, code_challenge_method: "S256", key_label: draft.title || "GemBot" });
      setCode("");
      setStatus(null);
      setAuth(url.href);
    } catch { setStatus({ error: true, text: "OpenRouter sign-in needs localhost or HTTPS." }); }
  }

  async function connectOAuth() {
    setBusy(true);
    setStatus(null);
    try {
      const existing = configs.find(item => item.id === draft.id && item.provider === "openrouter");
      const store = localRouterProfile() ? { owner: routerOwner(), id: existing?.id || crypto.randomUUID() } : undefined;
      const result = await api({ action: "openrouter_oauth", code: code.trim(), verifier: verifierRef.current, ...(store ? { store } : {}) });
      const config = { ...draft, auth: "oauth", url: openRouterUrl, ...(result.stored ? { id: store.id } : {}) };
      const saved = result.stored ? await save(config, result.key, false) : null;
      setDraft(saved || config);
      setKey(result.key);
      setCode("");
      setAuth(null);
      verifierRef.current = "";
      await discover(saved || config, result.key);
    } catch (error) {
      setStatus({ text: error.message, error: true });
      setBusy(false);
    }
  }

  async function checkCapabilities() {
    const controller = new AbortController(); probeRef.current = controller;
    setBusy(true); setChecking(true); setStatus({ text: "Checking streaming and Thinking…" });
    try {
      const capabilities = await checkCompatibleModel({config:{...draft,key},send:api,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]),onProgress:text=>setStatus({text}),onUsage:row=>recordProbeUsage?.({...row,id:crypto.randomUUID(),at:Date.now(),provider:draft.provider,model:draft.model,connectionId:draft.id===defaultConnection?undefined:draft.id,purpose:"capability_check"})});
      setDraft(current => current.model.trim() === capabilities.model && current.url.trim().replace(/\/+$/, "") === capabilities.url ? {...current,capabilities} : current);
      setStatus({ text: capabilities.effortAccepted ? "Effort accepted. Gateway levels: " + capabilities.supportedEfforts.join(" / ") + ". Save this connection to use them. " + (capabilities.offAccepted ? "" : "Thinking off is not available for this model.") : capabilities.controlVerified ? "Thinking on/off verified. Save this connection to use the detected control." : capabilities.thinkingObserved ? "Thinking detected. On/off control could not be confirmed; the endpoint may ignore the setting." : "Streaming checked. This model did not return Thinking during the check." });
    } catch(error) { setStatus({error:true,text:controller.signal.aborted?"Check cancelled.":error.message}); }
    finally { if(probeRef.current===controller)probeRef.current=null;setBusy(false);setChecking(false); }
  }

  async function checkTools() {
    const controller = new AbortController();
    probeRef.current = controller;
    const checkingConfig = { ...draft, key };
    setBusy(true);
    setToolChecking(true);
    setStatus({ text: "Checking tool use…" });
    setDraft(current => { const { toolCheck, ...connection } = current;return connection; });
    try {
      const toolCheck = await checkModelToolUse({ config: checkingConfig, send: api,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
        onProgress: text => setStatus({ text }),
        onUsage: row => recordProbeUsage?.({ ...row, id: crypto.randomUUID(), at: Date.now(), provider: checkingConfig.provider,
          model: checkingConfig.model, connectionId: checkingConfig.id === defaultConnection ? undefined : checkingConfig.id, purpose: "tool_check" }),
      });
      setDraft(current => current.model === checkingConfig.model && current.url === checkingConfig.url && current.provider === checkingConfig.provider
        ? { ...current, toolCheck } : current);
      setStatus({ error: !toolCheck.passed, text: toolCheck.detail + " " + toolCheck.requests + " model requests. Save this connection to keep the result." });
    } catch (error) {
      setStatus({ error: true, text: controller.signal.aborted ? "Tool check cancelled." : error.message });
    } finally {
      if (probeRef.current === controller) probeRef.current = null;
      setBusy(false);
      setToolChecking(false);
    }
  }

  async function persist(useNow) {
    setBusy(true);
    setStatus(null);
    try {
      const saved = await save({ ...draft, contextMetadata: metadata }, native ? "" : key, useNow);
      if (!saved) { setStatus({ error: true, text: draft.auth === "oauth" && !key ? "Authorize the account before saving." : "Enter a base URL and your API key, or a default model for a local endpoint." }); return; }
      setDraft(saved);
      setStatus({ text: useNow ? "Connection saved and set as default." : "Connection saved." });
    } catch (error) { setStatus({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }

  async function removeConnection() {
    setBusy(true);
    try { await remove(draft.id); select(configs[0]); }
    catch (error) { setStatus({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }

  return <section className="management model-connections">
    <PageHeading title="Models" detail="Save model connections and choose which one each chat uses." action={<Button variant="primary" disabled={busy} onClick={() => select(blank(providers[0]))}><CirclePlus size={17} /> New connection</Button>} />
    <div className="model-layout">
      <div className="panel provider-list">
        {configs.map(item => {
          const vendor = byProvider(item.provider);
          return <button type="button" key={item.id} className={"provider-row " + (item.id === draft.id ? "selected" : "")} onClick={() => select(item)} disabled={busy}>
            <span className={"provider-mark " + vendor.color}><ModelLogo provider={vendor.id} model={item.model} connectionName={item.title} size={22} /></span>
            <span><strong>{item.title}</strong><small>{vendor.name} · {item.model || (nativeProvider(item.provider) ? "Provider default" : "Choose model")}</small></span>
            {item.id === activeId && <span className="active-mark" aria-label="Default connection"><Check size={13} /></span>}
          </button>;
        })}
        {!draft.id && <div className="model-draft-label">New connection</div>}
      </div>
      <form className="panel config-panel" onSubmit={event => { event.preventDefault(); if (!busy) persist(false); }}>
        <div className="panel-title"><span className={"provider-mark " + provider.color}><ModelLogo provider={provider.id} model={draft.model} connectionName={draft.title} size={25} /></span><div><h2>{draft.id === defaultConnection ? "Base configuration" : draft.title || "New model connection"}</h2><p>{provider.detail}</p></div></div>
        {draft.id !== defaultConnection && <label>Connection name<input maxLength={60} value={draft.title || ""} onChange={event => setDraft({ ...draft, title: event.target.value })} placeholder="e.g. Local Qwen" /></label>}
        <ModelPicker label="Provider" options={providerOptions} value={draft.provider} disabled={busy} choose={id => {
          if (id === draft.provider) return;
          const next = byProvider(id);
          select({ ...blank(next), id: draft.id, title: draft.id === defaultConnection ? undefined : draft.title }, false);
        }} />
        {native && <>
          {provider.id === "zcode" ? <><div className="model-auth"><div><strong>ZCode account · GLM</strong><small>Uses the account signed in to ZCode. Credentials stay on this computer. Model access depends on your plan.</small></div><Button disabled={busy} onClick={() => discover()}>Connect ZCode</Button></div><ModelPicker label="ZCode account plan" value={draft.variant || "coding"} options={[{value:"coding",label:"Z.ai Coding Plan",provider:"zcode"},{value:"start",label:"ZCode Start Plan",provider:"zcode"}]} choose={variant=>setDraft({...draft,variant})} disabled={busy}/></> : provider.id === "opencode" ? <div className="model-auth opencode-auth">
            <div><strong><ModelLogo provider="opencode" /> {openCodeServer ? "OpenCode connected" : "Connect your OpenCode models"}</strong>
              <small>{openCodeServer ? "Desktop " + openCodeServer.version + " · " + (openCodeServer.transport === "acp" ? "Native ACP" : openCodeServer.url) : "Open OpenCode Desktop on this computer, then connect. Your existing sign-in stays in OpenCode."}</small></div>
            <Button disabled={busy} onClick={() => discover()}><RefreshCw size={15} className={busy ? "spin" : ""} />{openCodeServer ? "Refresh models" : "Connect OpenCode"}</Button>
          </div> : <NativeLogin key={provider.id} provider={provider.id} api={api} disabled={busy} />}
          <label>Model ID <span className="optional">Optional</span><input value={draft.model} maxLength={240} onChange={event => setDraft({ ...draft, model: event.target.value })} placeholder="Provider default" /></label>
          {models.length > 0 && <ModelPicker label="Available models" options={[{ value: "", label: "Provider default", provider: provider.id }, ...discovered]} value={draft.model} emptyLabel={draft.model || "Provider default"} disabled={busy} choose={model => setDraft({ ...draft, model, ...(provider.id === "opencode" ? {variant:undefined} : {}) })} />}
          {provider.id === "opencode" && modelDetails.find(item => item.id === draft.model)?.variants?.length > 0 && <ModelPicker label="OpenCode variant" value={draft.variant || ""} emptyLabel="OpenCode default" options={[{value:"",label:"OpenCode default",provider:"opencode"},...modelDetails.find(item => item.id === draft.model).variants.map(variant => ({value:variant,label:variant,provider:"opencode"}))]} choose={variant=>setDraft({...draft,variant:variant || undefined})} disabled={busy} />}
          <p className="field-note">{provider.id === "zcode" ? "Uses your ZCode Coding Plan account for model inference only. Tools, Rooms and Memory stay in GemBot. GLM models may require thinking; this connection currently requests low effort. The listed models come from the official Coding Plan template; availability depends on your account." : provider.id === "opencode" ? "Uses the models enabled in OpenCode Desktop. Prism handles tools, memory, Rooms and approvals. Native ACP streams model responses and reported token usage. Prism executes tools with your existing approvals. The selected OpenCode variant controls thinking." : "Runs through the provider’s CLI on this computer. Sign-in stays with that CLI. Prism can request tools through this connection. Workspace tools use the connected folder and your shared approval setting."}</p>
        </>}
        {provider.id !== "demo" && !native && <>
          <label>Base URL<input required type="url" readOnly={claude || (draft.auth === "oauth" && draft.provider !== "azure")} value={draft.url} onChange={event => setDraft({ ...draft, url: event.target.value })} placeholder={draft.provider === "azure" ? "https://resource.services.ai.azure.com/openai/v1" : "https://your-provider.example/v1"} /></label>
          {claude && <div className="model-auth claude-auth">
            <div><strong><ModelLogo provider="anthropic" /> Claude Console</strong><small>Use a Console API key. Usage is billed to your Claude Console workspace.</small></div>
            <a className="button secondary" href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener noreferrer">Get API key <ArrowUpRight size={14} /></a>
          </div>}
          {draft.provider === "openrouter" && <div className="model-auth">
            <div><strong><KeyRound size={15} /> OpenRouter OAuth</strong><small>{draft.auth === "oauth" && key ? (savedRouter ? "Connected · Saved on this device" : "Connected for this session") : "Sign in with your OpenRouter account"}</small></div>
            <Button disabled={busy} onClick={startOAuth}>{draft.auth === "oauth" && key ? "Reconnect" : "Sign in"}</Button>
            {auth && <div className="model-auth-code">
              <a className="button secondary" href={auth} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={15} /> Authorize on OpenRouter</a>
              <label>Authorization code<input autoComplete="off" value={code} onChange={event => setCode(event.target.value)} placeholder="Paste the code from OpenRouter" maxLength={2048} /></label>
              <Button variant="primary" onClick={connectOAuth} disabled={busy || !code.trim()}>Connect</Button>
            </div>}
          </div>}
          {deviceProviders.includes(draft.provider) && <DeviceLogin key={draft.provider + ":" + draft.id} provider={draft.provider} api={api} onConnected={acceptDevice} disabled={busy} />}
          {expiresAt > 0 && <p className="field-note">Access token expires at {new Date(expiresAt).toLocaleTimeString()}.</p>}
          {draft.auth !== "oauth" ? <label>API key {!claude && <span className="optional">Optional for local providers</span>}<input required={claude} type="password" autoComplete="off" value={key} onChange={event => { keyEdited.current = true; setKey(event.target.value); }} placeholder="Enter API key" /></label>
            : <button className="text-btn" type="button" disabled={busy} onClick={() => { keyEdited.current = true; setDraft({ ...draft, auth: undefined }); setKey(""); setExpiresAt(0); }}>Use an API key instead</button>}
          <label>{draft.provider === "azure" ? "Deployment name" : "Default model"} <span className="optional">Optional with a connected account</span><input maxLength={240} value={draft.model} onChange={event => setDraft({ ...draft, model: event.target.value })} placeholder="Choose here or in chat" /></label>
          {models.length > 0 && <ModelPicker label="Discovered models" options={discovered} value={draft.model} emptyLabel="Choose a model" disabled={busy} choose={model => setDraft({ ...draft, model })} />}
          <p className="field-note">{savedRouter ? "The authorized key is encrypted in your Windows profile." : draft.auth === "oauth" ? "Account authorization is managed by the provider." : localKeys ? "API keys are encrypted with your Windows account when saved. They are restored on this device after restarting." : "Manual keys stay in this browser session. Save encrypted keys from GemBot on your Windows computer."}</p>
        </>}
        {draft.provider !== "demo" && <label>Context window <span className="optional">Tokens</span>
          <input type="number" min={1024} max={16777216} step={1} value={draft.contextWindowOverride || ""} placeholder={context.window ? String(context.window) : "Auto"}
            onChange={event => setDraft({ ...draft, contextWindowOverride: event.target.valueAsNumber || undefined })} />
          <small className="field-note">{context.window ? context.window.toLocaleString("en-US") + " effective tokens · " + context.source : "The model has not reported a context limit."}</small>
        </label>}
        {draft.provider === "custom" && <section className="compatible-settings" aria-label="Streaming and Thinking">
          <div className="compatible-heading"><strong>Streaming & Thinking</strong><span>Compatible API</span></div>
          <label>Thinking API<select aria-label="Thinking API" value={draft.reasoningMode || "auto"} disabled={busy} onChange={event=>setDraft({...draft,reasoningMode:event.target.value})}>{reasoningModes.map(mode=><option key={mode.id} value={mode.id}>{mode.label}</option>)}</select></label>
          <p className="field-note">Thinking is shown when the API returns it. Speed updates while streaming; ≈ marks an estimate when live token counts are unavailable.</p>
          {capabilityMatches(draft) && <div className="compatible-check-results" role="status">
            <span data-ok={draft.capabilities.streaming}>Stream <b>{draft.capabilities.streaming?"SSE":"Single response"}</b></span>
            <span data-ok={draft.capabilities.thinkingObserved}>Thinking <b>{draft.capabilities.thinkingObserved?(draft.capabilities.thinkingText?"Detected":"Token counts only"):"Not observed"}</b></span>
            <span data-ok={draft.capabilities.effortAccepted || draft.capabilities.controlVerified}>{draft.capabilities.supportedEfforts?.length ? "Effort" : "On / off"} <b>{draft.capabilities.effortAccepted ? draft.capabilities.supportedEfforts.join(" / ") : draft.capabilities.controlVerified?"Verified":"Unconfirmed"}</b></span>
            <span data-ok={draft.capabilities.usage}>Usage <b>{draft.capabilities.usage?"API reported":"Not reported"}</b></span>
          </div>}
          <div className="compatible-check-actions"><Button disabled={busy || !draft.url || !draft.model || draft.reasoningMode === "default"} onClick={checkCapabilities}><RefreshCw size={15} className={checking?"spin":""}/>{checking?"Checking…":"Check streaming & Thinking"}</Button>{checking && <Button onClick={()=>probeRef.current?.abort()}>Cancel check</Button>}</div>
          <small className="field-note">A check uses up to three short model requests. Connection changes take effect after saving.</small>
        </section>}
        {draft.provider !== "demo" && <section className="tool-use-check" aria-label="Tool use check">
          <div className="compatible-check-actions">
            <Button disabled={busy || !draft.model || (!native && !draft.url)} onClick={checkTools}>
              <RefreshCw size={15} className={toolChecking ? "spin" : ""}/>{toolChecking ? "Checking tools…" : "Check tool use"}
            </Button>
            {toolChecking && <Button onClick={() => probeRef.current?.abort()}>Cancel check</Button>}
          </div>
          {draft.toolCheck?.model === draft.model && draft.toolCheck?.provider === draft.provider &&
            draft.toolCheck.url === String(draft.url || "").trim().replace(/\/+$/, "") &&
            <p className="field-note">{draft.toolCheck.passed ? "Tool use verified" : "Tool use needs attention"} · {draft.toolCheck.requests} requests · {(draft.toolCheck.elapsedMs / 1000).toFixed(1)}s</p>}
          <small className="field-note">Tests a calculation and its tool result. Uses up to three short model requests.</small>
        </section>}
        <div className="form-actions">
          {!["demo", "azure", "opencode", "claude-code"].includes(provider.id) && <Button onClick={() => discover()} disabled={busy || (!native && !draft.url)}><RefreshCw size={15} className={busy ? "spin" : ""} /> Discover models</Button>}
          {draft.id && draft.id !== defaultConnection && <Button disabled={busy} onClick={removeConnection}><Trash2 size={15} /> Remove</Button>}
          {draft.id && draft.id !== activeId && <Button disabled={busy || (draft.provider === "openrouter" && !draft.model)} onClick={() => activate(draft.id)}>Set as default</Button>}
          {!draft.id && <Button disabled={busy} onClick={event => { if (event.currentTarget.form.reportValidity()) persist(true); }}>Save as default</Button>}
          <Button type="submit" variant="primary" disabled={busy}><Check size={16} /> Save connection</Button>
        </div>
        <Status message={status} />
      </form>
    </div>
  </section>;
}
