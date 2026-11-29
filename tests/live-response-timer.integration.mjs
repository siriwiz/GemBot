import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const origin = process.env.PRISM_TEST_URL || "http://127.0.0.1:3213";

test("Mining ideas keeps the run and handoff start times across tab switches", { skip: process.platform !== "win32", timeout: 90000 }, async t => {
  const startedAt = Date.now() - 90000;
  const taskStartedAt = Date.now() - 8000;
  const room = { id: randomUUID(), title: "Mining timer fixture", kind: "room", agentId: "prism", mode: "chat" };
  const runId = randomUUID();
  const answer = { id: "live-answer", role: "assistant", agentId: "prism", content: "", events: [], at: startedAt };
  const task = {
    id: "live-handoff", role: "assistant", agentId: "builder", agentName: "Builder", content: "",
    at: taskStartedAt, taskLive: true, events: [],
    missionReply: { runId, taskId: "worker", result: "running", attempt: 1 }
  };
  const run = {
    id: runId, chatId: room.id, room, agentId: "prism", agent: "Gem", startedAt, status: "running",
    phase: "thinking", revision: 1, answer,
    teamPlan: { tasks: [{ id: "worker", parentTaskId: "main", agentId: "builder", status: "running", attempts: 1, startedAt: taskStartedAt }], replies: [task] }
  };
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.addInitScript(({ room, run }) => {
    localStorage.setItem("prism.workspace.v1", JSON.stringify({
      version: 2, config: { provider: "demo" }, chats: [{ ...room, messages: [] }], active: room.id, agents: [], connectors: []
    }));
    window.gembotBridge = {
      watchRun: ({ onPacket }) => {
        onPacket({ type: "run", run });
        return () => {};
      }
    };
  }, { room, run });
  await page.route("**/api/agent", route => {
    const req = route.request().postDataJSON();
    if (req.action === "run_center") {
      return route.fulfill({ json: req.operation === "list" ? { runs: [run], approval: { configured: true, mode: "auto" } } : { run } });
    }
    if (req.operation === "skills_scan") return route.fulfill({ json: { folder: { id: "fixture-skills", isDefault: true }, skills: [] } });
    return route.continue();
  });
  await page.goto(origin, { waitUntil: "domcontentloaded" });

  const timer = id => page.locator('[data-message-key="' + id + '"] [aria-label="Elapsed time"]');
  async function checkElapsed(id, start) {
    const { label, now } = await timer(id).evaluate(element => ({ label: element.textContent, now: Date.now() }));
    const match = /^(?:(\d+)m )?(\d+\.\d{2})s$/.exec(label);
    assert.ok(match, "Expected an elapsed label for " + id + ", got " + JSON.stringify(label));
    const elapsed = Number(match[1] || 0) * 60 + Number(match[2]);
    assert.ok(Math.abs(elapsed - (now - start) / 1000) < 0.5, id + " did not retain its original start time: " + label);
    return elapsed;
  }
  const parentBefore = await checkElapsed(answer.id, startedAt);
  const taskBefore = await checkElapsed(task.id, taskStartedAt);

  // Headless Chromium can keep background pages visible. Drive the same visibility event explicitly.
  async function setHidden(hidden) {
    await page.evaluate(value => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  }
  const otherTab = await context.newPage();
  await otherTab.bringToFront();
  await setHidden(true);
  const pausedLabel = await timer(task.id).textContent();
  await otherTab.waitForTimeout(750);
  assert.equal(await timer(task.id).textContent(), pausedLabel);
  await page.bringToFront();
  await setHidden(false);
  assert.ok(await checkElapsed(answer.id, startedAt) > parentBefore + 0.65);
  assert.ok(await checkElapsed(task.id, taskStartedAt) > taskBefore + 0.65);

  await page.getByRole("button", { name: "Memory", exact: true }).click();
  await timer(task.id).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Rooms", exact: true }).click();
  await checkElapsed(answer.id, startedAt);
  await checkElapsed(task.id, taskStartedAt);

  await page.reload({ waitUntil: "domcontentloaded" });
  await checkElapsed(answer.id, startedAt);
  await checkElapsed(task.id, taskStartedAt);
  assert.deepEqual(pageErrors, []);
});
