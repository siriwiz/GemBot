import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBackup, backupReferences, restoreWorkspaceReferences} from '../lib/workspace-transfer.mjs';
const owner='a5bcaf31-a361-4e42-a18b-1842134a3693';
function storage(initial={}) {const data=new Map(Object.entries(initial));return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
test('same-PC backup preserves vault identities and workspace without exporting unrelated local secrets',async()=>{
 const source=storage({'prism.openrouter.owner':owner,'prism.run-center.owner':owner,'gembot.drive.view':'list','secret.key':'do-not-export'});
 const workspace={version:2,chats:[{id:'room',title:'Original'}],memories:[{id:'memory',content:'Keep'}],agents:[]};
 const backup=workspaceBackup(workspace,source);
 assert.equal(JSON.stringify(backup).includes('do-not-export'),false);assert.equal(workspace.desktopTransfer,undefined);
 const dest=storage();let saved;
 await restoreWorkspaceReferences(backupReferences(backup),dest,async()=>{saved=backup.chats;});
 assert.equal(dest.getItem('prism.openrouter.owner'),owner);assert.equal(dest.getItem('prism.run-center.owner'),owner);assert.deepEqual(saved,workspace.chats);
});
test('old backups remain supported and unknown or malformed references are ignored',()=>{
 assert.deepEqual(backupReferences({version:2}),{});
 assert.deepEqual(backupReferences({desktopTransfer:{version:1,references:{'prism.openrouter.owner':'../../other','api.key':'secret','gembot.drive.view':'grid'}}}),{'gembot.drive.view':'grid'});
});
test('failed persistence restores previous identities and removes newly introduced ones',async()=>{
 const dest=storage({'prism.openrouter.owner':'old'});
 await assert.rejects(restoreWorkspaceReferences({'prism.openrouter.owner':owner,'prism.run-center.owner':owner},dest,async()=>{throw new Error('disk full');}),/disk full/);
 assert.equal(dest.getItem('prism.openrouter.owner'),'old');assert.equal(dest.getItem('prism.run-center.owner'),null);
});
