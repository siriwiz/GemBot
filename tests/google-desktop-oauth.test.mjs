import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createAppConnections} from '../lib/app-connections.mjs';

test('one Desktop OAuth consent links only the Google services actually granted', async()=>{
 const owner=randomUUID(),origin='http://127.0.0.1:3213';
 let data={clients:{},accounts:[]};
 const calls=[];
 const store={
  async read(){return structuredClone(data);},
  async update(_owner,change){const next=await this.read();await change(next);data=next;}
 };
 const service=createAppConnections({store,flows:new Map(),fetcher:async(url,options)=>{
  calls.push({url,options});
  return Response.json(url.includes('userinfo')?{email:'fixture@example.test'}:{
   access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,
   scope:'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly'
  });
 }});
 const action=(operation,fields={})=>service.action({owner,operation,...fields},origin);
 await assert.rejects(action('import_google_client',{credentials:{web:{client_id:'test.apps.googleusercontent.com'}}}),/Desktop app/);
 const settings=await action('import_google_client',{credentials:{installed:{client_id:'fixture.apps.googleusercontent.com',client_secret:'local-fixture-key'}}});
 assert.equal(settings.clients.google.configured,true);
 assert.ok(!JSON.stringify(settings).includes('local-fixture-key'));
 const start=await action('connect_google',{services:['gmail','drive','calendar','github'],draftAccess:true});
 const auth=new URL(start.url), loopback=new URL(start.redirectUri);
 assert.equal(auth.hostname,'accounts.google.com');
 assert.equal(loopback.hostname,'127.0.0.1');
 assert.equal(loopback.pathname,'/');
 assert.notEqual(loopback.port,'3213');
 assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
 assert.deepEqual(new Set(auth.searchParams.get('scope').split(' ')),new Set([
  'openid','email','https://www.googleapis.com/auth/gmail.readonly','https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/drive.readonly','https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.readonly','https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/spreadsheets.readonly','https://www.googleapis.com/auth/documents.readonly'
 ]));
 assert.equal((await fetch(new URL('?state=wrong&code=wrong',loopback))).status,404);
 const callback=new URL(loopback);
 callback.search=new URLSearchParams({state:start.flow,code:'mock-code'});
 assert.equal((await fetch(callback)).status,200);
 assert.equal((await action('status',{flow:start.flow})).status,'connected');
 const list=await action('list');
 assert.deepEqual(list.accounts.map(account=>account.service),['gmail','calendar']);
 assert.equal(list.accounts[0].draftAccess,false);
 const token=new URLSearchParams(calls[0].options.body);
 assert.equal(token.get('redirect_uri'),start.redirectUri);
 assert.equal(createHash('sha256').update(token.get('code_verifier')).digest('base64url'),auth.searchParams.get('code_challenge'));
 assert.equal(calls.length,2);
});

test('packaged Google OAuth is available to a fresh workspace without exposing client material',async()=>{
 const owner=randomUUID(),origin='http://127.0.0.1:3211';
 const stored={clients:{},accounts:[]};
 const api=createAppConnections({
  store:{async read(){return structuredClone(stored);}},
  flows:new Map(),
  loadGoogleClient:async()=>({clientId:'production-fixture.apps.googleusercontent.com',clientSecret:'test-client-secret',desktop:true})
 });
 const list=await api.action({operation:'list',owner},origin);
 assert.deepEqual(list,{accounts:[],clients:{google:{configured:true,managed:true}}});
 const start=await api.action({operation:'connect_google',owner,services:['gmail','drive','calendar']},origin);
 const outgoing=new URL(start.url);
 assert.equal(outgoing.searchParams.get('client_id'),'production-fixture.apps.googleusercontent.com');
 assert.equal(outgoing.searchParams.has('client_secret'),false);
 assert.match(start.redirectUri,/^http:\/\/127\.0\.0\.1:\d+$/);
 const callback=new URL(start.redirectUri);
 callback.search=new URLSearchParams({state:start.flow,error:'access_denied'});
 assert.equal((await fetch(callback)).status,400);
 assert.equal((await api.action({operation:'status',owner,flow:start.flow},origin)).status,'failed');
});

