import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { executeNodeCheck, executeProjectCommand } from "../lib/local-terminal.js";
import { readStream } from "../lib/pipeline.js";

async function fixture(t, content) {
  const root = await mkdtemp(path.join(tmpdir(), "gembot-terminal-"));
  const file = path.join(root, "check.cjs");
  await writeFile(file, content);
  t.after(async () => { await rm(file, { force: true }); await rmdir(root); });
  return { root, file };
}

const pythonAvailable = process.platform === "win32" && spawnSync("python", ["--version"], { windowsHide: true }).status === 0;
test("PowerShell exit finishes while a background Python child holds its output pipes", { skip: !pythonAvailable, timeout: 6000 }, async t => {
  const { root } = await fixture(t, "");
  const script = "import subprocess,sys,tempfile; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(5)'], cwd=tempfile.gettempdir(), stdin=subprocess.DEVNULL, stdout=sys.stdout, stderr=sys.stderr, creationflags=subprocess.CREATE_NO_WINDOW); print(p.pid, flush=True)";
  const command = "python -c '" + script.replaceAll("'", "''") + "'";
  let complete = 0, descendant;
  t.after(() => { if (descendant) { try { process.kill(descendant); } catch (error) { if (error.code !== "ESRCH") throw error; } } });
  const started = performance.now();
  const signal = AbortSignal.timeout(3500);
  const response = executeProjectCommand(root, command, signal, () => complete++);
  const exit = await readStream(response, packet => {
    const pid = Number(packet.text?.trim());
    if (Number.isInteger(pid) && pid > 0) descendant = pid;
  }, "exit");
  assert.ok(descendant);
  assert.equal(exit.code, 0);
  assert.equal(exit.truncated, true);
  assert.equal(exit.stopped, undefined);
  assert.equal(complete, 1);
  assert.ok(performance.now() - started < 3000, "The command waited on the descendant's output handles");
});

test("stopping an active terminal command closes its output and releases execution", { timeout: 5000 }, async t => {
  const { root, file } = await fixture(t, 'console.log("ready"); setInterval(() => {}, 30000);');
  let complete = 0;
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]);
  const response = executeNodeCheck(root, file, signal, () => complete++);
  const exit = await readStream(response, packet => {
    if (packet.text?.includes("ready")) controller.abort();
  }, "exit");
  assert.equal(controller.signal.aborted, true);
  assert.equal(exit.stopped, true);
  assert.equal(complete, 1);
});

test("a foreground command deadline releases execution and keeps its output", { skip: process.platform !== "win32", timeout: 6000 }, async t => {
  const { root } = await fixture(t, "");
  let completed = 0;
  let output = "";
  const response = executeProjectCommand(root, 'Write-Output "ready"; Start-Sleep -Seconds 30', AbortSignal.timeout(4500), () => completed++, 1000);
  const exit = await readStream(response, packet => { if (packet.type === "stdout") output += packet.text; }, "exit");
  assert.match(output, /ready/);
  assert.equal(exit.timedOut, true);
  assert.equal(exit.timeoutMs, 1000);
  assert.equal(exit.stopped, undefined);
  assert.equal(completed, 1);
});

test("foreground PowerShell preserves output and native exit codes", { skip: process.platform !== "win32", timeout: 5000 }, async t => {
  const { root } = await fixture(t, "");
  let output = "";
  const response = executeProjectCommand(root, 'Write-Output "check complete"; exit 7', AbortSignal.timeout(3500), () => {});
  const exit = await readStream(response, packet => { if (packet.type === "stdout") output += packet.text; }, "exit");
  assert.match(output, /check complete/);
  assert.equal(exit.code, 7);
  assert.equal(exit.truncated, false);
});
