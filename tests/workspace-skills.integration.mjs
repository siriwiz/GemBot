import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { requestedSkill, skillMetadata, skillRequest } from "../lib/workspace-skills.mjs";
import { selectSkills } from "../lib/studio-data.js";

const marker = "Fixture instruction: verify the document number.";
const skill = {
  id: "quote-audit", title: "quote-audit", enabled: true, tags: "",
  content: "# Quote Audit\n\n**GemBot tags** `quotation, deposit, VAT`\n\n" + marker,
};

test("Markdown tags and old imports support automatic matching, and slash calls select only enabled skills", () => {
  assert.deepEqual(skillMetadata(skill.content), { name: "", tags: "quotation, deposit, VAT", description: "" });
  assert.deepEqual(skillMetadata("---\nname: named-audit\ndescription: Compare costs\ntags: [audit, 'cost']\n---\n# Audit"), { name: "named-audit", tags: "audit, cost", description: "Compare costs" });
  assert.deepEqual(selectSkills([skill], { skillIds: [skill.id] }, "Reconcile the VAT."), [skill]);
  assert.deepEqual(selectSkills([skill], { skillIds: [] }, "Reconcile the VAT."), []);
  assert.deepEqual(selectSkills([skill], { skillIds: [] }, "@gem /skill Quote-Audit Check the total"), [skill]);
  assert.deepEqual(requestedSkill([{ ...skill, enabled: false }], skillRequest("/skill quote-audit Check the total")), undefined);
});

test("models can choose skills by purpose and skip unrelated skills", { timeout: 60_000 }, async t => {
  const requests = new Map();
  const disabledSkill = { id: "hidden-check", title: "hidden check", enabled: false, content: "# Disabled skill" };
  const catalogSkill = { ...skill, content: skill.content + "\n\n## Use when\n\nCheck bills and reconcile money already paid." };
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    const seen = requests.get(body.model) || [];
    requests.set(body.model, [...seen, body]);
    const chooseSkill = ["room-preferred", "chat-semantic", "room-semantic"].includes(body.model) && !seen.length;
    const delta = chooseSkill ? { tool_calls: [{
      index: 0, id: randomUUID(), type: "function",
      function: { name: "load_skill", arguments: JSON.stringify({ id: skill.id }) },
    }] } : { content: "The supplied document number is Q-1." };
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.end("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = "http://127.0.0.1:" + server.address().port + "/v1";
  const endpoint = (process.env.PRISM_TEST_URL || "http://127.0.0.1:3213") + "/api/agent";
  const cases = [
    { model: "chat-explicit", section: "chats", prompt: "/skill quote-audit Verify quote Q-1.", assigned: false, load: true },
    { model: "room-review", section: "rooms", prompt: "@gem /skill quote-audit Review the quotation in this chat.", assigned: false, load: true },
    { model: "room-preferred", section: "rooms", prompt: "Check the VAT for Q-1.", assigned: true, load: true, choose: true },
    { model: "chat-semantic", section: "chats", prompt: "Can you figure out how much we still owe them on Q-1?", assigned: false, load: true, choose: true },
    { model: "room-semantic", section: "rooms", prompt: "@gem Figure out how much we still owe them on Q-1.", assigned: false, load: true, choose: true },
    { model: "room-skip", section: "rooms", prompt: "Say hello in one sentence.", assigned: true, load: false },
  ];
  for (const fixture of cases) {
    await t.test(fixture.model, async () => {
      const owner = randomUUID();
      const id = randomUUID();
      const agent = {
        id: "gem", handle: "gem", name: "Gem", prompt: "Answer the task briefly.",
        memory: "off", skillIds: fixture.assigned ? [skill.id] : [],
      };
      const call = async (operation, fields = {}) => {
        const response = await fetch(endpoint, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "run_center", operation, owner, id, ...fields }),
          signal: AbortSignal.timeout(20_000),
        });
        const data = await response.json();
        assert.ok(response.ok, data.error);
        return data.run;
      };
      let run = await call("start", {
        agent, config: { provider: "custom", url, model: fixture.model },
        room: { id: randomUUID(), title: "Skill fixture", mode: "chat", kind: fixture.section === "rooms" ? "room" : "chat" },
        roomSection: fixture.section, skills: [catalogSkill, disabledSkill],
        history: [
          { id: randomUUID(), role: "user", content: "Quotation Q-1 lists VAT and the total.", at: Date.now() - 1000 },
          { id: randomUUID(), role: "user", content: fixture.prompt, at: Date.now() },
        ],
        builtins: true, memoryLearning: false, thinking: "none",
      });
      try {
        for (let attempt = 0; ["queued", "running"].includes(run.status) && attempt < 100; attempt++) {
          await delay(70);
          run = await call("get");
        }
        assert.equal(run.status, "completed", run.error);
        const seen = requests.get(fixture.model);
        assert.ok(seen?.length);
        const first = seen[0];
        if (fixture.choose) {
          assert.ok(first.tools.some(tool => tool.function?.name === "load_skill"));
          assert.match(first.messages[0].content, /Check bills and reconcile money already paid/);
          assert.doesNotMatch(first.messages[0].content, /hidden-check/);
          assert.equal(first.messages[0].content.includes(marker), false);
          assert.ok(seen[1].messages.some(message => message.role === "tool" && message.content.includes(marker)));
          assert.equal(run.answer.events.filter(event => event.tool === "load_skill" && event.status === "Completed").length, 1);
        } else {
          assert.equal(first.messages[0].content.includes(marker), fixture.load);
        }
        assert.deepEqual(run.answer.skills || [], fixture.load ? [skill.title] : []);
      } finally {
        if (["queued", "running", "approval"].includes(run.status)) await call("stop").catch(() => {});
      }
    });
  }
});
