import assert from "node:assert/strict";import{test}from"node:test";import{agentProfilePresets,upgradeAgentProfiles}from"../lib/agent-profile-presets.mjs";
test("advanced profiles cover seven distinct roles and include concrete tool/evidence behavior",()=>{assert.equal(Object.keys(agentProfilePresets).length,7);for(const p of Object.values(agentProfilePresets)){assert.ok(p.detail.length<=100);assert.match(p.detail,/\p{Extended_Pictographic}/u);assert.ok(p.prompt.length>1500);assert.ok(p.personality.length>100);}assert.match(agentProfilePresets.qa.prompt,/exit code/);assert.match(agentProfilePresets.research.prompt,/primary sources/);});
test("profile upgrade preserves identity, models, avatars, access and custom instructions, archives originals, and runs once",()=>{const old={id:"builder",name:"My builder",handle:"dev",detail:"original",prompt:"Keep my custom coding constraint.",personality:"original voice",color:"cyan",avatar:"keep-avatar",modelConnectionId:"keep-model",localAccess:"read",toolAccess:"assigned",connectorIds:["keep-connector"]},before=structuredClone(old),workspace={version:2,agents:[old],approvalMode:"ask",memories:[{id:"keep-memory"}]};const upgraded=upgradeAgentProfiles(workspace,[{id:"builder",name:"Code Studio"}],{},123);assert.deepEqual(old,before);for(const key of ["id","name","handle","color","avatar","modelConnectionId","localAccess","toolAccess","connectorIds"])assert.deepEqual(upgraded.agents[0][key],old[key]);assert.match(upgraded.agents[0].prompt,/Keep my custom coding constraint/);assert.equal(upgraded.agentProfileArchive[0].prompt,old.prompt);assert.equal(upgraded.approvalMode,"ask");upgraded.agents[0].prompt="A later edit";assert.equal(upgradeAgentProfiles(upgraded,[]),upgraded);assert.equal(upgraded.agents[0].prompt,"A later edit");});

test("bundled profiles are English and keep the user's current response language", () => {
 for (const preset of Object.values(agentProfilePresets)) {
  assert.doesNotMatch(preset.detail + preset.prompt + preset.personality, /[\u0e00-\u0e7f]/u);
  assert.match(preset.prompt, /language of the user's latest request/);
  assert.match(preset.prompt, /originating user's requested reply language/);
 }
});

test("v1 updates shipped Thai profile fields and preserves user-edited fields", () => {
 const detail = "🎯 ผู้ช่วยหลัก วางแผน ประสานทีม และพางานไปถึงผลลัพธ์ที่ตรวจได้";
 const personality = "สุขุม คล่องตัว เป็นมิตรแบบมือขวาที่ไว้ใจได้ พูดไทยชัดและตรงประเด็น มีความเป็นเจ้าของงาน ไม่โอ้อวด ไม่รับปากเกินหลักฐาน ใช้ 🎯 สำหรับเป้าหมาย 🛠️ เมื่อลงมือ และ ✅ เฉพาะผลที่ยืนยันแล้ว";
 const gem = { id: "prism", detail, personality, prompt: "Keep this custom instruction.", modelConnectionId: "local", localAccess: "read" };
 const custom = { id: "custom", detail: "รายละเอียดที่เขียนเอง", prompt: "My personal instructions.", personality: "Personal voice" };
 const upgraded = upgradeAgentProfiles({ agentProfilePackVersion: 1, agents: [gem, custom] }, [], {}, 123);
 assert.equal(upgraded.agents[0].detail, agentProfilePresets.prism.detail);
 assert.equal(upgraded.agents[0].personality, agentProfilePresets.prism.personality);
 assert.equal(upgraded.agents[0].prompt, gem.prompt);
 assert.equal(upgraded.agents[0].modelConnectionId, gem.modelConnectionId);
 assert.deepEqual(upgraded.agents[1], custom);
 assert.equal(upgraded.agentProfileArchive.length, 1);
 assert.equal(upgraded.agentProfileArchive[0].detail, detail);
 assert.equal(upgradeAgentProfiles(upgraded, []), upgraded);
});
