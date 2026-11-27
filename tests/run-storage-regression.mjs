import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { readRun, saveRun } from "../lib/run-storage.js";

const root = await mkdtemp(path.join(tmpdir(), "gembot-run-storage-"));
process.env.PRISM_RUN_DATA = root;
const owner = randomUUID();
const folder = path.join(root, owner);
await mkdir(folder);
const record = (id) => path.join(folder, id + ".json");

test("a queued streaming checkpoint cannot overwrite a synchronous completion", async () => {
  const running = { owner, id: randomUUID(), revision: 1, status: "running", content: "a".repeat(256_000) };
  saveRun(running);
  const completed = { ...running, revision: 2, status: "completed", content: "Final answer" };
  saveRun(completed, { sync: true });
  saveRun({ ...running, id: randomUUID() });
  await delay(250);
  assert.deepEqual(JSON.parse(await readFile(record(running.id), "utf8")), completed);
  assert.deepEqual(readRun(owner, running.id), completed);
});

test("cold reads recover only checkpoints with a newer, matching completion event", async () => {
  for (const scenario of ["completed", "incomplete", "unverified", "newer checkpoint", "wrong run", "uncertain step", "later activity", "corrupt log"]) {
    const id = randomUUID();
    const run = { owner, id, revision: 8, updatedAt: 1_000, status: "running", steps: {} };
    const terminal = { type: "run.terminal", runId: id, status: "completed", revision: 9, ts: 1_050 };
    if (scenario === "unverified") terminal.status = "unverified";
    if (scenario === "newer checkpoint") run.updatedAt = 1_100;
    if (scenario === "wrong run") terminal.runId = randomUUID();
    if (scenario === "uncertain step") run.steps.apply = { executing: true };
    await writeFile(record(id), JSON.stringify(run));
    if (scenario !== "incomplete") {
      const log = scenario === "corrupt log" ? "null" : JSON.stringify(terminal);
      const lastLine = scenario === "later activity" ? JSON.stringify({ type: "tool.start", runId: id, ts: 1_100 }) + "\n" : "";
      await writeFile(path.join(folder, id + ".events.jsonl"), log + "\n" + lastLine);
    }
    const result = readRun(owner, id);
    if (scenario === "completed") {
      assert.equal(result.status, "completed");
      assert.equal(result.revision, 9);
      assert.equal(result.finishedAt, 1_050);
    } else {
      assert.deepEqual(result, run, scenario);
    }
  }
});
