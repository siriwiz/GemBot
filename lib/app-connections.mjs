import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {appService,appServices,appToolEnabled,googleScope,hasGoogleScope} from './app-services.mjs';
import {appCredentialStore,appOwner} from './app-credential-store.mjs';
import {googleBrokerOrigin} from './google-broker-url.mjs';
import {googleConnectionHeaders,googleConnectionPage} from './google-connection-page.mjs';
const endpoints={
 google:{authorize:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token'},
 github:{authorize:'https://github.com/login/oauth/authorize',token:'https://github.com/login/oauth/access_token'},
 notion:{authorize:'https://api.notion.com/v1/oauth/authorize',token:'https://api.notion.com/v1/oauth/token'},
 linear:{authorize:'https://linear.app/oauth/authorize',token:'https://api.linear.app/oauth/token'},
 slack:{authorize:'https://slack.com/oauth/v2/authorize',token:'https://slack.com/api/oauth.v2.access'},
 todoist:{authorize:'https://todoist.com/oauth/authorize',token:'https://todoist.com/oauth/access_token'},
};
const pkceProviders=new Set(['google','github','linear']);
const tokenCapableIds=new Set(['notion','github','linear','slack','todoist']);
const bearerHeader=(service,token)=>service.provider==='linear'&&/^lin_api_/i.test(token)?token:'Bearer '+token;
const flowKey=Symbol.for('gembot.appOAuthFlows');globalThis[flowKey]||=new Map();
const googleServices=appServices.filter(service=>service.provider==='google');
const gmailCompose=googleScope('gmail.compose');
const brokerErrors={
 google_client_rejected:'Google rejected the Web OAuth client. Check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Cloudflare.',
 google_redirect_mismatch:'Google rejected the callback address. Check Authorized redirect URIs in Google Cloud.',
 google_grant_rejected:'Google declined the authorization grant. Start a fresh sign-in from Connected apps.',
 google_token_exchange_failed:'Google could not complete the token exchange. Try again.',
};

function desktopGoogleClient(file){
 const client=file?.installed;
 if(typeof client?.client_id!=='string'||client.client_id.length>500||
    !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(client.client_id)||
    typeof client.client_secret!=='string'||!/^[a-z0-9_-]{1,1000}$/i.test(client.client_secret)){
  throw new Error('Choose the Desktop app OAuth JSON downloaded from Google Cloud.');
 }
 return {clientId:client.client_id,clientSecret:client.client_secret,desktop:true};
}

async function packagedGoogleClient(){
 const brokerUrl=process.env.GEMBOT_GOOGLE_OAUTH_BROKER_URL;
 if(brokerUrl)return {brokerUrl:googleBrokerOrigin(brokerUrl),desktop:true};
 const file=process.env.GEMBOT_GOOGLE_DESKTOP_OAUTH_FILE;
 if(!file)return null;
 try{
  const value=JSON.parse(await readFile(file,'utf8'));
  return value.brokerUrl?{brokerUrl:googleBrokerOrigin(value.brokerUrl),desktop:true}:desktopGoogleClient(value);
 }
 catch(error){if(error.code==='ENOENT')return null;throw new Error('The Google sign-in configuration for this GemBot installation is invalid.');}
}

async function googleLoopback(state,receive){
 const server=createServer(async(request,response)=>{
  const host='127.0.0.1:'+server.address().port;
  const url=new URL('http://'+host+(request.url?.startsWith('/')?request.url:'/'));
  if(request.method!=='GET'||request.headers.host!==host||url.pathname!=='/'||
     url.searchParams.get('state')!==state){
   response.writeHead(404).end();
   return;
  }
  let ok=false,message='';
  try{await receive(url.searchParams,url.origin);ok=true;}
  catch(error){message=error?.message||'Return to GemBot and try again.';}
  const page=await googleConnectionPage(ok,message);
  response.writeHead(ok?200:400,googleConnectionHeaders).end(page);
  server.close();
 });
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(0,'127.0.0.1',resolve);
 });
 server.unref();
 const deadline=setTimeout(()=>server.close(),600000);
 deadline.unref();
 server.once('close',()=>clearTimeout(deadline));
 return {url:'http://127.0.0.1:'+server.address().port,close:()=>server.close()};
}

