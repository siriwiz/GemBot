import { AgentAppearance } from "./agent-appearance";
import { PixelBanner } from "./pixel-banner";
import { agentAccents, agentAccent } from "../lib/agent-colors.mjs";
import { PixelLoadingField, PixelLoader } from "./agent-activity";
import { ModelPicker } from "./model-picker";
import { AgentAvatar, avatarIcons } from "./agent-profile";
import { agentHandle } from "../lib/studio-data";
import { packsFor, toolPacks } from "../lib/advanced-tool-catalog";
import { projectAccess } from "../lib/local-tool-catalog";
import { thinkingLevels } from "../lib/workspace";
import { useEffect, useRef, useState } from "react";
import { prepareAvatar } from "../lib/avatar";
import { AgentWorkStatus } from "./run-usage";
import { ProfileSettingsRow } from "./user-profile";
import { ArrowDownToLine, ArrowUpFromLine, Check, CircleHelp, Clock3, Pencil, Plus, RefreshCw, Server, Upload, Wrench } from "lucide-react";
import { ArrowLabel, Button, Dialog, PageHeading, Status, Tile } from "./visuals";

export function AgentsPanel({ agents, running, start, edit, openProfile, selectedProfileId, profilePanel }) {
  return <div className="management">
    <PageHeading eyebrow="Workspace" title="Agents" detail="Give your assistant a role, instructions and a consistent voice." action={<Button variant="primary" onClick={() => edit(null)}><Plus size={17} /> New agent</Button>} />
    <div className={"agents-layout" + (profilePanel ? " has-profile" : "")}>
      <div className="collection-grid">
        {agents.map(agent => <article className="panel collection-card" key={agent.id}>
          <button type="button" className="agent-card-identity" onClick={() => openProfile(agent.id)} aria-label={"View " + agent.name + " profile"} aria-expanded={selectedProfileId === agent.id} aria-controls={selectedProfileId === agent.id ? "directory-agent-profile" : undefined}>
            <AgentAvatar agent={agent} /><span><strong>{agent.name}</strong><small>@{agentHandle(agent)}</small></span>
          </button>
          <p>{agent.detail || "Custom instructions"}</p>
          <AgentWorkStatus run={running} agent={agent} /><div className="collection-actions"><button className="text-btn" onClick={() => start(agent.id)}><ArrowLabel>Open chat</ArrowLabel></button><button className="text-btn quiet" onClick={() => edit(agent)}><Pencil size={14} /> Edit profile</button></div>
        </article>)}
      </div>
      {profilePanel}
    </div>
  </div>;
}

