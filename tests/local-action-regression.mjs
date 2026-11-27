import assert from "node:assert/strict";
import { test } from "node:test";
import { localActionRequirement, actionAttempted } from "../lib/local-action-intent.mjs";
import { canonicalMentionText } from "../lib/agent-identity.mjs";
test("workspace action intent distinguishes actual work from chat, advice and inline HTML",()=>{
 for(const prompt of ["เปิด notepad ในคอมฉันให้หน่อย","@builder เปิด Notepad ให้ฉันหน่อย","สร้าง html ง่ายๆ ใน workspace หน่อย","สร้างไฟล์ demo.txt ใน workspace","run node check.cjs"]) assert.ok(localActionRequirement(prompt),prompt);
 for(const prompt of ["ใครสร้าง code ได้บ้าง","สร้าง html ง่ายๆ หน่อย","ขอแค่แผนสร้างไฟล์ demo.txt","ยังไม่ต้องสร้างไฟล์นะ","how to open notepad","ขอวิธีรันคำสั่ง"]) assert.equal(localActionRequirement(prompt),null,prompt);
 assert.equal(localActionRequirement("Proceed",[{role:"user",content:"สร้างไฟล์ demo.txt"},{role:"assistant",content:"ฉันไม่มี tools"},{role:"user",content:"Proceed"}]).kind,"write");
 const req=localActionRequirement("สร้างไฟล์ demo.txt");
 assert.equal(actionAttempted(req,[{tool:"list_files",status:"Completed"},{tool:"update_plan",status:"Completed"}]),false);
 assert.equal(actionAttempted(req,[{tool:"create_file",status:"Completed"}]),true);
 assert.equal(actionAttempted(req,[{tool:"create_file",status:"Declined"}]),true);
});
test("display-name mentions canonicalize only known whole names",()=>{
 const agents=new Map([["builder",{name:"Code Studio",handle:"builder"}],["reviewer",{name:"Reviewer",handle:"reviewer"}],["special",{name:"Build (QA)+",handle:"special"}]]);
 assert.equal(canonicalMentionText("@Code Studio และ @Reviewer",agents),"@builder และ @reviewer");
 assert.equal(canonicalMentionText("@Code StudioPlus foo@Code Studio @unknown @builder",agents),"@Code StudioPlus foo@Code Studio @unknown @builder");
 assert.equal(canonicalMentionText("@Build (QA)+",agents),"@special");
});
