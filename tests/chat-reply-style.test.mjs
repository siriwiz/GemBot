import test from "node:test";
import assert from "node:assert/strict";
import {replyStyle,chatReplyPolicy,needsChatCompression,preservesChatOutline} from "../lib/chat-reply-style.mjs";
test("ordinary conversation defaults to chat, explicit detail and formats win",()=>{
 assert.equal(replyStyle("คิดว่าเป็นไง"),"chat");assert.equal(replyStyle("อธิบายละเอียดหน่อย"),"detailed");assert.equal(replyStyle("ทำรายงานฉบับเต็ม"),"detailed");assert.equal(replyStyle("ตอบ 3 ข้อ"),"structured");assert.equal(replyStyle("write complete HTML code"),"structured");
 assert.match(chatReplyPolicy("hi"),/never reduce task execution/u);assert.match(chatReplyPolicy("hi"),/never a token cutoff/u);
});
test("one optional compression applies only to excessive ordinary prose",()=>{
 const long="ข้อมูลที่เกี่ยวข้องกับเรื่องนี้ ".repeat(150);
 assert.equal(needsChatCompression("คิดว่าไง",long),true);assert.equal(needsChatCompression("คิดว่าไง","ตอบสั้นครับ"),false);
 for(const prompt of ["ขอแบบละเอียด","สร้าง html ทั้งไฟล์","ตอบเป็นตาราง","ตอบ 10 ข้อ","ทำรายงาน","write a report"])assert.equal(needsChatCompression(prompt,long),false);
 assert.equal(needsChatCompression("ดูโค้ดนี้", "```js\n"+long+"\n```"),false);
 assert.equal(needsChatCompression("อธิบายอันนี้",long+"\n$$x = 12$$"),false);
});


test("real short-turn regressions trigger repair without a hard output cap",async()=>{
 const {readFile}=await import("node:fs/promises");
 const fixtures=JSON.parse(await readFile(new URL("./fixtures/chat-style-real-replies.json",import.meta.url),"utf8"));
 for(const {prompt,reply} of fixtures)assert.equal(needsChatCompression(prompt,reply),true);
 assert.equal(needsChatCompression("คิดว่าไง","แนะนำให้เริ่มจากงานที่สำคัญก่อนครับ"),false);
 assert.equal(needsChatCompression("อธิบายทีละขั้น",fixtures[0].reply),false);
});

test("tool results keep their Markdown sections during final delivery",()=>{
 const structured="**ผลตรวจ**\n\n"+("- ตรวจไฟล์และสรุปผลที่ได้จากเครื่องมือ\n").repeat(22);
 assert.equal(needsChatCompression("ช่วยดูให้หน่อย",structured,{afterTools:true}),false);
 assert.equal(needsChatCompression("ช่วยดูให้หน่อย",structured),true);
 assert.equal(preservesChatOutline(structured, "ผลตรวจครบแล้ว"),false);
 assert.equal(preservesChatOutline(structured,structured.replaceAll("ตรวจไฟล์และสรุปผลที่ได้จากเครื่องมือ","ตรวจไฟล์แล้ว")),true);
 assert.equal(needsChatCompression("ช่วยดูให้หน่อย","ข้อความยาว ".repeat(75),{afterTools:true}),true);
});

test("Thai policy resolves generic persona defaults and preserves requested deliverables",()=>{
 const policy=chatReplyPolicy("ถ้าเหลือแค่ชั่วโมงเดียวล่ะ");
 assert.match(policy,/user's current explicit request comes first/u);
 assert.match(policy,/Previous verbose assistant messages are context/u);
 assert.match(policy,/ตอบภาษาไทยที่เป็นธรรมชาติ/u);
 assert.match(policy,/2–4 sentences/u);
 assert.match(chatReplyPolicy("ขออธิบายละเอียดพร้อมตาราง"),/short-chat sentence target does not apply/u);
});
