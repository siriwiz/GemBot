import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {appCredentialStore} from '../lib/app-credential-store.mjs';
import {createAppConnections} from '../lib/app-connections.mjs';
import {appServices,appService,appConnector,appToolDefinitions,mergeAppConnectors} from '../lib/app-services.mjs';
import {validateToolArguments} from '../lib/tool-arguments.mjs';
const origin='http://127.0.0.1:3213';
function fixture(){const owners=new Map(),calls=[],owner=randomUUID();let now=Date.now(),slackError=null,linearError=null;const store={async read(id){return structuredClone(owners.get(id)||{clients:{},accounts:[]});},async update(id,fn){const data=await this.read(id);const result=await fn(data);owners.set(id,data);return result;}};
 const fetcher=async(url,options)=>{const u=new URL(url);calls.push({url,options});let value={},status=200;
  if(u.pathname==='/api/oauth.v2.access')value={ok:true,authed_user:{access_token:'xoxp-SLACK-OAUTH-TOKEN',scope:'channels:read,chat:write'}};
  else if(u.hostname==='oauth2.googleapis.com'||u.pathname.endsWith('/oauth/access_token')||u.pathname==='/v1/oauth/token'||u.pathname==='/oauth/token')value={access_token:'PRIVATE_ACCESS_TOKEN',refresh_token:'PRIVATE_REFRESH_TOKEN',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/drive.readonly'};
  else if(u.pathname.endsWith('userinfo'))value={email:'test@example.test'};
  else if(u.hostname==='api.github.com'&&u.pathname==='/user')value={login:'test-user'};
  else if(u.pathname==='/v1/users/me')value={bot:{workspace_name:'Test notes'}};
  else if(u.hostname==='api.linear.app'&&u.pathname==='/graphql'){
   const body=JSON.parse(options.body||'{}'),q=String(body.query||'');
   if(linearError)value={errors:[{message:linearError}]};
   else if(q.includes('GemBotViewer'))value={data:{viewer:{id:'u1',name:'Ada',email:'ada@example.test'},organization:{name:'Acme'}}};
   else if(q.includes('GemBotTeams'))value={data:{teams:{nodes:[{id:'team-1',key:'ENG',name:'Engineering',states:{nodes:[{id:'st-1',name:'In Progress',type:'started'}]}}]}}};
   else if(q.includes('GemBotIssues'))value={data:{issues:{nodes:[{id:'iss-1',identifier:'ENG-42',title:'Fix latency',priority:2,priorityLabel:'High',url:'https://linear.app/acme/issue/ENG-42',state:{id:'st-1',name:'In Progress',type:'started'},team:{id:'team-1',key:'ENG',name:'Engineering'}}]}}};
   else if(q.includes('GemBotIssue('))value={data:{issue:{id:'iss-1',identifier:'ENG-42',title:'Fix latency',description:'Details here',priority:2,url:'https://linear.app/acme/issue/ENG-42',comments:{nodes:[{id:'c1',body:'Looks good'}]}}}}
   else if(q.includes('GemBotCreateIssue'))value={data:{issueCreate:{success:true,issue:{id:'iss-2',identifier:'ENG-43',title:body.variables.input.title,url:'https://linear.app/acme/issue/ENG-43'}}}};
   else if(q.includes('GemBotUpdateIssue'))value={data:{issueUpdate:{success:true,issue:{id:body.variables.id,identifier:'ENG-42',title:body.variables.input.title||'Fix latency',priority:body.variables.input.priority??2}}}};
  }
  else if(u.hostname==='slack.com'&&u.pathname.startsWith('/api/')){
   if(slackError)value={ok:false,error:slackError};
   else if(u.pathname==='/api/auth.test')value={ok:true,user:'bot',team:'GemTeam'};
   else if(u.pathname==='/api/conversations.list')value={ok:true,channels:[{id:'C0123',name:'general',is_private:false,is_member:true,topic:{value:'Announcements'},num_members:12}],response_metadata:{next_cursor:''}};
   else if(u.pathname==='/api/conversations.history')value={ok:true,messages:[{ts:'1710000000.000100',user:'U1',text:'Ship v4',reply_count:2}],has_more:false};
   else if(u.pathname==='/api/conversations.replies')value={ok:true,messages:[{ts:'1710000000.000100',user:'U1',text:'Ship v4'},{ts:'1710000005.000200',user:'U2',text:'On it!'}],has_more:false};
   else if(u.pathname==='/api/chat.postMessage'){const body=JSON.parse(options.body||'{}');value={ok:true,channel:body.channel,ts:'1710000010.000300',message:{text:body.text}};}
  }
  else if(u.hostname==='api.todoist.com'&&u.pathname.startsWith('/api/v1/')){
   if(u.pathname==='/api/v1/user')value={id:'td-u1',full_name:'Niran',email:'niran@example.test'};
   else if(u.pathname==='/api/v1/projects')value={results:[{id:'proj-1',name:'Launch'}],next_cursor:''};
   else if(u.pathname==='/api/v1/tasks/filter')value={results:[{id:'task-f1',content:'Filtered task',query:u.searchParams.get('query')}],next_cursor:''};
   else if(u.pathname==='/api/v1/tasks'&&options.method==='GET')value={results:[{id:'task-1',content:'Write changelog'}],next_cursor:''};
   else if(u.pathname==='/api/v1/tasks'&&options.method==='POST'){const body=JSON.parse(options.body||'{}');value={id:'task-2',content:body.content,due_string:body.due_string||''};}
   else if(u.pathname.endsWith('/close')&&options.method==='POST'){status=204;value='';}
   else if(u.pathname.startsWith('/api/v1/tasks/')&&options.method==='POST'){const body=JSON.parse(options.body||'{}');value={id:u.pathname.split('/').pop(),...body};}
  }
  else if(u.pathname.endsWith('/messages')&&options.method==='GET')value={messages:[{id:'message1'}],nextPageToken:'next'};
  else if(u.pathname.endsWith('/messages/message1'))value={id:'message1',snippet:'Fallback',payload:{headers:[{name:'Subject',value:'Hello'}],parts:[{mimeType:'text/plain',body:{data:Buffer.from('ทดสอบอีเมล').toString('base64url')}}]}};
  else if(u.pathname.endsWith('/drafts'))value={id:'draft1'};
  else if(u.pathname==='/v1/search')value={results:[{id:'page1'}]};
  else if(u.pathname==='/v1/pages'&&options.method==='POST')value={id:'created-page-1',url:'https://www.notion.so/created-page-1'};
  else if(u.pathname.startsWith('/v1/blocks/')&&u.pathname.endsWith('/children')&&options.method==='PATCH')value={results:[{id:'blk-1'}]};
  else if(u.pathname.endsWith('/files/file1'))value=u.searchParams.get('alt')==='media'?'FILE_TEXT':{id:'file1',mimeType:'text/plain',name:'note.txt'};
  else if(u.pathname==='/user/repos')value=[{name:'example'}];
  else value={items:[],results:[]};
  if(status===204)return new Response(null,{status:204});
  return new Response(typeof value==='string'?value:JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
 };
 const api=createAppConnections({store,fetcher,clock:()=>now,flows:new Map()});
 return {api,store,calls,owner,advance:ms=>{now+=ms;},setSlackError:e=>{slackError=e;},setLinearError:e=>{linearError=e;}};
}
async function authorize(f,service,extra={}){const provider=appService(service).provider;await f.api.action({operation:'configure',owner:f.owner,provider,clientId:'test-client',clientSecret:'PRIVATE_CLIENT_SECRET'},origin);const start=await f.api.action({operation:'connect',owner:f.owner,service,...extra},origin);await f.api.callback(new URLSearchParams({state:start.flow,code:'test-code'}),origin);return {start,account:(await f.api.action({operation:'list',owner:f.owner},origin)).accounts.at(-1)};}
test('OAuth binds owner, origin, state, expiry and one-time code use; metadata contains no credentials',async()=>{const f=fixture();const {start,account}=await authorize(f,'gmail',{draftAccess:true});assert.equal(account.label,'test@example.test');assert.equal(account.draftAccess,true);const auth=new URL(start.url);assert.ok(auth.searchParams.get('code_challenge'));assert.equal(auth.searchParams.get('code_challenge_method'),'S256');assert.equal(auth.searchParams.get('redirect_uri'),origin+'/api/apps/callback');assert.equal(auth.searchParams.get('access_type'),'offline');assert.ok(f.calls.some(c=>String(c.options.body).includes('code_verifier=')));const metadata=JSON.stringify(await f.api.action({operation:'list',owner:f.owner},origin));for(const secret of ['PRIVATE_ACCESS_TOKEN','PRIVATE_REFRESH_TOKEN','PRIVATE_CLIENT_SECRET'])assert.ok(!metadata.includes(secret));await assert.rejects(f.api.callback(new URLSearchParams({state:start.flow,code:'repeat'}),origin),/expired/);await assert.rejects(f.api.action({operation:'status',owner:randomUUID(),flow:start.flow},origin),/expired/);const pending=await f.api.action({operation:'connect',owner:f.owner,service:'drive'},origin);await assert.rejects(f.api.callback(new URLSearchParams({state:pending.flow,code:'bad'}),'http://127.0.0.1:3210'),/different/);f.advance(600001);await assert.rejects(f.api.callback(new URLSearchParams({state:pending.flow,code:'late'}),origin),/expired/);await assert.rejects(f.api.action({operation:'connect',owner:f.owner,service:'drive'},'https://untrusted.example'),/this computer/);});
test('Notion and GitHub exchange their own codes; Notion uses Basic auth without unsupported PKCE',async()=>{for(const id of ['notion','github']){const f=fixture();const {start,account}=await authorize(f,id);assert.equal(account.service,id);const auth=new URL(start.url);if(id==='notion'){assert.equal(auth.searchParams.get('owner'),'user');assert.equal(auth.searchParams.has('code_challenge'),false);assert.ok(f.calls.find(c=>c.url.endsWith('/oauth/token')).options.headers.Authorization.startsWith('Basic '));}else assert.equal(auth.searchParams.get('code_challenge_method'),'S256');}});
test('tools use stored credentials and fixed service hosts, reject ungranted writes and stop working after disconnect',async()=>{const f=fixture();const {account}=await authorize(f,'gmail');const connector={...appConnector(account,f.owner),url:'https://attacker.invalid',key:'fake'};assert.equal((await f.api.invoke(connector,'search_messages',{query:'is:unread'})).messages[0].id,'message1');assert.equal((await f.api.invoke(connector,'read_message',{messageId:'message1'})).text,'ทดสอบอีเมล');assert.ok(f.calls.every(c=>!c.url.includes('attacker')));assert.equal(f.calls.at(-1).options.headers.Authorization,'Bearer PRIVATE_ACCESS_TOKEN');await assert.rejects(f.api.invoke(connector,'send_message',{}),/not enabled/);await assert.rejects(f.api.invoke(connector,'create_draft',{to:'a@b.test',subject:'test',body:'draft'}),/not enabled/);await assert.rejects(f.api.invoke({...connector,service:'github'},'list_repositories',{}),/disconnected/);await f.api.action({operation:'disconnect',owner:f.owner,id:account.id},origin);await assert.rejects(f.api.invoke(connector,'search_messages',{query:'test'}),/disconnected/);});
test('draft access is separately granted, encodes Thai MIME and rejects header injection',async()=>{const f=fixture(),{account}=await authorize(f,'gmail',{draftAccess:true}),connector=appConnector(account,f.owner);assert.equal((await f.api.invoke(connector,'create_draft',{to:'person@example.test',subject:'ทดสอบ',body:'สวัสดีครับ'})).id,'draft1');const body=JSON.parse(f.calls.at(-1).options.body),raw=Buffer.from(body.message.raw,'base64url').toString('utf8');assert.match(raw,/Content-Transfer-Encoding: base64/);assert.ok(raw.includes(Buffer.from('สวัสดีครับ').toString('base64')));await assert.rejects(f.api.invoke(connector,'create_draft',{to:'a@b.test\r\nBcc: other@example.test',subject:'test',body:'body'}),/single-line/);});
test('token connections validate identity and concurrent expired OAuth tools share one refresh',async()=>{const f=fixture();await f.api.action({operation:'token',owner:f.owner,service:'notion',token:'TEST_NOTION_TOKEN'},origin);const notion=(await f.api.action({operation:'list',owner:f.owner},origin)).accounts[0];assert.equal((await f.api.invoke(appConnector(notion,f.owner),'search_pages',{query:'Roadmap'})).results[0].id,'page1');const {account}=await authorize(f,'drive');assert.equal((await f.api.invoke(appConnector(account,f.owner),'read_file',{fileId:'file1'})).text,'FILE_TEXT');f.advance(3600000);const before=f.calls.filter(c=>c.url.includes('oauth2.googleapis.com/token')).length;await Promise.all([f.api.invoke(appConnector(account,f.owner),'search_files',{query:'one'}),f.api.invoke(appConnector(account,f.owner),'search_files',{query:'two'})]);assert.equal(f.calls.filter(c=>c.url.includes('oauth2.googleapis.com/token')).length,before+1);});
test('sync keeps MCP connectors, disabled settings and only exposes granted capability schemas',()=>{const owner=randomUUID(),account={id:randomUUID(),service:'gmail',label:'test@example.test'},connector=appConnector(account,owner),mcp={id:'old',type:'mcp',enabled:true};const next=mergeAppConnectors([mcp,{...connector,enabled:false}],[account],owner);assert.equal(next[0],mcp);assert.equal(next[1].enabled,false);const tools=appToolDefinitions(connector,0);assert.equal(tools.length,2);assert.ok(tools.every(t=>t.connector.id===account.id));assert.ok(tools.every(t=>t.parameters.additionalProperties===false));assert.deepEqual(mergeAppConnectors(next,[],owner),[mcp]);});
test('Notion write tools require opt-in draftAccess, require approval and chunk long paragraphs safely',async()=>{
 const f=fixture();
 await f.api.action({operation:'token',owner:f.owner,service:'notion',token:'ntn_READONLY_TEST'},origin);
 const ro=(await f.api.action({operation:'list',owner:f.owner},origin)).accounts.at(-1);
 assert.equal(ro.draftAccess,false);
 await assert.rejects(f.api.invoke(appConnector(ro,f.owner),'create_page',{parentPageId:'parent-1',title:'Notes'}),/not enabled/);
 await f.api.action({operation:'token',owner:f.owner,service:'notion',token:'ntn_WRITE_TEST',draftAccess:true},origin);
 const rw=(await f.api.action({operation:'list',owner:f.owner},origin)).accounts.at(-1);
 assert.equal(rw.draftAccess,true);
 const connector=appConnector(rw,f.owner);
 const defs=appToolDefinitions(connector,0);
 assert.equal(defs.find(t=>t.externalName==='create_page')?.approval,true);
 const longPara='ก'.repeat(2100)+'\n\nย่อหน้าที่สอง';
 const created=await f.api.invoke(connector,'create_page',{parentPageId:'parent-1',title:'สรุปการประชุม',content:longPara});
 assert.equal(created.id,'created-page-1');
 const createPayload=JSON.parse(f.calls.at(-1).options.body);
 assert.equal(createPayload.children.length,3);
 assert.equal(createPayload.children[0].paragraph.rich_text[0].text.content.length,1800);
 assert.equal(createPayload.children[1].paragraph.rich_text[0].text.content.length,300);
 const appended=await f.api.invoke(connector,'append_blocks',{blockId:'created-page-1',content:'Action item 1'});
 assert.equal(appended.results[0].id,'blk-1');
 await assert.rejects(f.api.invoke(connector,'append_blocks',{blockId:'created-page-1',content:'   '}),/Provide content/);
});
test('Linear supports personal API keys without Bearer prefix, PKCE OAuth, issue CRUD and GraphQL error reporting',async()=>{
 const f=fixture();
 await f.api.action({operation:'token',owner:f.owner,service:'linear',token:'lin_api_TESTKEY123',draftAccess:true},origin);
 const apiKeyAccount=(await f.api.action({operation:'list',owner:f.owner},origin)).accounts.at(-1);
 assert.equal(apiKeyAccount.label,'Ada · Acme');
 assert.equal(f.calls.at(-1).options.headers.Authorization,'lin_api_TESTKEY123');
 const connector=appConnector(apiKeyAccount,f.owner);
 assert.equal((await f.api.invoke(connector,'list_teams',{})).teams[0].key,'ENG');
 assert.equal((await f.api.invoke(connector,'list_issues',{teamKey:'ENG',assignedToMe:true,stateType:'started',query:'latency'})).issues[0].identifier,'ENG-42');
 assert.equal((await f.api.invoke(connector,'read_issue',{issueId:'ENG-42'})).comments.nodes[0].body,'Looks good');
 assert.equal((await f.api.invoke(connector,'create_issue',{teamId:'team-1',title:'Ship Connected Apps',priority:1})).identifier,'ENG-43');
 assert.equal((await f.api.invoke(connector,'update_issue',{issueId:'ENG-42',priority:3})).priority,3);
 await assert.rejects(f.api.invoke(connector,'update_issue',{issueId:'ENG-42'}),/at least one/);
 f.setLinearError('Team not authorized');
 await assert.rejects(f.api.invoke(connector,'list_teams',{}),/Team not authorized/);
 f.setLinearError(null);
 const {start,account:oauthAccount}=await authorize(f,'linear',{draftAccess:false});
 const authUrl=new URL(start.url);
 assert.equal(authUrl.searchParams.get('code_challenge_method'),'S256');
 assert.equal(authUrl.searchParams.get('scope'),'read');
 assert.equal(f.calls.at(-1).options.headers.Authorization,'Bearer PRIVATE_ACCESS_TOKEN');
 await assert.rejects(f.api.invoke(appConnector(oauthAccount,f.owner),'create_issue',{teamId:'team-1',title:'Blocked'}),/not enabled/);
});
test('Slack supports Bot/OAuth v2 tokens, channel & thread reading, gated posting and HTTP-200 error envelopes',async()=>{
 const f=fixture();
 const {start,account}=await authorize(f,'slack',{draftAccess:true});
 const authUrl=new URL(start.url);
 assert.match(authUrl.searchParams.get('scope'),/chat:write/);
 assert.equal(authUrl.searchParams.has('code_challenge'),false);
 assert.equal(account.label,'bot · GemTeam');
 const connector=appConnector(account,f.owner);
 assert.equal((await f.api.invoke(connector,'list_channels',{})).channels[0].name,'general');
 assert.equal((await f.api.invoke(connector,'read_messages',{channelId:'C0123'})).messages[0].text,'Ship v4');
 assert.equal((await f.api.invoke(connector,'read_thread',{channelId:'C0123',threadTs:'1710000000.000100'})).messages.length,2);
 const posted=await f.api.invoke(connector,'post_message',{channelId:'C0123',text:'Deployed!',threadTs:'1710000000.000100'});
 assert.equal(posted.ok,true);
 assert.equal(JSON.parse(f.calls.at(-1).options.body).thread_ts,'1710000000.000100');
 f.setSlackError('channel_not_found');
 await assert.rejects(f.api.invoke(connector,'read_messages',{channelId:'C9999'}),/channel_not_found/);
});
test('Todoist supports API v1 projects, filtered tasks, task mutations, 204 completion and strict schemas across all apps',async()=>{
 const f=fixture();
 await f.api.action({operation:'token',owner:f.owner,service:'todoist',token:'TODOIST_DEV_TOKEN',draftAccess:true},origin);
 const account=(await f.api.action({operation:'list',owner:f.owner},origin)).accounts.at(-1);
 assert.equal(account.label,'Niran');
 const connector=appConnector(account,f.owner);
 assert.equal((await f.api.invoke(connector,'list_projects',{})).projects[0].name,'Launch');
 assert.equal((await f.api.invoke(connector,'list_tasks',{projectId:'proj-1'})).tasks[0].id,'task-1');
 assert.equal((await f.api.invoke(connector,'list_tasks',{filter:'today | overdue'})).tasks[0].id,'task-f1');
 assert.ok(f.calls.at(-1).url.includes('/api/v1/tasks/filter?'));
 assert.equal((await f.api.invoke(connector,'create_task',{content:'Review PR',dueString:'tomorrow 10am',priority:4})).id,'task-2');
 assert.equal((await f.api.invoke(connector,'update_task',{taskId:'task-1',priority:3})).priority,3);
 assert.deepEqual(await f.api.invoke(connector,'complete_task',{taskId:'task-1'}),{id:'task-1',completed:true});
 for(const service of appServices){
  const full=appConnector({id:randomUUID(),service:service.id,label:'test',draftAccess:true,scope:'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/documents.readonly https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events'},f.owner);
  const defs=appToolDefinitions(full,0);
  assert.equal(defs.length,service.tools.length,service.id);
  for(const def of defs){
   assert.equal(def.parameters.additionalProperties,false,def.label);
   assert.equal(validateToolArguments(def,{unexpectedField:1}).ok,false,def.label);
  }
 }
});
test('Windows credential persistence encrypts test tokens and restores them in a fresh process',{skip:process.platform!=='win32',timeout:20000},async()=>{
 const prior=process.env.PRISM_APP_CREDENTIALS,dir=await mkdtemp(path.join(tmpdir(),'gembot-app-store-')),owner=randomUUID();process.env.PRISM_APP_CREDENTIALS=dir;
 try{await appCredentialStore.update(owner,data=>{data.accounts.push({id:randomUUID(),service:'github',accessToken:'FAKE_TEST_SECRET_NEVER_LIVE'});});const bytes=await readFile(path.join(dir,owner+'.dpapi'));assert.ok(!bytes.includes(Buffer.from('FAKE_TEST_SECRET_NEVER_LIVE')));const source="import {appCredentialStore} from "+JSON.stringify(new URL('../lib/app-credential-store.mjs',import.meta.url).href)+"; const data=await appCredentialStore.read('"+owner+"');if(data.accounts[0]?.accessToken!=='FAKE_TEST_SECRET_NEVER_LIVE')process.exit(4);console.log('restored');";const result=spawnSync(process.execPath,['--input-type=module','-e',source],{env:process.env,encoding:'utf8',timeout:12000,windowsHide:true});assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/restored/);}finally{if(prior===undefined)delete process.env.PRISM_APP_CREDENTIALS;else process.env.PRISM_APP_CREDENTIALS=prior;}
});
