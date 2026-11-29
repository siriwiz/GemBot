import { copyText } from "../lib/copy-text";
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Check,Link2,Search,Settings2,Unplug,RefreshCw,KeyRound,ArrowLeft,ChevronRight,Plus,UserRound} from 'lucide-react';
import {appServices,appToolEnabled,mergeAppConnectors} from '../lib/app-services.mjs';
import {Button,Dialog,Status} from './visuals';
const googleApps=appServices.filter(service=>service.provider==='google');
const tokenApps=new Set(['notion','github','linear','slack','todoist']);
const tokenDefaultApps=new Set(['linear','slack','todoist']);
const catalogDescriptions={
 gmail:'Read mail and manage drafts.',
 github:'Browse repositories, issues and pull requests.',
 drive:'Manage Drive files, Docs and Sheets.',
 calendar:'View and manage calendar events.',
 notion:'Search, read, create and update shared pages.',
 linear:'Browse teams and manage sprint issues.',
 slack:'Read channels and threads; post updates.',
 todoist:'View projects and manage tasks.',
};
const guides={
 google:'https://console.cloud.google.com/apis/credentials',
 notion:'https://www.notion.so/profile/integrations',
 linear:'https://linear.app/settings/api',
 slack:'https://api.slack.com/apps',
 todoist:'https://app.todoist.com/app/settings/integrations/developer',
 github:'https://github.com/settings/developers',
};
const writeToggleLabels={
 gmail:'Allow creating, editing and sending Gmail drafts.',
 notion:'Allow creating pages and appending content blocks.',
 linear:'Allow creating and updating Linear issues.',
 slack:'Allow posting messages and thread replies.',
 todoist:'Allow creating, updating and completing tasks.',
};
const oauthNotes={
 notion:'Select the Notion pages this connection may access during sign-in.',
 linear:'Sign in to grant GemBot access to your Linear workspace.',
 slack:'Authorize GemBot in your Slack workspace with channel read (and optional post) scopes.',
 todoist:'Authorize GemBot to access your Todoist projects and tasks.',
 github:'OAuth reads public repositories. Use a fine-grained token with read access for selected private repositories.',
};
const tokenPlaceholders={
 notion:'Notion internal integration or personal token',
 linear:'Linear personal API key (lin_api_…)',
 slack:'Slack bot or user token (xoxb-… or xoxp-…)',
 todoist:'Todoist developer API token',
 github:'GitHub fine-grained personal access token',
};
const tokenNotes={
 notion:'Create an internal integration at notion.so/profile/integrations and share target pages with it.',
 linear:'Create a Personal API key in Linear Settings → Security & access → API.',
 slack:'Create a Slack app token with channels:read, channels:history, groups:read, groups:history, users:read (plus chat:write to post).',
 todoist:'Copy your API token from Todoist Settings → Integrations → Developer.',
 github:'Grant read access to the repositories, Contents, Issues and Pull requests you want this agent to use.',
};
export function appConnectionOwner(){const key='prism.run-center.owner';let owner=localStorage.getItem(key);if(!owner){owner=crypto.randomUUID();localStorage.setItem(key,owner);}return owner;}
export function useAppConnectionSync({api,loaded,setWorkspace}){
 return useCallback(accounts=>{const owner=appConnectionOwner();setWorkspace(previous=>{const connectors=mergeAppConnectors(previous.connectors,accounts,owner);return JSON.stringify(connectors)===JSON.stringify(previous.connectors)?previous:{...previous,connectors};});},[setWorkspace]);
}
export function AppConnections({api,sync,connectors,toggleConnector}){
 const [data,setData]=useState({accounts:[],clients:{}}),[query,setQuery]=useState(''),[tab,setTab]=useState('all'),[dialog,setDialog]=useState(null),[busy,setBusy]=useState(''),[status,setStatus]=useState(null),[flow,setFlow]=useState(null);
 const [clientId,setClientId]=useState(''),[secret,setSecret]=useState(''),[token,setToken]=useState(''),[drafts,setDrafts]=useState(false),[method,setMethod]=useState('oauth');
 const [googleOpen,setGoogleOpen]=useState(false),[googleSelected,setGoogleSelected]=useState(()=>googleApps.map(item=>item.id));
 const [selectedId,setSelectedId]=useState(null);
 const catalogRef=useRef(null),lastSelection=useRef(null);
 const syncRef=useRef(sync);syncRef.current=sync;
 useEffect(()=>{
  if(selectedId){
   catalogRef.current?.querySelector('.app-details-heading h3')?.focus();
  }else if(lastSelection.current){
   catalogRef.current?.querySelector('[data-app-details="'+lastSelection.current+'"]')?.focus();
   lastSelection.current=null;
  }
 },[selectedId]);
 const request=useCallback((operation,fields={})=>api({action:'app_connections',operation,owner:appConnectionOwner(),...fields}),[api]);
 const refresh=useCallback(async()=>{const value=await request('list');setData(value);syncRef.current(value.accounts);return value;},[request]);
 useEffect(()=>{void refresh().catch(error=>setStatus({error:true,text:error.message}));},[refresh]);
 useEffect(()=>{if(!flow)return;let stopped=false,timer;const poll=async()=>{try{const result=await request('status',{flow:flow.id});if(stopped)return;if(result.status==='connected'){setFlow(null);setBusy('');await refresh();setStatus({text:'Account connected. You can adjust agent access in Agent profile → Connectors.'});return;}if(result.status==='failed')throw new Error(result.error||'Sign-in failed.');timer=setTimeout(poll,1500);}catch(error){if(!stopped){setFlow(null);setBusy('');setStatus({error:true,text:error.message});}}};void poll();return()=>{stopped=true;clearTimeout(timer);};},[flow,request,refresh]);
 function open(service){setDialog(service);setMethod(tokenDefaultApps.has(service.id)?'token':'oauth');setClientId(data.clients[service.provider]?.clientId||'');setSecret('');setToken('');setDrafts(service.id!=='gmail'&&Boolean(writeToggleLabels[service.id]));setStatus(null);}
 async function work(key,fn){setBusy(key);setStatus(null);try{await fn();}catch(error){setStatus({error:true,text:error.message});}finally{setBusy(current=>current===key?'':current);}}
 function beginSignIn(result,name){
  window.open(result.url,'_blank','noopener,noreferrer');
  setFlow({id:result.flow,name,url:result.url});
  setStatus({text:'Finish signing in to '+name+' in your browser.'});
 }
 async function importGoogle(file){
  if(!file)return;
  await work('google-import',async()=>{
   if(file.size>16384)throw new Error('Choose the Desktop OAuth JSON downloaded from Google Cloud.');
   let data;
   try{data=JSON.parse(await file.text());}catch{throw new Error('This file is not a valid OAuth JSON.');}
   const {client_id,client_secret}=data?.installed||{};
   const result=await request('import_google_client',{credentials:{installed:{client_id,client_secret}}});
   setData(result);syncRef.current(result.accounts);
   setStatus({text:'Google login is ready. Choose Connect Google.'});
  });
 }
 async function connectGoogle(services,draftAccess=true){
  await work('google',async()=>{
   const result=await request('connect_google',{services,draftAccess});
   setGoogleOpen(false);
   beginSignIn(result,'Google');
  });
 }
 async function connect(event){event.preventDefault();const service=dialog;await work(service.id,async()=>{
  if(method==='token'){await request('token',{service:service.id,token,draftAccess:drafts});setToken('');setDialog(null);await refresh();setStatus({text:service.name+' connected.'});return;}
  if(!data.clients[service.provider]?.managed&&(!data.clients[service.provider]?.configured||clientId!==data.clients[service.provider]?.clientId||secret)){const value=await request('configure',{provider:service.provider,clientId,clientSecret:secret});setData(value);setSecret('');}
  const result=await request('connect',{service:service.id,draftAccess:drafts});
  beginSignIn(result,service.name);setDialog(null);
 });}
 const selected=appServices.find(service=>service.id===selectedId);
 const connectedIds=new Set(data.accounts.map(account=>account.service));
 const search=query.trim().toLowerCase();
 const filtered=appServices.filter(service=>(tab!=='connected'||connectedIds.has(service.id))&&
  [service.name,service.description].join(' ').toLowerCase().includes(search));
 function showDetails(service){
  lastSelection.current=service.id;
  setSelectedId(service.id);
  if(!flow)setStatus(null);
 }
 function connectAllGoogle(){
  if(data.clients.google?.managed){void connectGoogle(googleApps.map(service=>service.id));return;}
  setGoogleOpen(true);
  setDrafts(true);
  setStatus(null);
 }
 return <section className="connected-apps" aria-label="Connected apps" ref={catalogRef}>
  <div className="apps-section-heading">
   <h2>Connected apps</h2>
   {!selected&&<div className="apps-heading-actions">
    <Button disabled={!!busy||!!flow} onClick={connectAllGoogle}><Link2 size={15}/> Connect Google</Button>
    <button type="button" className="icon-btn" aria-label="Refresh app connections" title="Refresh" disabled={!!busy} onClick={()=>work('refresh',refresh)}><RefreshCw size={16}/></button>
   </div>}
  </div>
  {flow&&<div className="apps-signin-status" role="status"><span aria-hidden="true" className="apps-pixel-progress"/><span>Waiting for {flow.name} sign-in…</span><a href={flow.url} target="_blank" rel="noreferrer">Open sign-in</a><button type="button" className="text-btn" onClick={()=>setFlow(null)}>Dismiss</button></div>}
  <Status message={!dialog&&!googleOpen?status:null}/>
  {selected?<AppDetails
   service={selected} accounts={data.accounts.filter(account=>account.service===selected.id)}
   connectors={connectors} busy={busy} flow={flow} onBack={()=>setSelectedId(null)}
   onConnect={()=>open(selected)} onToggle={toggleConnector}
   onTest={account=>work(account.id,async()=>{
    await request('test',{id:account.id});
    setStatus({text:selected.name+' connection is working.'});
   })}
   onDisconnect={account=>work(account.id,async()=>{
    const value=await request('disconnect',{id:account.id});
    setData(value);syncRef.current(value.accounts);
    setStatus({text:selected.name+' account disconnected.'});
   })}
  />:<>
   <div className="apps-toolbar">
    <div className="apps-filters" role="group" aria-label="App filter">
     {[['all','All apps'],['connected','Connected']].map(([id,label])=>
      <button type="button" key={id} aria-pressed={tab===id} className={tab===id?'selected':''} onClick={()=>setTab(id)}>
       {label}{id==='connected'&&<span>{connectedIds.size}</span>}
      </button>)}
    </div>
    <label className="apps-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="Search apps" placeholder="Search apps" value={query} onChange={event=>setQuery(event.target.value)}/></label>
   </div>
   {filtered.length?<ul className="apps-grid" aria-label="Available apps">
    {filtered.map(service=>{
     const connected=connectedIds.has(service.id);
     return <li className="app-service-row" key={service.id}>
      <button type="button" className="app-service-summary" data-app-details={service.id} aria-label={service.name+' details'} onClick={()=>showDetails(service)}>
       <AppIcon service={service}/>
       <span className="app-service-copy">
        <span className="app-service-title"><strong>{service.name}</strong>{connected&&<AppConnectionState connected/>}</span>
        <span className="app-service-description" title={service.description}>{catalogDescriptions[service.id]||service.description}</span>
       </span>
      </button>
      <button type="button" className="app-row-action" aria-label={(connected?'Manage ':'Connect ')+service.name}
       disabled={!connected&&(!!busy||!!flow)} onClick={()=>connected?showDetails(service):open(service)}>
       {connected?'Manage':'Connect'}{connected?<ChevronRight size={14} aria-hidden="true"/>:<Plus size={14} aria-hidden="true"/>}
      </button>
     </li>;
    })}
   </ul>:<p className="apps-empty">{search?'No apps match your search.':'No apps connected yet.'}</p>}
  </>}
  <p className="apps-storage-note"><KeyRound size={13} aria-hidden="true"/> Credentials are encrypted on this Windows account.</p>
  {googleOpen&&<Dialog title="Connect Google" close={()=>{if(!busy){setGoogleOpen(false);setStatus(null);}}} className="app-connect-dialog">
   <form onSubmit={event=>{event.preventDefault();void connectGoogle(googleSelected,drafts);}}>
    <p className="field-note">Choose the Google services to connect to this account.</p>
    {googleApps.map(service=><label key={service.id} className="check-row">
     <input type="checkbox" checked={googleSelected.includes(service.id)} onChange={event=>setGoogleSelected(selected=>event.target.checked?[...selected,service.id]:selected.filter(id=>id!==service.id))}/>
     <span>{service.name}</span>
    </label>)}
    {googleSelected.includes('gmail')&&<label className="check-row"><input type="checkbox" checked={drafts} onChange={event=>setDrafts(event.target.checked)}/><span>Allow editing and sending Gmail drafts</span></label>}
    <details open={!data.clients.google?.configured}>
     <summary>OAuth setup</summary>
     <p className="field-note">Import the Desktop app OAuth JSON once. GemBot stores the client on this Windows account.</p>
     <label>Google OAuth JSON<input aria-label="Google OAuth JSON" type="file" accept=".json,application/json" disabled={!!busy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';void importGoogle(file);}}/></label>
    </details>
    <Status message={status}/>
    <div className="dialog-actions"><Button disabled={!!busy} onClick={()=>{setGoogleOpen(false);setStatus(null);}}>Cancel</Button><Button type="submit" variant="primary" disabled={!!busy||!data.clients.google?.configured||!googleSelected.length}>{busy==='google'?'Connecting…':'Continue with Google'}</Button></div>
   </form>
  </Dialog>}
  {dialog&&<Dialog title={'Connect '+dialog.name} close={()=>{if(!busy){setDialog(null);setSecret('');setToken('');}}} className="app-connect-dialog"><form onSubmit={connect}>
   <div className="app-connect-intro"><AppIcon service={dialog}/><div><strong>{dialog.name}</strong><p>{dialog.description}</p></div></div>
   {tokenApps.has(dialog.id)&&<div className="apps-filters" role="group" aria-label="Connection method"><button type="button" className={method==='token'?'selected':''} onClick={()=>setMethod('token')}><KeyRound size={14}/> Access token</button><button type="button" className={method==='oauth'?'selected':''} onClick={()=>setMethod('oauth')}><Link2 size={14}/> Sign in with OAuth</button></div>}
   {method==='oauth'?<>{!data.clients[dialog.provider]?.managed&&<><p className="field-note">{data.clients[dialog.provider]?.configured?'OAuth is configured. Continue to sign in, or update the app credentials below.':'One-time setup: create an OAuth app with this provider, then sign in. Google apps share the same OAuth configuration.'}</p><a className="apps-setup-link" href={guides[dialog.provider]} target="_blank" rel="noreferrer"><Settings2 size={14}/>Open {dialog.provider==='google'?'Google Cloud':dialog.name} developer settings<ArrowUpRight size={13}/></a>
    <label>Redirect URI<div className="apps-redirect"><code>{window.location.origin+'/api/apps/callback'}</code><button className="text-btn" type="button" onClick={()=>void copyText(window.location.origin+'/api/apps/callback').then(()=>setStatus({text:'Redirect URI copied.'})).catch(()=>setStatus({error:true,text:'Select and copy the redirect URI.'}))}>Copy</button></div></label>
    <label>Client ID<input autoComplete="off" required value={clientId} onChange={e=>setClientId(e.target.value)} placeholder="OAuth client ID"/></label><label>Client secret <span className="optional">{data.clients[dialog.provider]?.configured?'Saved · leave blank to keep':dialog.provider==='google'?'If required by your OAuth client':''}</span><input type="password" autoComplete="new-password" value={secret} onChange={e=>setSecret(e.target.value)} placeholder={data.clients[dialog.provider]?.configured?'••••••••':'OAuth client secret'}/></label></>}
    {writeToggleLabels[dialog.id]&&<label className="check-row"><input type="checkbox" checked={drafts} onChange={e=>setDrafts(e.target.checked)}/><span>{writeToggleLabels[dialog.id]}</span></label>}
    <p className="field-note">{dialog.provider==='google'?(data.clients.google?.managed?'Sign in with the Google account you want this workspace to use.':'Enable the matching Gmail, Drive or Calendar API in Google Cloud. Add your account as a test user when the consent screen is in testing.'):(oauthNotes[dialog.id]||oauthNotes.github)}</p>
   </>:<><a className="apps-setup-link" href={guides[dialog.provider]} target="_blank" rel="noreferrer"><Settings2 size={14}/>Open {dialog.name} token settings<ArrowUpRight size={13}/></a>
    <label>Access token<input required type="password" autoComplete="new-password" value={token} onChange={e=>setToken(e.target.value)} placeholder={tokenPlaceholders[dialog.id]||'Personal access token'}/></label>
    {writeToggleLabels[dialog.id]&&<label className="check-row"><input type="checkbox" checked={drafts} onChange={e=>setDrafts(e.target.checked)}/><span>{writeToggleLabels[dialog.id]}</span></label>}
    <p className="field-note">{tokenNotes[dialog.id]}</p></>}
   <Status message={status}/><div className="dialog-actions"><Button onClick={()=>setDialog(null)} disabled={!!busy}>Cancel</Button><Button type="submit" variant="primary" disabled={!!busy}>{busy?'Connecting…':method==='oauth'?'Continue to sign in':'Connect account'}</Button></div>
  </form></Dialog>}
 </section>;
}
function AppIcon({ service }) {
 return <span className="app-service-icon" aria-hidden="true"><img src={'/app-logos/'+service.id+'.png'} width="27" height="27" alt=""/></span>;
}

function AppConnectionState({ connected }) {
 return <span className={'app-service-state'+(connected?' is-connected':'')}>
  {connected?<Check size={12} aria-hidden="true"/>:<span aria-hidden="true" className="app-state-dot"/>}
  {connected?'Connected':'Not connected'}
 </span>;
}

function AppDetails({ service, accounts, connectors, busy, flow, onBack, onConnect, onTest, onToggle, onDisconnect }) {
 const groups=service.id==='drive'?[
  ['Drive',service.tools.filter(tool=>!tool.name.includes('google_doc')&&!tool.name.includes('sheet'))],
  ['Docs',service.tools.filter(tool=>tool.name.includes('google_doc'))],
  ['Sheets',service.tools.filter(tool=>tool.name.includes('sheet'))],
 ]:[[service.name,service.tools]];

 return <div className="app-details">
  <button type="button" className="app-details-back" onClick={onBack}><ArrowLeft size={15}/> Back to apps</button>
  <header className="app-details-header">
   <AppIcon service={service}/>
   <div className="app-details-heading">
    <h3 tabIndex={-1}>{service.name}</h3>
    <p>{service.description}</p>
   </div>
   <AppConnectionState connected={accounts.length>0}/>
   <Button variant="primary" disabled={!!busy||!!flow} onClick={onConnect}><Plus size={15}/>{accounts.length?'Add account':'Connect'}</Button>
  </header>
  {accounts.length>0&&<section className="app-detail-section" aria-label="Accounts">
   <h4>Accounts</h4>
   <div className="app-account-list">{accounts.map(account=>{
    const enabled=connectors.find(connector=>connector.id===account.id)?.enabled!==false;
    const tools=service.tools.filter(tool=>appToolEnabled(account,tool));
    const access=tools.some(tool=>tool.write)?(service.id==='gmail'?'Read, draft & send':'Read & write'):'Read access';
    return <div className="app-account" key={account.id}>
     <span className="app-account-icon" aria-hidden="true"><UserRound size={16}/></span>
     <div className="app-account-copy"><strong title={account.label}>{account.label}</strong><small>{tools.length} tools · {access}</small></div>
     <div className="app-account-actions">
      <button type="button" className="icon-btn" disabled={!!busy} aria-label={'Test '+account.label} title="Test connection" onClick={()=>onTest(account)}><RefreshCw size={15}/></button>
      <button type="button" className={'switch '+(enabled?'on':'')} role="switch" aria-checked={enabled} aria-label={'Agent access for '+account.label} title="Agent access" onClick={()=>onToggle(account.id)}><span/></button>
      <button type="button" className="icon-btn" disabled={!!busy} aria-label={'Disconnect '+account.label} title="Disconnect" onClick={()=>onDisconnect(account)}><Unplug size={15}/></button>
     </div>
    </div>;
   })}</div>
  </section>}
  <section className="app-detail-section" aria-label="Tools">
   <h4>Tools <span>{service.tools.length}</span></h4>
   <div className="app-tool-groups">
    {groups.map(([label,tools])=><section className="app-tool-group" aria-label={label+' tools'} key={label}>
     {groups.length>1&&<h5>{label} <span>{tools.length}</span></h5>}
     {tools.map(tool=>{
      const needsAccess=accounts.length>0&&!accounts.some(account=>appToolEnabled(account,tool));
      const title=tool.name.replaceAll('_',' ').replace(/\bgoogle doc\b/,'Google Doc').replace(/\bgoogle sheet\b/,'Google Sheet');
      return <details className="app-tool" key={tool.name}>
       <summary>
        <ChevronRight size={13} aria-hidden="true"/>
        <span>{title[0].toUpperCase()+title.slice(1)}</span>
        {needsAccess&&<small>Needs access</small>}
       </summary>
       <p>{tool.description}</p>
      </details>;
     })}
    </section>)}
   </div>
  </section>
 </div>;
}