const clean=value=>String(value||'').slice(0,150);
const summary=a=>({id:a.id,service:a.service,label:a.label,status:a.status||'connected',connectedAt:a.connectedAt,draftAccess:!!a.draftAccess,...(a.scope?{scope:a.scope}:{})});
const keyId=value=>{if(typeof value!=='string'||!value||value.length>250||/[\s/\\]/u.test(value))throw new Error('A valid resource ID is required.');return encodeURIComponent(value);};
const short=(value,max=1000)=>String(value||'').slice(0,max);
const driveFields='id,name,mimeType,webViewLink,modifiedTime';
const driveFolderMime='application/vnd.google-apps.folder';
const driveDocumentMime='application/vnd.google-apps.document';
const driveSpreadsheetMime='application/vnd.google-apps.spreadsheet';
const driveRecordMime={
 create_folder:driveFolderMime,
 create_google_doc:driveDocumentMime,
 create_google_sheet:driveSpreadsheetMime,
 create_file:'text/plain',
};
const driveTextMime=/^(?:text\/|application\/(?:json|xml|javascript))/i;
function driveItemName(value){
 if(typeof value!=='string'||!value.trim()||value.trim().length>255||/[\u0000-\u001f]/.test(value)){
  throw new Error('Choose a valid Drive item name of at most 255 characters.');
 }
 return value.trim();
}
function sheetWriteValues(values){
 if(!Array.isArray(values)||!values.length||values.length>1000)throw new Error('Provide 1–1,000 rows of spreadsheet values.');
 let cells=0;
 for(const row of values){
  if(!Array.isArray(row)||!row.length||row.length>100||row.some(cell=>cell!==null&&
    typeof cell!=='string'&&typeof cell!=='boolean'&&!Number.isFinite(cell))){
   throw new Error('Each row needs 1–100 text, number, boolean or null values.');
  }
  cells+=row.length;
 }
 if(cells>10_000||Buffer.byteLength(JSON.stringify(values))>250_000)throw new Error('Write at most 10,000 cells and 250 KB per request.');
 return values;
}
function driveTextUpload(content){
 if(Buffer.byteLength(content)>65536)throw new Error('The text file must be at most 64 KB.');
 return content;
}
function gmailMessageSummary(message){
 const plainText=part=>part.mimeType==='text/plain'&&part.body?.data
  ?Buffer.from(part.body.data,'base64url').toString('utf8')
  :(part.parts||[]).map(plainText).filter(Boolean).join('\n');
 return {id:message.id,threadId:message.threadId,
  headers:message.payload?.headers?.filter(h=>['from','to','cc','bcc','subject','date'].includes(h.name.toLowerCase())),
  text:short(plainText(message.payload||{})||message.snippet,16000),labels:message.labelIds};
}
function gmailDraftBody({to,subject,body}){
 if(/[\r\n]/.test(to+subject)||!/^\S+@\S+\.\S+$/.test(to))throw new Error('Use one valid recipient and a single-line subject.');
 const encoded=Buffer.from(short(body,24000)).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
 const raw=Buffer.from('To: '+to+'\r\nSubject: =?UTF-8?B?'+Buffer.from(short(subject,250)).toString('base64')+'?=\r\n'+
  'MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+encoded).toString('base64url');
 return {message:{raw}};
}
function googleDocText(document){
 const queue=[...(document.tabs||[]),...(document.body?.content||[])].reverse();
 let text='';
 while(queue.length&&text.length<16000){
  const value=queue.pop();
  if(!value||typeof value!=='object')continue;
  if(typeof value.textRun?.content==='string'){text+=value.textRun.content.slice(0,16000-text.length);continue;}
  const children=Object.values(value);
  for(let i=children.length-1;i>=0;i--)queue.push(children[i]);
 }
 return {id:document.documentId,title:document.title,text,truncated:queue.length>0||text.length===16000};
}
function sheetValues(data){
 const values=[];
 let budget=18000;
 for(const source of (data.values||[]).slice(0,100)){
  const row=source.slice(0,40).map(value=>typeof value==='string'?value.slice(0,256):value);
  budget-=JSON.stringify(row).length;
  if(budget<0)break;
  values.push(row);
 }
 return {range:data.range,values,truncated:JSON.stringify(values)!==JSON.stringify(data.values||[])};
}
function calendarEventTimes(start,end){
 const zoned=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
 if(!zoned.test(start)||!zoned.test(end)||!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||Date.parse(end)<=Date.parse(start)){
  throw new Error('Use RFC3339 start and end times with a timezone, and end after start.');
 }
 return {start:{dateTime:start},end:{dateTime:end}};
}
function notionParagraphBlocks(text){
 const source=short(text,24000).replace(/\r\n/g,'\n');
 const blocks=[];
 for(const paragraph of source.split(/\n{2,}/)){
  const trimmed=paragraph.trim();
  if(!trimmed)continue;
  for(let i=0;i<trimmed.length&&blocks.length<80;i+=1800){
   blocks.push({object:'block',type:'paragraph',paragraph:{rich_text:[{type:'text',text:{content:trimmed.slice(i,i+1800)}}]}});
  }
  if(blocks.length>=80)break;
 }
 return blocks;
}
function oauthScopeParam(service,services,draftAccess){
 if(service.provider==='google'){
  return [...new Set([...services.flatMap(item=>[...item.scopes,...item.tools.filter(tool=>tool.scope).map(tool=>googleScope(tool.scope))]),
   'openid','email',...(draftAccess?[gmailCompose]:[])])].join(' ');
 }
 if(service.provider==='linear')return draftAccess?'read,write':'read';
 if(service.provider==='slack')return [...service.scopes,...(draftAccess?['chat:write']:[])].join(',');
 if(service.provider==='todoist')return draftAccess?'data:read_write':'data:read';
 return service.scopes.join(' ');
}
export function createAppConnections({store=appCredentialStore,fetcher=globalThis.fetch,clock=Date.now,flows=globalThis[flowKey],loadGoogleClient=packagedGoogleClient}={}){
 const refreshes=new Map();
 let googleClient;
 const managedGoogle=()=>googleClient??=loadGoogleClient();
 const clientFor=async(data,provider)=>{
  const managed=provider==='google'?await managedGoogle():null;
  return managed?.brokerUrl?managed:data.clients[provider]||managed;
 };
 async function http(url,{headers={},body,method='GET',signal,broker=false}={}){
  const timeout=AbortSignal.timeout(20000);
  const res=await fetcher(url,{method,headers:{Accept:'application/json',...headers},...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  const failure=detail=>Object.assign(new Error(detail||'The connected service returned HTTP '+res.status+'. '+(res.status===401?'Reconnect this account.':res.status===403?'Check the account permissions and enabled APIs.':res.status===429?'Try again after the service rate limit resets.':'Try again later.')),{status:res.status});
  if(!res.ok&&!broker)throw failure();
  const reader=res.body?.getReader();let text='',bytes=0;if(reader){const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2_000_000)throw new Error('This resource is too large. Choose a smaller document.');text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}}else text=await res.text();
  let data;
  try{data=JSON.parse(text);}catch{data=text;}
  if(!res.ok)throw failure(Object.hasOwn(brokerErrors,data?.code)?brokerErrors[data.code]:undefined);
  return data;
 }
 function brokerRequest(client,route,body){
  return http(googleBrokerOrigin(client.brokerUrl)+'/oauth/google/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body,broker:true});
 }
 async function tokenRequest(provider,client,fields){
  if(client.brokerUrl){
   const data=fields.grant_type==='refresh_token'
    ? await brokerRequest(client,'refresh',{refreshToken:fields.refresh_token})
    : await brokerRequest(client,'redeem',{ticket:fields.ticket,verifier:fields.code_verifier});
   if(!data?.access_token)throw new Error('Google did not return an access token. Connect again.');
   return data;
  }
  const headers={'Content-Type':provider==='notion'?'application/json':'application/x-www-form-urlencoded'};
  if(provider==='notion')headers.Authorization='Basic '+Buffer.from(client.clientId+':'+client.clientSecret).toString('base64');
  const raw=await http(endpoints[provider].token,{method:'POST',headers,body:provider==='notion'?fields:new URLSearchParams({...fields,client_id:client.clientId,...(client.clientSecret?{client_secret:client.clientSecret}:{})}).toString()});
  let data=raw;
  if(provider==='slack'){
   if(raw?.ok===false)throw new Error('Slack sign-in failed: '+clean(raw.error||'unknown_error')+'.');
   const access_token=raw?.access_token||raw?.authed_user?.access_token;
   const scope=[raw?.scope,raw?.authed_user?.scope].filter(Boolean).join(',');
   data={...raw,access_token,scope};
  }
  if(!data?.access_token)throw new Error('The service did not return an access token. Check OAuth setup and reconnect.');
  return data;
 }
 async function identity(service,token){
  const headers={Authorization:bearerHeader(service,token)};
  if(service.provider==='google'){const user=await http('https://www.googleapis.com/oauth2/v2/userinfo',{headers});return clean(user.email||user.name||'Google account');}
  if(service.provider==='github'){const user=await http('https://api.github.com/user',{headers:{...headers,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'GemBot'}});return clean(user.login||user.name||'GitHub account');}
  if(service.provider==='linear'){
   const res=await http('https://api.linear.app/graphql',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:{query:'query GemBotViewer { viewer { id name email } organization { name } }'}});
   if(Array.isArray(res?.errors)&&res.errors.length)throw new Error(clean(res.errors[0]?.message)||'Linear rejected the token.');
   const viewer=res?.data?.viewer,org=res?.data?.organization;
   if(!viewer?.id)throw new Error('Linear did not return viewer details. Check your API key or OAuth token.');
   return clean([viewer.name||viewer.email,org?.name].filter(Boolean).join(' · ')||'Linear account');
  }
  if(service.provider==='slack'){
   const res=await http('https://slack.com/api/auth.test',{method:'POST',headers:{...headers,'Content-Type':'application/x-www-form-urlencoded'},body:''});
   if(!res||res.ok===false)throw new Error('Slack rejected the token: '+clean(res?.error||'invalid_auth')+'.');
   return clean([res.user,res.team].filter(Boolean).join(' · ')||'Slack workspace');
  }
  if(service.provider==='todoist'){
   const user=await http('https://api.todoist.com/api/v1/user',{headers});
   return clean(user?.full_name||user?.email||'Todoist account');
  }
  const user=await http('https://api.notion.com/v1/users/me',{headers:{...headers,'Notion-Version':'2025-09-03'}});
  return clean(user.bot?.workspace_name||user.name||'Notion workspace');
 }
 async function saveAccount(owner,service,data,options={}){
  const label=await identity(service,data.access_token);
  return (await saveAccounts(owner,[service],data,options,label))[0];
 }
 async function saveAccounts(owner,services,data,options,label){
  const accounts=services.map(service=>{
   const id=randomUUID();
   const draftAccess=service.id==='gmail'
    ?(!!options.draftAccess&&String(data.scope||'').split(/\s+/).includes(gmailCompose))
    :(!!options.draftAccess&&service.tools.some(t=>t.write));
   return {id,service:service.id,label,status:'connected',accessToken:data.access_token,refreshToken:data.refresh_token||'',expiresAt:data.expires_in?clock()+Number(data.expires_in)*1000:0,scope:data.scope||'',draftAccess,connectedAt:clock(),...(service.provider==='google'&&options.client?{oauthClient:options.client}:{})};
  });
  await store.update(owner,value=>{
   for(const account of accounts){
    const existing=appService(account.service).provider==='google'
     ?value.accounts.find(item=>item.service===account.service&&item.label===label):null;
    if(!existing){value.accounts.push(account);continue;}
    const sameClient=options.client?.brokerUrl
     ?existing.oauthClient?.brokerUrl===options.client.brokerUrl
     :!existing.oauthClient?.brokerUrl&&existing.oauthClient?.clientId===options.client?.clientId;
    if(!account.refreshToken&&sameClient&&account.scope===existing.scope)account.refreshToken=existing.refreshToken;
    account.id=existing.id;
    Object.assign(existing,account);
   }
  });
  return accounts.map(summary);
 }
 async function list(owner){
  const data=await store.read(appOwner(owner));
  const clients=Object.fromEntries(Object.entries(data.clients).map(([p,c])=>[p,{configured:!!c.clientId,clientId:c.clientId}]));
  const managed=await managedGoogle();
  if(managed&&(managed.brokerUrl||!clients.google))clients.google={configured:true,managed:true};
  return {accounts:data.accounts.map(summary),clients};
 }
 async function action(body,origin){const owner=appOwner(body.owner);if(body.operation==='list')return list(owner);
  if(body.operation==='import_google_client'){
   const client=desktopGoogleClient(body.credentials);
   await store.update(owner,data=>{
    const previous=data.clients.google;
    if(previous)for(const account of data.accounts){
     if(appService(account.service)?.provider==='google'&&!account.oauthClient)account.oauthClient=previous;
    }
    data.clients.google=client;
   });
   return list(owner);
  }
  if(body.operation==='configure'){
   if(!endpoints[body.provider])throw new Error('Choose Google, Notion, Linear, Slack, Todoist or GitHub.');
   const clientId=String(body.clientId||'').trim(),secret=String(body.clientSecret||'').trim();if(!clientId||clientId.length>500||secret.length>1000)throw new Error('Enter the OAuth client ID.');
   await store.update(owner,data=>{const prior=data.clients[body.provider];if(!secret&&!prior?.clientSecret&&body.provider!=='google')throw new Error('Enter the OAuth client secret.');data.clients[body.provider]={clientId,clientSecret:secret||(prior?.clientId===clientId?prior.clientSecret:''),...(prior?.desktop&&prior.clientId===clientId?{desktop:true}:{})};});return list(owner);
  }
  if(body.operation==='disconnect'){await store.update(owner,data=>{data.accounts=data.accounts.filter(a=>a.id!==body.id);});return list(owner);}
  if(body.operation==='test'){const data=await store.read(owner),a=data.accounts.find(a=>a.id===body.id);if(!a)throw new Error('Connect an account first.');const token=await accessToken(owner,a.id);await identity(appService(a.service),token);return {ok:true,label:a.label};}
  if(body.operation==='status'){const f=flows.get(body.flow);if(!f||f.owner!==owner)throw new Error('This sign-in expired. Connect again.');if(f.expiresAt<clock()){flows.delete(body.flow);throw new Error('This sign-in expired. Connect again.');}return {status:f.status,error:f.error};}
  const grouped=body.operation==='connect_google';
  const selected=new Set(Array.isArray(body.services)?body.services:[]);
  const services=grouped?googleServices.filter(service=>selected.has(service.id)):[appService(body.service)].filter(Boolean);
  const service=services[0];if(!service)throw new Error('Choose an app.');
  if(body.operation==='token'){if(!tokenCapableIds.has(service.id))throw new Error('Google apps connect using OAuth.');const token=String(body.token||'').trim();if(!token||token.length>2000||/[\s\r\n]/u.test(token))throw new Error('Enter a valid access token.');await saveAccount(owner,service,{access_token:token},{draftAccess:!!body.draftAccess});return list(owner);}
  if(!grouped&&body.operation!=='connect')throw new Error('Unknown app connection action.');
  const base=new URL(origin);if(!['http:','https:'].includes(base.protocol)||!['127.0.0.1','localhost','[::1]'].includes(base.hostname))throw new Error('Connect apps from GemBot on this computer.');
  const data=await store.read(owner),client=await clientFor(data,service.provider);if(!client?.clientId&&!client?.brokerUrl)throw new Error('Set up '+service.provider+' OAuth first.');
  for(const [key,flow]of flows)if(flow.expiresAt<clock())flows.delete(key);if(flows.size>=100)throw new Error('Too many pending sign-ins. Try again later.');
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url');
  const loopback=service.provider==='google'&&client.desktop?await googleLoopback(state,callback):null;
  const redirectUri=loopback?.url||base.origin+'/api/apps/callback';
  const draftAccess=services.some(item=>item.id==='gmail')
   ?(body.draftAccess??grouped)===true
   :(!!body.draftAccess&&service.tools.some(t=>t.write));
  const scopeParam=oauthScopeParam(service,services,draftAccess);
  if(client.brokerUrl){
   try{
    const result=await brokerRequest(client,'start',{state,challenge:createHash('sha256').update(verifier).digest('base64url'),redirectUri,services:services.map(item=>item.id),draftAccess});
    const url=new URL(result.url);
    if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth'||url.username||url.password)throw new Error('Unexpected Google authorization page.');
    flows.set(state,{owner,service:service.id,services:services.map(item=>item.id),grouped:true,verifier,redirectUri,client,draftAccess,expiresAt:clock()+600000,status:'pending'});
    return {url:url.href,flow:state,redirectUri};
   }catch(error){loopback?.close();throw error;}
  }
  const url=new URL(endpoints[service.provider].authorize);url.search=new URLSearchParams({client_id:client.clientId,redirect_uri:redirectUri,response_type:'code',state,...(scopeParam?{scope:scopeParam}:{})}).toString();
  if(service.provider==='notion')url.searchParams.set('owner','user');
  if(pkceProviders.has(service.provider)){url.searchParams.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'));url.searchParams.set('code_challenge_method','S256');}
  if(service.provider==='google'){url.searchParams.set('access_type','offline');url.searchParams.set('prompt','consent');}
  flows.set(state,{owner,service:service.id,services:services.map(item=>item.id),grouped,verifier,redirectUri,client,draftAccess,expiresAt:clock()+600000,status:'pending'});return {url:url.href,flow:state,redirectUri};
 }
 async function callback(params,origin){const state=params.get('state'),flow=flows.get(state);if(!flow||flow.expiresAt<clock()||flow.status!=='pending'||new URL(flow.redirectUri).origin!==origin)throw new Error('This sign-in expired or belongs to a different GemBot window.');flow.status='exchanging';
  try{
   const ticket=flow.client.brokerUrl?params.get('ticket'):null;
   const code=params.get('code');
   if(params.get('error')||!(flow.client.brokerUrl?ticket:code))throw new Error('Sign-in was cancelled. Return to GemBot to connect again.');
   const service=appService(flow.service);
   const data=await tokenRequest(service.provider,flow.client,{grant_type:'authorization_code',...(ticket?{ticket}:{code}),redirect_uri:flow.redirectUri,...(pkceProviders.has(service.provider)?{code_verifier:flow.verifier}:{})});
   if(service.provider==='google'){
     const granted=new Set(String(data.scope||'').split(/\s+/));
     const approved=flow.services.map(appService).filter(item=>item.scopes.every(scope=>granted.has(scope)));
     if(!approved.length)throw new Error('No selected Google services were authorized. Connect again and allow the services you want to use.');
     const label=await identity(service,data.access_token);
     await saveAccounts(flow.owner,approved,data,flow,label);
    }else await saveAccount(flow.owner,service,data,flow);
    flow.status='connected';return {service:flow.grouped?'Google':service.name,origin};}catch(e){flow.status='failed';flow.error=e.message;throw e;}finally{delete flow.client;delete flow.verifier;}}
 async function accessToken(owner,id){const key=owner+':'+id;if(refreshes.has(key))return refreshes.get(key);const account=(await store.read(owner)).accounts.find(a=>a.id===id);if(!account)throw new Error('This account is disconnected. Connect it again in Settings.');
  if(refreshes.has(key))return refreshes.get(key);
  if(!account.expiresAt||account.expiresAt>clock()+60000)return account.accessToken;
  const work=(async()=>{
   const data=await store.read(owner),service=appService(account.service);
   const client=account.oauthClient||await clientFor(data,service.provider);
   if(!account.refreshToken||!client)throw new Error('This account expired. Reconnect it in Apps.');
   const token=await tokenRequest(service.provider,client,{grant_type:'refresh_token',refresh_token:account.refreshToken});
   return store.update(owner,value=>{
    const saved=value.accounts.find(a=>a.id===id);
    if(!saved)throw new Error('This account was disconnected.');
    if(saved.accessToken!==account.accessToken||saved.refreshToken!==account.refreshToken)return saved.accessToken;
    Object.assign(saved,{
     accessToken:token.access_token,
     refreshToken:token.refresh_token||saved.refreshToken,
     expiresAt:token.expires_in?clock()+Number(token.expires_in)*1000:0,
     ...(token.scope?{scope:token.scope,...(saved.service==='gmail'?{draftAccess:saved.draftAccess&&hasGoogleScope(token,'gmail.compose')}:{})}:{})
    });
    return saved.accessToken;
   });
  })();
  refreshes.set(key,work);
  try{return await work;}finally{refreshes.delete(key);}
 }
 async function invoke(connector,name,args,signal){const owner=appOwner(connector.owner),account=(await store.read(owner)).accounts.find(a=>a.id===connector.id);if(!account||account.service!==connector.service)throw new Error('This app account is disconnected.');const service=appService(account.service),tool=service.tools.find(t=>t.name===name);if(!tool||!appToolEnabled(account,tool))throw new Error('This action is not enabled for the app connection.');for(const required of tool.inputSchema.required)if(tool.inputSchema.properties[required]?.type==='string'&&(typeof args[required]!=='string'||(required!=='content'&&!args[required].trim())))throw new Error('Provide '+required+'.');
  const token=await accessToken(owner,account.id);
  if((tool.scope||tool.write)&&token!==account.accessToken){
   const current=(await store.read(owner)).accounts.find(a=>a.id===account.id);
   if(!current||!appToolEnabled(current,tool))throw new Error('This action is not enabled for the app connection.');
  }
  const headers={Authorization:bearerHeader(service,token),...(service.provider==='notion'?{'Notion-Version':'2025-09-03'}:{}),...(service.provider==='github'?{'X-GitHub-Api-Version':'2022-11-28','User-Agent':'GemBot'}:{})};
  const get=(url,options={})=>http(url,{...options,signal,headers:{...headers,...options.headers}}),url=(base,query)=>{const qs=new URLSearchParams(Object.entries(query).filter(([,v])=>v!==undefined&&v!=='')).toString();return qs?base+'?'+qs:base;};
  const jsonAction=(method,body)=>({method,headers:{'Content-Type':'application/json'},body});
  if(service.id==='gmail'){
   const base='https://gmail.googleapis.com/gmail/v1/users/me';
   if(name==='search_messages')return get(url(base+'/messages',{q:short(args.query),maxResults:20,pageToken:args.pageToken}));
   if(name==='read_message')return gmailMessageSummary(await get(base+'/messages/'+keyId(args.messageId)+'?format=full'));
   const drafts=base+'/drafts';
   if(name==='list_drafts')return get(url(drafts,{maxResults:25,pageToken:args.pageToken}));
   if(name==='create_draft')return get(drafts,jsonAction('POST',gmailDraftBody(args)));
   const id=keyId(args.draftId);
   if(name==='update_draft')return get(drafts+'/'+id,jsonAction('PUT',gmailDraftBody(args)));
   if(name==='send_draft')return get(drafts+'/send',jsonAction('POST',{id}));
   if(name==='read_draft'){
    const draft=await get(drafts+'/'+id+'?format=full');
    return {id:draft.id,message:gmailMessageSummary(draft.message||{})};
   }
  }
  if(service.id==='drive'){
   const base='https://www.googleapis.com/drive/v3/files';if(name==='search_files')return get(url(base,{q:"trashed = false and name contains '"+short(args.query,200).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'",pageSize:25,fields:'files(id,name,mimeType,webViewLink,modifiedTime,isAppAuthorized),nextPageToken',pageToken:args.pageToken}));
   const upload='https://www.googleapis.com/upload/drive/v3/files';
   if(Object.hasOwn(driveRecordMime,name)){
    const isFolder=name==='create_folder';
    const isSpreadsheet=name==='create_google_sheet';
    const native=name!=='create_file';
    const filename=driveItemName(args.name);
    const mimeType=driveRecordMime[name];
    const metadata={name:filename,mimeType,...(args.folderId?{parents:[keyId(args.folderId)]}:{})};
    const query={fields:native?driveFields+',parents':driveFields,supportsAllDrives:true};
    let created;
    if(isFolder||isSpreadsheet||(native&&args.content==='')){
     created=await get(url(base,query),{method:'POST',headers:{'Content-Type':'application/json'},body:metadata});
    }else{
     const content=driveTextUpload(args.content);
     const boundary='gembot_'+randomBytes(24).toString('hex');
     const body=['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),'--'+boundary,
      'Content-Type: text/plain; charset=UTF-8','',content,'--'+boundary+'--',''].join('\r\n');
     created=await get(url(upload,{...query,uploadType:'multipart'}),{
      method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
    }
    if(!native)return created;
    if(typeof created?.id!=='string'||!created.id||created.mimeType!==mimeType){
     throw new Error('Google Drive did not confirm creation of the requested item.');
    }
    const id=keyId(created.id);
    const link=isFolder?'https://drive.google.com/drive/folders/'+id:
     'https://docs.google.com/'+(isSpreadsheet?'spreadsheets':'document')+'/d/'+id+'/edit';
    return {...created,webViewLink:created.webViewLink||link};
   }
   const id=keyId(args.fileId);
   if(name==='read_google_doc'){
    const doc=await get(url('https://docs.googleapis.com/v1/documents/'+id,{includeTabsContent:true,fields:'documentId,title,body,tabs'}));
    return googleDocText(doc);
   }
   const sheet='https://sheets.googleapis.com/v4/spreadsheets/'+id;
   if(name==='list_sheet_tabs')return get(url(sheet,{fields:'spreadsheetId,spreadsheetUrl,properties(title),sheets(properties(sheetId,title,gridProperties))'}));
   if(name==='add_sheet_tab'){
    if(typeof args.name!=='string'||args.name.trim().length>100)throw new Error('Provide a sheet tab name of at most 100 characters.');
    return get(sheet+':batchUpdate',jsonAction('POST',{requests:[{addSheet:{properties:{title:driveItemName(args.name)}}}]}));
   }
   if(['read_sheet_range','write_sheet_range','append_sheet_rows'].includes(name)){
    if(args.range.length>250||/[\u0000-\u001f]/.test(args.range))throw new Error('Provide a valid A1 range of at most 250 characters.');
    const endpoint=sheet+'/values/'+encodeURIComponent(args.range.trim());
    if(name==='read_sheet_range')return sheetValues(await get(endpoint));
    const append=name==='append_sheet_rows';
    const mode=args.inputMode??'RAW';
    if(mode!=='RAW'&&mode!=='USER_ENTERED')throw new Error('Use RAW or USER_ENTERED as the sheet input mode.');
    const query={valueInputOption:mode,...(append?{insertDataOption:'INSERT_ROWS'}:{})};
    return get(url(endpoint+(append?':append':''),query),jsonAction(append?'POST':'PUT',{majorDimension:'ROWS',values:sheetWriteValues(args.values)}));
   }
   if(name==='append_google_doc'||name==='replace_google_doc_text'){
    const tabId=args.tabId?keyId(args.tabId):undefined;
    let mutation;
    if(name==='append_google_doc'){
     if(!args.content)throw new Error('Provide text to append.');
     mutation={insertText:{text:driveTextUpload(args.content),endOfSegmentLocation:tabId?{tabId}:{}}};
    }else{
     if(typeof args.replacement!=='string')throw new Error('Provide replacement text, using an empty string to remove matches.');
     mutation={replaceAllText:{containsText:{text:driveTextUpload(args.find),matchCase:true},
      replaceText:driveTextUpload(args.replacement),...(tabId?{tabsCriteria:{tabIds:[tabId]}}:{})}};
    }
    return get('https://docs.googleapis.com/v1/documents/'+id+':batchUpdate',jsonAction('POST',{requests:[mutation]}));
   }
   if(name==='organize_drive_item'){
    if(args.name===undefined&&args.folderId===undefined)throw new Error('Provide a new name or destination folder ID.');
    const changes=args.name===undefined?{}:{name:driveItemName(args.name)};
    const query={fields:driveFields+',parents',supportsAllDrives:true};
    if(args.folderId!==undefined){
     let folderId=keyId(args.folderId);
     if(folderId==='root'){
      const root=await get(url(base+'/root',{fields:'id'}));
      folderId=keyId(root.id);
     }
     const current=await get(url(base+'/'+id,query));
     if(!current.parents?.includes(folderId)){
      query.addParents=folderId;
      query.removeParents=current.parents?.join(',');
     }else if(args.name===undefined)return current;
    }
    return get(url(base+'/'+id,query),jsonAction('PATCH',changes));
   }
   const file=await get(url(base+'/'+id,{fields:'id,name,mimeType,webViewLink,size,isAppAuthorized',supportsAllDrives:true}));
   if(name==='update_file'){
    if(!driveTextMime.test(file.mimeType||''))throw new Error('Choose a text file. Google Docs and Sheets can be read with their dedicated tools.');
    if(file.isAppAuthorized===false)throw new Error('GemBot can only update Drive files created or authorized for this app.');
    return get(url(upload+'/'+id,{uploadType:'media',fields:driveFields,supportsAllDrives:true}),{
     method:'PATCH',headers:{'Content-Type':file.mimeType},body:driveTextUpload(args.content)});
   }
   const mime={[driveDocumentMime]:'text/plain','application/vnd.google-apps.spreadsheet':'text/csv','application/vnd.google-apps.presentation':'text/plain'}[file.mimeType];if(!mime&&!driveTextMime.test(file.mimeType||''))return {...file,note:'Binary file. Open the Drive link to view it.'};const content=await get(mime?url(base+'/'+keyId(args.fileId)+'/export',{mimeType:mime}):base+'/'+keyId(args.fileId)+'?alt=media');return {...file,text:short(typeof content==='string'?content:JSON.stringify(content),16000)};
  }
  if(service.id==='calendar'){
   if(name==='list_calendars')return get('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=50');
   const events='https://www.googleapis.com/calendar/v3/calendars/'+keyId(args.calendarId||'primary')+'/events';
   if(name==='create_event'||name==='reschedule_event'||name==='update_event'){
    const creating=name==='create_event';
    const body=args.start!==undefined||args.end!==undefined?calendarEventTimes(args.start,args.end):{};
    for(const [field,wire,max] of [['title','summary',250],['description','description',8000],['location','location',1000]]){
     const value=args[field];
     if(value===undefined)continue;
     if(typeof value!=='string'||value.length>max||(field==='title'&&!value.trim())){
      throw new Error('Provide a valid event '+field+' of at most '+max+' characters.');
     }
     body[wire]=value;
    }
    if(!Object.keys(body).length)throw new Error('Provide at least one event field to change.');
    return get(creating?events:events+'/'+keyId(args.eventId),jsonAction(creating?'POST':'PATCH',body));
   }
   const from=Date.parse(args.timeMin),to=Date.parse(args.timeMax);if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>366*86400000)throw new Error('Choose a valid date range of at most one year.');return get(url(events,{timeMin:args.timeMin,timeMax:args.timeMax,q:short(args.query),singleEvents:true,orderBy:'startTime',maxResults:50}));
  }
  if(service.id==='notion'){
   const base='https://api.notion.com/v1';
   if(name==='search_pages')return get(base+'/search',jsonAction('POST',{query:short(args.query,200),page_size:25,...(args.cursor?{start_cursor:args.cursor}:{})}));
   if(name==='read_blocks')return get(url(base+'/blocks/'+keyId(args.blockId)+'/children',{page_size:50,start_cursor:args.cursor}));
   if(name==='create_page'){
    const children=args.content?.trim()?notionParagraphBlocks(args.content):[];
    return get(base+'/pages',jsonAction('POST',{
     parent:{page_id:keyId(args.parentPageId)},
     properties:{title:{title:[{type:'text',text:{content:short(args.title.trim(),250)}}]}},
     ...(children.length?{children}:{})
    }));
   }
   if(name==='append_blocks'){
    const children=notionParagraphBlocks(args.content);
    if(!children.length)throw new Error('Provide content to append.');
    return get(base+'/blocks/'+keyId(args.blockId)+'/children',jsonAction('PATCH',{children}));
   }
   return {page:await get(base+'/pages/'+keyId(args.pageId)),blocks:await get(base+'/blocks/'+keyId(args.pageId)+'/children?page_size=50')};
  }
  if(service.id==='linear'){
   const gql=async(query,variables={})=>{
    const res=await get('https://api.linear.app/graphql',jsonAction('POST',{query,variables}));
    if(Array.isArray(res?.errors)&&res.errors.length)throw new Error(clean(res.errors[0]?.message)||'Linear GraphQL request failed.');
    return res?.data||{};
   };
   if(name==='list_teams'){
    const data=await gql('query GemBotTeams { teams(first: 50) { nodes { id key name description states { nodes { id name type position } } } } }');
    return {teams:data.teams?.nodes||[]};
   }
   if(name==='list_issues'){
    const filter={};
    if(args.teamKey?.trim())filter.team={key:{eq:short(args.teamKey.trim(),32)}};
    if(args.assignedToMe===true)filter.assignee={isMe:{eq:true}};
    if(args.stateType)filter.state={type:{eq:args.stateType}};
    if(args.query?.trim()){const q=short(args.query.trim(),200);filter.or=[{title:{containsIgnoreCase:q}},{description:{containsIgnoreCase:q}}];}
    const first=Math.min(50,Math.max(1,Number(args.limit)||25));
    const data=await gql('query GemBotIssues($first: Int!, $filter: IssueFilter) { issues(first: $first, filter: $filter, orderBy: updatedAt) { nodes { id identifier title priority priorityLabel url updatedAt state { id name type } team { id key name } assignee { id name email } } } }',{first,...(Object.keys(filter).length?{filter}:{})});
    return {issues:data.issues?.nodes||[]};
   }
   if(name==='read_issue'){
    keyId(args.issueId);
    const data=await gql('query GemBotIssue($id: String!) { issue(id: $id) { id identifier title description priority priorityLabel url createdAt updatedAt state { id name type } team { id key name } assignee { id name email } comments(first: 20) { nodes { id body createdAt user { name email } } } } }',{id:args.issueId.trim()});
    if(!data.issue)throw new Error('Linear issue not found.');
    return {...data.issue,description:short(data.issue.description,16000)};
   }
   if(name==='create_issue'){
    keyId(args.teamId);
    const input={
     teamId:args.teamId.trim(),
     title:short(args.title.trim(),250),
     ...(args.description!==undefined?{description:short(args.description,16000)}:{}),
     ...(args.stateId?.trim()?{stateId:args.stateId.trim()}:{}),
     ...(Number.isInteger(args.priority)?{priority:args.priority}:{}),
    };
    const data=await gql('mutation GemBotCreateIssue($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier title url state { id name type } team { id key name } } } }',{input});
    if(!data.issueCreate?.issue)throw new Error('Linear did not create the issue.');
    return data.issueCreate.issue;
   }
   if(name==='update_issue'){
    keyId(args.issueId);
    const input={
     ...(args.title!==undefined?{title:short(args.title.trim(),250)}:{}),
     ...(args.description!==undefined?{description:short(args.description,16000)}:{}),
     ...(args.stateId?.trim()?{stateId:args.stateId.trim()}:{}),
     ...(Number.isInteger(args.priority)?{priority:args.priority}:{}),
    };
    if(args.title!==undefined&&!input.title)throw new Error('Provide a non-empty issue title.');
    if(!Object.keys(input).length)throw new Error('Provide at least one Linear issue field to update.');
    const data=await gql('mutation GemBotUpdateIssue($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { id identifier title priority url state { id name type } } } }',{id:args.issueId.trim(),input});
    if(!data.issueUpdate?.issue)throw new Error('Linear did not update the issue.');
    return data.issueUpdate.issue;
   }
  }
  if(service.id==='slack'){
   const slack=async(methodName,payload={},post=false)=>{
    const endpoint='https://slack.com/api/'+methodName;
    const res=post?await get(endpoint,jsonAction('POST',payload)):await get(url(endpoint,payload));
    if(!res||res.ok===false)throw new Error('Slack API error: '+clean(res?.error||'unknown_error')+'.');
    return res;
   };
   if(name==='list_channels'){
    const data=await slack('conversations.list',{types:'public_channel,private_channel',exclude_archived:'true',limit:Math.min(100,Math.max(1,Number(args.limit)||50)),cursor:args.cursor});
    return {channels:(data.channels||[]).map(c=>({id:c.id,name:c.name,isPrivate:!!c.is_private,isMember:!!c.is_member,topic:short(c.topic?.value,250),purpose:short(c.purpose?.value,250),numMembers:c.num_members})),nextCursor:data.response_metadata?.next_cursor||''};
   }
   if(name==='read_messages'){
    keyId(args.channelId);
    const data=await slack('conversations.history',{channel:args.channelId.trim(),limit:Math.min(50,Math.max(1,Number(args.limit)||20))});
    return {channelId:args.channelId.trim(),messages:(data.messages||[]).map(m=>({ts:m.ts,threadTs:m.thread_ts||'',user:m.user||m.bot_id||'',text:short(m.text,4000),replyCount:m.reply_count||0})),hasMore:!!data.has_more};
   }
   if(name==='read_thread'){
    keyId(args.channelId);keyId(args.threadTs);
    const data=await slack('conversations.replies',{channel:args.channelId.trim(),ts:args.threadTs.trim(),limit:Math.min(50,Math.max(1,Number(args.limit)||30))});
    return {channelId:args.channelId.trim(),threadTs:args.threadTs.trim(),messages:(data.messages||[]).map(m=>({ts:m.ts,user:m.user||m.bot_id||'',text:short(m.text,4000)})),hasMore:!!data.has_more};
   }
   if(name==='post_message'){
    keyId(args.channelId);
    const data=await slack('chat.postMessage',{channel:args.channelId.trim(),text:short(args.text,12000),...(args.threadTs?.trim()?{thread_ts:args.threadTs.trim()}:{})},true);
    return {ok:true,channel:data.channel,ts:data.ts,text:short(data.message?.text??args.text,4000)};
   }
  }
  if(service.id==='todoist'){
   const base='https://api.todoist.com/api/v1';
   if(name==='list_projects'){
    const data=await get(base+'/projects');
    return {projects:(Array.isArray(data)?data:data?.results||[]).slice(0,100)};
   }
   if(name==='list_tasks'){
    const data=args.filter?.trim()
     ?await get(url(base+'/tasks/filter',{query:short(args.filter.trim(),250),limit:50}))
     :await get(url(base+'/tasks',{...(args.projectId?.trim()?{project_id:args.projectId.trim()}:{}),limit:50}));
    return {tasks:(Array.isArray(data)?data:data?.results||[]).slice(0,50),nextCursor:data?.next_cursor||''};
   }
   if(name==='create_task'){
    const body={
     content:short(args.content.trim(),500),
     ...(args.description!==undefined?{description:short(args.description,8000)}:{}),
     ...(args.projectId?.trim()?{project_id:args.projectId.trim()}:{}),
     ...(args.dueString?.trim()?{due_string:short(args.dueString.trim(),150)}:{}),
     ...(Number.isInteger(args.priority)?{priority:args.priority}:{}),
    };
    return get(base+'/tasks',jsonAction('POST',body));
   }
   if(name==='update_task'){
    const id=keyId(args.taskId);
    const body={
     ...(args.content!==undefined?{content:short(args.content.trim(),500)}:{}),
     ...(args.description!==undefined?{description:short(args.description,8000)}:{}),
     ...(args.dueString?.trim()?{due_string:short(args.dueString.trim(),150)}:{}),
     ...(Number.isInteger(args.priority)?{priority:args.priority}:{}),
    };
    if(args.content!==undefined&&!body.content)throw new Error('Provide a non-empty task title.');
    if(!Object.keys(body).length)throw new Error('Provide at least one Todoist task field to update.');
    return get(base+'/tasks/'+id,jsonAction('POST',body));
   }
   if(name==='complete_task'){
    const id=keyId(args.taskId);
    await get(base+'/tasks/'+id+'/close',{method:'POST'});
    return {id:args.taskId.trim(),completed:true};
   }
  }
  if(service.id==='github'){
   const base='https://api.github.com';if(name==='list_repositories')return get(url(base+'/user/repos',{per_page:25,page:Math.min(100,Math.max(1,Number(args.page)||1)),sort:'updated'}));const repo=base+'/repos/'+keyId(args.owner)+'/'+keyId(args.repo);
   if(name==='list_issues')return get(url(repo+'/'+(args.kind==='pulls'?'pulls':'issues'),{per_page:25,page:Math.min(100,Math.max(1,Number(args.page)||1)),state:['open','closed','all'].includes(args.state)?args.state:'open'}));
   const file=await get(url(repo+'/contents/'+String(args.path).split('/').map(keyId).join('/'),{ref:args.ref}));if(Array.isArray(file))return file.map(({name,path,type,html_url})=>({name,path,type,url:html_url}));return {name:file.name,path:file.path,url:file.html_url,text:file.encoding==='base64'?short(Buffer.from(file.content||'','base64').toString('utf8'),16000):'',truncated:file.size>16000};
  }
  throw new Error('This app action is unavailable.');
 }
 return {action,callback,invoke};
}
export const appConnections=createAppConnections();