export function AgentDialog({ agent, close, save, remove, connectors, skills, models, baseModel }) {
  const [draft, setDraft] = useState({ name: "", detail: "", prompt: "", icon: "spark", color: "purple", ...agent });
  const [avatarStatus, setAvatarStatus] = useState(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInput = useRef(null);
  const [editorSection, setEditorSection] = useState("profile");
  const [editorError,setEditorError]=useState(null);
  const fieldsRef=useRef(null);
  useEffect(()=>{if(fieldsRef.current)fieldsRef.current.scrollTop=0;},[editorSection]);
  const toolAccess = draft.toolAccess || (agent?.id && !agent.custom ? "all" : "assigned");

  async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarStatus(null);
    setAvatarBusy(true);
    try {
      const avatar = await prepareAvatar(file);
      setDraft(current => ({ ...current, avatar, avatarMode:"image" }));
    } catch (error) {
      setAvatarStatus({ text: error.message, error: true });
    } finally {
      setAvatarBusy(false);
    }
  }
  return <Dialog title={agent?.id ? "Edit agent" : "New agent"} close={close} wide className="agent-editor-dialog">
    <form noValidate className="dialog-form agent-editor-form" onSubmit={event => { event.preventDefault(); if(!draft.name.trim()||!draft.prompt.trim()){setEditorSection(!draft.name.trim()?"profile":"instructions");setEditorError({error:true,text:!draft.name.trim()?"Give your agent a name.":"Add system instructions before saving."});return;}setEditorError(null);if (!avatarBusy) save(draft); }}>
      <header className="agent-editor-hero agent-settings-header"><PixelBanner color={draft.color}/><div className="editor-identity"><button type="button" className="editor-avatar" aria-label="Customize agent appearance" onClick={()=>setEditorSection("appearance")}><AgentAvatar agent={draft} size="large"/></button><div className="agent-settings-identity"><span>{agent?.id?"AGENT SETTINGS":"CREATE AN AGENT"}</span><h1>{draft.name || "Your agent"}</h1><div className="agent-settings-handle">@{draft.handle || agentHandle(draft) || "your-agent"}</div>{draft.detail&&<p>{draft.detail}</p>}</div></div></header>
      <nav className="agent-editor-nav" aria-label="Agent settings sections">{[["profile","Profile"],["appearance","Appearance"],["instructions","Instructions"],["model","Model & access"],["tools","Tools & skills"]].map(([key,label])=><button type="button" key={key} aria-current={editorSection===key?"page":undefined} onClick={()=>setEditorSection(key)}>{label}</button>)}</nav>
      <div className="agent-editor-fields" ref={fieldsRef}><Status message={editorError}/>
        <section className="agent-editor-section" data-agent-section="profile" hidden={editorSection!=="profile"}><h2>Profile</h2>
      <label>Name<input aria-label="Name" required maxLength={48} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder="e.g. Product strategist" /></label>
      <label>Short description<input aria-label="Short description" maxLength={100} value={draft.detail} onChange={event => setDraft({ ...draft, detail: event.target.value })} placeholder="What does this agent help with?" /></label>
      <label>Handle<input aria-label="Handle" value={draft.handle || ""} maxLength={48} placeholder="builder" onChange={event => setDraft({ ...draft, handle: event.target.value })} /></label>
      <fieldset className="avatar-field">
        <legend>Profile picture</legend>
        <div className="avatar-upload">
          <AgentAvatar agent={draft} size="large" />
          <div>
            <input ref={avatarInput} type="file" aria-label="Upload profile picture" accept="image/png,image/jpeg,image/webp" onChange={uploadAvatar} hidden />
            <div className="avatar-actions">
              <Button disabled={avatarBusy} onClick={() => avatarInput.current?.click()}><Upload size={15} />{avatarBusy ? "Preparing…" : draft.avatar ? "Change picture" : "Upload picture"}</Button>
              {draft.avatar && <Button disabled={avatarBusy} onClick={() => { setDraft(current => ({ ...current, avatar: "", avatarMode:"icon" })); setAvatarStatus(null); }}>Remove picture</Button>}
            </div>
            <p className="field-note">PNG, JPEG or WebP up to 8 MB. Cropped to a square.</p>
          </div>
        </div>
        <Status message={avatarStatus} />
        <label>{draft.avatar ? "Fallback icon" : "Avatar icon"}<select value={draft.icon} onChange={event => setDraft({ ...draft, icon: event.target.value })}>{avatarIcons.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </fieldset>
      <fieldset className="agent-accent-picker"><legend>Accent</legend><p className="field-note">Choose this agent’s color. Loading, profile and mentions follow it.</p>
        <div className="agent-accent-options" role="group" aria-label="Agent accent colors">{agentAccents.map(accent=><button key={accent.id} type="button" className="agent-accent-option" data-agent-accent={accent.id} aria-label={accent.label + " accent"} aria-pressed={agentAccent(draft.color).id === accent.id} title={accent.label + " · " + accent.light + " / " + accent.dark} onClick={()=>setDraft(current=>({...current,color:accent.id}))}>
          <span className="accent-swatch" aria-hidden="true"/><span><strong>{accent.label}</strong><code className="accent-light-code">{accent.light.toUpperCase()}</code><code className="accent-dark-code">{accent.dark.toUpperCase()}</code></span>{agentAccent(draft.color).id === accent.id && <Check size={13}/>}</button>)}</div>
        <div className="agent-accent-preview" data-agent-accent={agentAccent(draft.color).id} aria-label="Agent accent preview"><PixelLoadingField color={draft.color}/><AgentAvatar agent={draft} size="small"/><span><strong>{draft.name || "Your agent"}<PixelLoader color={draft.color} phase="tools"/></strong><small>Using tools · {agentAccent(draft.color).label}</small></span><span className="accent-preview-label">Live preview</span></div>
      </fieldset>
        </section>
        <section className="agent-editor-section" data-agent-section="appearance" hidden={editorSection!=="appearance"}><h2>Appearance</h2><p className="field-note">A character of its own. Shape, color and animate your agent.</p><AgentAppearance draft={draft} setDraft={setDraft}/></section>
        <section className="agent-editor-section" data-agent-section="instructions" hidden={editorSection!=="instructions"}><h2>Instructions</h2>
      <label>System instructions<textarea aria-label="System instructions" required rows={6} maxLength={20000} value={draft.prompt} onChange={event => setDraft({ ...draft, prompt: event.target.value })} placeholder="Define the role and how the agent should respond." /></label>
      <label>Personality and voice<textarea aria-label="Personality and voice" rows={3} maxLength={3000} placeholder="Concise, speaks Thai, explains tradeoffs" value={draft.personality || ""} onChange={event => setDraft({ ...draft, personality: event.target.value })} /></label>
        </section>
        <section className="agent-editor-section" data-agent-section="model" hidden={editorSection!=="model"}><h2>Model & access</h2>
      <ModelPicker label="Model connection" value={draft.modelConnectionId || ""} emptyLabel="Workspace default" options={[
        { value: "", label: "Workspace default" },
        { value: "workspace-default", label: "Base configuration", provider: baseModel.provider, model: baseModel.model },
        ...models.map(item => ({ value: item.id, label: item.title, provider: item.provider, model: item.model, detail: item.model })),
      ]} choose={id => setDraft({ ...draft, modelConnectionId: id || undefined })} />
      <div className="form-columns"><label>Base model ID override<input aria-label="Base model ID override" disabled={Boolean(draft.modelConnectionId && draft.modelConnectionId !== "workspace-default")} value={draft.model || ""} placeholder="Use the base model ID" onChange={event => setDraft({ ...draft, model: event.target.value })} /></label><label>Thinking override<select aria-label="Thinking override" value={draft.thinking || ""} onChange={event => setDraft({ ...draft, thinking: event.target.value })}><option value="">Use workspace setting</option>{thinkingLevels.map(level => <option key={level.id} value={level.id}>{level.label}</option>)}</select></label></div>
      <div className="form-columns"><label>Memory access<select aria-label="Memory access" value={draft.memory || "all"} onChange={event => setDraft({ ...draft, memory: event.target.value })}><option value="all">Workspace and assigned context</option><option value="room">Room, category and own memory</option><option value="off">Off</option></select></label><label>Connectors<select aria-label="Connectors" value={toolAccess} onChange={event => setDraft({ ...draft, toolAccess: event.target.value })}><option value="assigned">Assigned connectors</option><option value="all">All enabled connectors</option><option value="none">None</option></select></label></div>
      <label>Workspace access<select aria-label="Workspace access" value={projectAccess(draft)} onChange={event => setDraft({ ...draft, localAccess: event.target.value })}><option value="off">Off</option><option value="read">Read files and Git diff</option><option value="write">Read and edit</option><option value="terminal">Read, edit, browser and approved commands</option></select></label>
        </section>
        <section className="agent-editor-section" data-agent-section="tools" hidden={editorSection!=="tools"}><h2>Tools & skills</h2>
      <fieldset><legend>Built-in plugins</legend>{toolPacks.map(pack => <label className="check-row" title={pack.detail} key={pack.id}><input type="checkbox" checked={packsFor(draft).includes(pack.id)} onChange={event => setDraft({ ...draft, toolPacks: event.target.checked ? [...packsFor(draft), pack.id] : packsFor(draft).filter(id => id !== pack.id) })} />{pack.label}</label>)}</fieldset>
      {toolAccess === "assigned" && connectors.length > 0 && <fieldset><legend>Assigned connectors</legend>{connectors.map(item => <label className="check-row" key={item.id}><input type="checkbox" checked={(draft.connectorIds || []).includes(item.id)} onChange={event => setDraft({ ...draft, connectorIds: event.target.checked ? [...(draft.connectorIds || []), item.id] : (draft.connectorIds || []).filter(id => id !== item.id) })} />{item.name}</label>)}</fieldset>}
      {skills.length > 0 && <fieldset><legend>Preferred skills</legend>{skills.map(item => <label className="check-row" key={item.id}><input type="checkbox" checked={(draft.skillIds || []).includes(item.id)} onChange={event => setDraft({ ...draft, skillIds: event.target.checked ? [...(draft.skillIds || []), item.id] : (draft.skillIds || []).filter(id => id !== item.id) })} />{item.title}</label>)}</fieldset>}
        </section>
      </div>
      <div className="dialog-actions">{agent?.id && agent.custom && <Button variant="danger" onClick={() => remove(agent.id)}>Delete</Button>}<div className="push" /><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={avatarBusy}>Save agent</Button></div>
    </form>
  </Dialog>;
}

export function ToolsPanel({ connectors, builtins, toggleBuiltins, edit, toggleConnector, appConnections }) {
  connectors=connectors.filter(item=>item.type!=="app");
  return <div className="management">
    <PageHeading eyebrow="Workspace" title="Tools & integrations" detail="Connect tools your agent can use during a conversation." action={<Button variant="primary" onClick={() => edit(null)}><Plus size={17} /> Add connector</Button>} />
    {appConnections}
    <section aria-labelledby="built-in-plugins-title">
      <div className="section-title">
        <h2 id="built-in-plugins-title">Built-in plugins</h2>
        <label className="plugin-switch"><span>General-purpose tools</span><button className={"switch " + (builtins ? "on" : "")} role="switch" aria-checked={builtins} aria-label="Enable general-purpose tools" onClick={toggleBuiltins}><span /></button></label>
      </div>
      <div className="collection-grid">
        <article className="panel tool-card"><Tile icon="braces" color="mint" /><div><h3>Calculator</h3><p>Compute arithmetic with two numbers.</p></div></article>
        <article className="panel tool-card"><Tile icon="wave" color="blue" /><div><h3>Current time</h3><p>Check the date and time in any timezone.</p></div></article>
        {toolPacks.map(pack => <article className="panel tool-card" key={pack.id}><Tile icon="layers" color="purple" /><div><h3>{pack.label}</h3><p>{pack.detail}</p></div></article>)}
        <article className="panel tool-card"><Tile icon="file" color="blue" /><div><h3>Local Work</h3><p>Link a project folder to read, edit or delete files, review diffs and publish files to Canvas.</p></div></article>
        <article className="panel tool-card"><Tile icon="search" color="purple" /><div><h3>Visual QA</h3><p>Hover, inspect computed styles and compare a local preview before and after interactions.</p></div></article>
        <article className="panel tool-card"><Tile icon="code" color="mint" /><div><h3>PowerShell</h3><p>Run approved commands, npm checks and background jobs with terminal access.</p></div></article>
        <article className="panel tool-card"><Tile icon="braces" color="blue" /><div><h3>Code Intelligence</h3><p>Outline source files and check diagnostics for recent edits.</p></div></article>
        <article className="panel tool-card"><Tile icon="file" color="mint" /><div><h3>Local Data & SQL</h3><p>Query project CSV, JSON, SQLite and Parquet files with SQL.</p></div></article>
        <article className="panel tool-card"><Tile icon="plug" color="purple" /><div><h3>MCP Bridge</h3><p>Discover tools from connected HTTP and local stdio servers.</p></div></article>
        <article className="panel tool-card"><Tile icon="code" color="blue" /><div><h3>PTC / Code Mode</h3><p>Search, read and filter project files in one tool call.</p></div></article>
      </div>
    </section>
    <div className="section-title connector-title"><h2>Connectors</h2><span>{connectors.length} configured</span></div>
    {connectors.length === 0 ? <div className="panel connector-empty"><Tile icon="plug" color="purple" /><div><h3>No connectors yet</h3><p>Add an MCP server or a JSON webhook.</p></div><Button onClick={() => edit(null)}><Plus size={16} /> Add connector</Button></div> : <div className="collection-grid">
      {connectors.map(connector => <article key={connector.id} className="panel collection-card">
        <div className="split"><Tile icon={connector.type === "mcp" ? "plug" : "braces"} color={connector.type === "mcp" ? "purple" : "orange"} /><button role="switch" aria-label={"Enable " + connector.name} aria-checked={connector.enabled} className={"switch " + (connector.enabled ? "on" : "")} onClick={() => toggleConnector(connector.id)}><span /></button></div>
        <h2>{connector.name}</h2><p>{connector.type === "mcp" ? "MCP · " + (connector.tools?.length || 0) + " tools discovered" : "JSON webhook · POST"}</p>
        <div className="collection-actions"><button className="text-btn" onClick={() => edit(connector)}><ArrowLabel>Configure</ArrowLabel></button></div>
      </article>)}
    </div>}
  </div>;
}

export function ConnectorDialog({ connector, initialKey, close, save, remove, api }) {
  const [draft, setDraft] = useState(connector || { name: "", type: "mcp", url: "", protocol: "2025-11-25", enabled: true, tools: [] });
  const [key, setKey] = useState(initialKey || "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const patch = updates => setDraft(current => ({ ...current, ...updates }));

  async function discover() {
    setBusy(true);
    setStatus(null);
    try {
      const result = await api({ action: "discover", connector: { ...draft, key } });
      patch({ tools: result.tools });
      setStatus({ text: result.tools.length + " tools discovered." });
    } catch (error) { setStatus({ text: error.message, error: true }); }
    finally { setBusy(false); }
  }

  return <Dialog title={connector ? "Configure connector" : "Add connector"} close={close} wide>
    <form className="dialog-form" onSubmit={event => { event.preventDefault(); save(draft, key); }}>
      <label>Name<input required maxLength={48} value={draft.name} onChange={event => patch({ name: event.target.value })} placeholder="e.g. My workspace tools" /></label>
      <div className="form-columns">
        <label>Connector type<select value={draft.type} onChange={event => patch({ type: event.target.value, transport: "http", tools: [] })}><option value="mcp">MCP server</option><option value="webhook">JSON webhook</option></select></label>
        {draft.type === "mcp" && draft.transport !== "stdio" && <label>Protocol version<select value={draft.protocol || "2025-11-25"} onChange={event => patch({ protocol: event.target.value, tools: [] })}><option value="2025-11-25">2025-11-25</option><option value="2026-07-28">2026-07-28</option></select></label>}
      </div>
      {draft.type === "mcp" && <label>Transport<select value={draft.transport || "http"} onChange={event => patch({ transport:event.target.value, tools:[] })}><option value="http">Streamable HTTP</option><option value="stdio">Local process (stdio)</option></select></label>}
      {draft.type === "mcp" && draft.transport === "stdio" ? <label>Local server name<input required value={draft.serverId || ""} onChange={event => patch({serverId:event.target.value, tools:[]})} /><span className="field-note">Use a server name from %APPDATA%/GemBot Desktop/mcp-servers.json.</span></label> : <><label>Endpoint URL<input required type="url" value={draft.url} onChange={event => patch({ url: event.target.value, tools: [] })} placeholder={draft.type === "mcp" ? "https://your-server.example/mcp" : "https://your-service.example/webhook"} /></label>
      <label>Bearer token <span className="optional">Optional</span><input type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)} placeholder="Enter a token for this session" /></label></>}
      {draft.type === "mcp" ? <><Button onClick={discover} disabled={busy || !(draft.transport === "stdio" ? draft.serverId : draft.url)}><RefreshCw size={16} className={busy ? "spin" : ""} />{busy ? "Discovering…" : "Discover tools"}</Button>
        {!!draft.tools?.length && <div className="tool-tags">{draft.tools.map(tool => <span className="tag" key={tool.name}>{tool.name}</span>)}</div>}</> : <p className="field-note">The agent proposes a JSON payload for your approval before it sends a POST.</p>}
      <Status message={status} />
      <div className="dialog-actions">{connector && <Button variant="danger" onClick={() => remove(connector.id)}>Remove</Button>}<div className="push" /><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Save connector</Button></div>
    </form>
  </Dialog>;
}

