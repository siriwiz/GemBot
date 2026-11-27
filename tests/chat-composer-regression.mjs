import test from 'node:test';
import assert from 'node:assert/strict';
import {mentionAt,completeMention,chatLinkParts} from '../lib/chat-composer.mjs';
test('mentions open at a word boundary and filter the text before the caret',()=>{
 assert.deepEqual(mentionAt('@',1),{start:0,end:1,query:''});
 assert.deepEqual(mentionAt('ช่วย @bui',9),{start:5,end:9,query:'bui'});
 assert.equal(mentionAt('me@builder.com',10),null);
 assert.equal(mentionAt('https://site.test/@builder',25),null);
 assert.equal(mentionAt('@builder',4,8),null);
});
test('choosing an agent replaces a partial mention in the middle without losing the suffix',()=>{
 const text='Ask @build now';
 const result=completeMention(text,mentionAt(text,8),'builder');
 assert.deepEqual(result,{value:'Ask @builder now',caret:13});
 assert.deepEqual(completeMention('@b',mentionAt('@b',2),'builder'),{value:'@builder ',caret:9});
 assert.throws(()=>completeMention('@b',mentionAt('@b',2),'Code Studio'));
});
test('URLs become safe links while punctuation, newlines and mention text remain intact',()=>{
 const text='ดู https://example.com/a_(b).\n@builder ใช้ www.example.com/docs!';
 const parts=chatLinkParts(text);
 assert.equal(parts.map(p=>p.text).join(''),text);
 assert.deepEqual(parts.filter(p=>p.type==='link').map(p=>p.href),['https://example.com/a_(b)','https://www.example.com/docs']);
});
test('unsafe protocols and inline email fragments do not become links',()=>{
 assert.equal(chatLinkParts('javascript:alert(1) data:text/html,x').some(p=>p.type==='link'),false);
 assert.equal(chatLinkParts('me@www.example.com').some(p=>p.type==='link'),false);
 assert.equal(chatLinkParts('https://').some(p=>p.type==='link'),false);
});