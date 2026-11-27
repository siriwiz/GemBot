import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import path from 'node:path';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function appOwner(owner){if(typeof owner!=='string'||!uuid.test(owner))throw new Error('Open Apps from this GemBot workspace.');return owner;}
function dpapi(bytes,encrypt){
 if(process.platform!=='win32')throw new Error('Saved app connections currently require Windows.');
 const script="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());$r=[Security.Cryptography.ProtectedData]::"+(encrypt?'Protect':'Unprotect')+"($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Write([Convert]::ToBase64String($r))";
 return new Promise((resolve,reject)=>{let output='';const child=spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:['pipe','pipe','ignore'],signal:AbortSignal.timeout(12000)});
 child.on('error',()=>reject(new Error('Windows could not unlock the app connection.')));child.stdin.on('error',()=>{});child.stdout.on('data',data=>{output+=data;if(output.length>2_000_000)child.kill();});child.on('close',code=>code===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(output)?resolve(Buffer.from(output,'base64')):reject(new Error('Windows could not save or restore the app connection.')));child.stdin.end(bytes.toString('base64'));});
}
const shared=Symbol.for('gembot.appCredentialCache');
globalThis[shared]||={cache:new Map(),queues:new Map()};
const {cache,queues}=globalThis[shared];
export const appCredentialStore={
 async read(owner){appOwner(owner);if(cache.has(owner))return structuredClone(cache.get(owner));const file=path.join(process.env.PRISM_APP_CREDENTIALS||path.join(process.env.LOCALAPPDATA||homedir(),'Prism Agent Studio','app-connections'),owner+'.dpapi');let data;try{data=JSON.parse((await dpapi(await readFile(file),false)).toString('utf8'));}catch(e){if(e.code!=='ENOENT')throw e;data={clients:{},accounts:[]};}cache.set(owner,data);return structuredClone(data);},
 async update(owner,change){appOwner(owner);const previous=queues.get(owner)||Promise.resolve();const next=previous.catch(()=>{}).then(async()=>{const data=await this.read(owner);const result=await change(data);const dir=process.env.PRISM_APP_CREDENTIALS||path.join(process.env.LOCALAPPDATA||homedir(),'Prism Agent Studio','app-connections');await mkdir(dir,{recursive:true,mode:0o700});const target=path.join(dir,owner+'.dpapi'),temp=target+'.'+randomUUID()+'.tmp';try{await writeFile(temp,await dpapi(Buffer.from(JSON.stringify(data)),true),{flag:'wx',mode:0o600});await rename(temp,target);cache.set(owner,data);}finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}return result;});queues.set(owner,next);try{return await next;}finally{if(queues.get(owner)===next)queues.delete(owner);}}
};