export function SettingsPanel({ embedded, approvalControl, profile, editProfile, theme, setTheme, memoryLearning, setMemoryLearning, token, setToken, exportData, importData }) {
  return <div className="management">
    <PageHeading eyebrow={embedded ? undefined : "Workspace"} title={embedded ? "General" : "Settings"} detail="Personalize GemBot and manage your workspace data." />
    <div className="panel settings-panel">
      <ProfileSettingsRow profile={profile} edit={editProfile} />
      <div className="setting-row global-approval-row"><Tile icon="check" color="mint"/><div><h2>Action approvals</h2><p>One setting for every Chat, Agent Chat and Room. Auto runs permitted tools without asking; Ask first pauses for approval. File tools use each chat’s folder; terminal access follows the agent profile.</p></div>{approvalControl}</div>
      <div className="setting-row appearance-row"><Tile icon="spark" color="purple" /><div><h2>Appearance</h2><p>Choose a theme for your workspace.</p></div>
        <div className="theme-options" role="group" aria-label="Appearance">
          {["light", "dark", "white", "black"].map(name => <button key={name} type="button" aria-pressed={theme === name} onClick={() => setTheme(name)}>
            <span className={"theme-swatch theme-" + name}><i /><b /><b /></span>{name === "light" ? "Pearl" : name}
          </button>)}
        </div>
      </div>
      <div className="setting-row"><Tile icon="spark" color="mint" /><div><h2>Memory learning</h2><p>Save useful notes from conversations and approval decisions. Chat models may make a separate request to summarize a note.</p></div>
        <div className="setting-switch"><span aria-hidden="true">{memoryLearning ? "On" : "Off"}</span>
          <button type="button" role="switch" aria-checked={memoryLearning} aria-label="Memory learning" className={"switch " + (memoryLearning ? "on" : "")} onClick={() => setMemoryLearning(!memoryLearning)}><span /></button>
        </div>
      </div>
      <div className="setting-row"><Tile icon="file" color="mint" /><div><h2>Workspace backup</h2><p>Move chats, agents, memories and settings. Saved accounts and model keys reconnect on this Windows account. Import replaces the current workspace.</p></div><div className="setting-buttons"><Button onClick={exportData}><ArrowDownToLine size={16} /> Export</Button><Button onClick={importData}><ArrowUpFromLine size={16} /> Import</Button></div></div>
      <div className="setting-row"><Tile icon="box" color="blue" /><div><h2>Remote access token</h2><p>Enter the token only if your server requires one.</p></div><input className="token-input" aria-label="Remote access token" type="password" value={token} onChange={event => setToken(event.target.value)} placeholder="Session token" /></div>
    </div>
  </div>;
}
