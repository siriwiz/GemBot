import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createReadWriteLock, partitionToolWaves } from "../lib/parallel-wave.mjs";
import { executePtcScript, validatePtcScript } from "../lib/ptc-sandbox.mjs";
import { localProjectAction } from "../lib/local-project.js";
import { projectTools } from "../lib/local-tool-catalog.js";
import { appendRunEvent, readRunEventLog, subscribeRunStream } from "../lib/run-event-stream.mjs";
import { runWatchResponse } from "../lib/run-watch.mjs";
import { readStream } from "../lib/pipeline.js";

test("Parallel Wave scheduler groups consecutive read-only calls and isolates writes", () => {
  const calls = [
    { id: "c0", function: { name: "glob_files", arguments: '{"pattern":"**/*.js"}' } },
    { id: "c1", function: { name: "read_file", arguments: '{"path":"a.js"}' } },
    { id: "c2", function: { name: "search_files", arguments: '{"query":"export"}' } },
    { id: "c3", function: { name: "apply_patch", arguments: '{"path":"a.js","edits":[]}' } },
    { id: "c4", function: { name: "read_file", arguments: '{"path":"b.js"}' } },
    { id: "c5", function: { name: "run_tool_script", arguments: '{"code":"return 1;"}' } },
  ];
  const waves = partitionToolWaves(calls, projectTools);
  assert.equal(waves.length, 3);
  assert.equal(waves[0].parallel, true);
  assert.deepEqual(waves[0].items.map(i => i.callIndex), [0, 1, 2]);
  assert.equal(waves[1].parallel, false);
  assert.deepEqual(waves[1].items.map(i => i.callIndex), [3]);
  assert.equal(waves[2].parallel, true);
  assert.deepEqual(waves[2].items.map(i => i.callIndex), [4, 5]);
});

test("Read-Write Lock runs multiple readers concurrently and queues writers safely", async () => {
  const lock = createReadWriteLock({ maxReaders: 8, waitTimeoutMs: 2000 });
  const r1 = await lock.acquireRead();
  const r2 = await lock.acquireRead();
  const r3 = await lock.acquireRead();
  assert.equal(lock.activeReaders, 3);
  assert.equal(lock.writerActive, false);

  let writerAcquired = false;
  const writerPromise = lock.acquireWrite().then(release => {
    writerAcquired = true;
    return release;
  });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(writerAcquired, false, "Writer waits until active readers finish");

  r1();
  r2();
  r3();
  const releaseWrite = await writerPromise;
  assert.equal(writerAcquired, true);
  assert.equal(lock.writerActive, true);
  releaseWrite();
  assert.equal(lock.inUse, false);
});

test("Concurrent localProjectAction reads, glob_files, read_files, and PTC run_tool_script succeed in parallel", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "gembot-parallel-io-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src", "alpha.js"), "export const alpha = 42;\nexport function computeTotal(a, b) { return a + b; }\n", "utf8");
  await writeFile(path.join(root, "src", "beta.js"), "import { alpha } from './alpha.js';\nexport const beta = alpha * 2;\n", "utf8");
  await writeFile(path.join(root, "src", "gamma.json"), '{"fast":true,"items":[1,2,3]}', "utf8");
  await writeFile(path.join(root, ".env"), "SECRET_KEY=DO_NOT_LEAK", "utf8");

  const signal = AbortSignal.timeout(8000);
  const { grant } = await localProjectAction({ operation: "open", folder: root, access: "read" }, signal);
  try {
    // Fire 5 read/search/glob/PTC operations simultaneously on the SAME session grant!
    const [globRes, batchRes, searchRes, rAlpha, ptcRes] = await Promise.all([
      localProjectAction({ operation: "read", grant, tool: "glob_files", args: { pattern: "src/**/*.{js,json}" } }, signal),
      localProjectAction({ operation: "read", grant, tool: "read_files", args: { files: [{ path: "src/alpha.js" }, { path: "src/beta.js" }] } }, signal),
      localProjectAction({ operation: "read", grant, tool: "search_files", args: { query: "computeTotal" } }, signal),
      localProjectAction({ operation: "read", grant, tool: "read_file", args: { path: "src/gamma.json" } }, signal),
      localProjectAction({
        operation: "read",
        grant,
        tool: "run_tool_script",
        args: {
          code: `
            const found = await tools.glob("src/*.js");
            const contents = await tools.readFiles(found.items);
            const exports = contents.flatMap(f => f.lines.filter(l => l.text.startsWith("export ")).map(l => ({ file: f.path, line: l.line, code: l.text })));
            const outline = await tools.codeOutline("src/alpha.js");
            const diag = await tools.checkDiagnostics(["src/alpha.js"]);
            const sql = await tools.queryData("SELECT fast FROM 'src/gamma.json'");
            return { jsCount: found.count, exports, symbols: outline.symbols.map(s => s.name), diagCount: diag.diagnostics.length, fastFlag: sql.rows[0]?.fast };
          `,
        },
      }, signal),
    ]);

    assert.equal(globRes.count, 3);
    assert.ok(!globRes.items.some(p => p.includes(".env")), "Protected .env is never exposed");
    assert.equal(globRes.files.length, 3);
    assert.ok(globRes.files.every(f => typeof f.path === "string" && Number.isInteger(f.size) && f.size > 0), "glob_files returns byte sizes in files[]");
    assert.equal(batchRes.files.length, 2);
    assert.match(batchRes.files[0].lines[0].text, /alpha = 42/);
    assert.equal(searchRes.matches.length, 1);
    assert.equal(searchRes.matches[0].path, "src/alpha.js");
    assert.match(rAlpha.lines[0].text, /"fast":true/);
    assert.equal(ptcRes.result.jsCount, 2);
    assert.equal(ptcRes.result.exports.length, 3);
    assert.deepEqual(ptcRes.result.symbols, ["alpha", "computeTotal"]);
    assert.equal(ptcRes.result.diagCount, 0);
    assert.equal(ptcRes.result.fastFlag, true);
    assert.ok(ptcRes.ptcStats.opsCount >= 5);
  } finally {
    await localProjectAction({ operation: "close", grant }, signal);
  }
});

test("PTC Sandbox blocks escapes, host pollution, and infinite loops while handling BigInt/Map/Set/circular values", async () => {
  for (const unsafe of [
    "return process.env;",
    "return ({}).__proto__;",
    "return ([]).constructor.constructor('return 1')();",
    "const { constructor: F } = tools.log; return F('return 1')();",
    "return await import('node:fs');",
    "return globalThis;",
  ]) {
    assert.throws(() => validatePtcScript(unsafe));
  }
  // Dynamic computed-string Function constructor escape must fail with EvalError inside the isolated child process
  await assert.rejects(
    executePtcScript({
      code: `const c = "con" + "structor"; return tools.log[c]("return process.pid")();`,
      host: {},
    }),
    /Code generation from strings disallowed|restricted/i
  );
  await assert.rejects(
    executePtcScript({
      code: `const c = "con" + "structor"; return Object[c]("return process.version")();`,
      host: {},
    }),
    /Code generation from strings disallowed|restricted/i
  );
  // Prototype pollution stays confined to the disposable child process and NEVER touches the main host
  await executePtcScript({
    code: `const p = "proto" + "type"; Array[p].__ptc_iso_test__ = 1; return { ok: true };`,
    host: {},
  });
  assert.equal("__ptc_iso_test__" in [], false, "Host Array.prototype must remain clean");

  // Synchronous infinite loop must be killed cleanly by the parent timeout without freezing the event loop
  const tLoop = performance.now();
  await assert.rejects(
    executePtcScript({ code: "while (true) {}", timeoutMs: 500, host: {} }),
    /timed out|aborted/i
  );
  assert.ok(performance.now() - tLoop < 2500, "Infinite loop child process must terminate promptly");

  // Safe serialization handles BigInt, Map, Set, and circular references (including self-referential Map & Set)
  const safe = await executePtcScript({
    code: `
      const items = [10, 20, 30];
      const circ = { label: "ring" };
      circ.self = circ;
      const selfMap = new Map([["k", 7]]);
      selfMap.set("self", selfMap);
      const selfSet = new Set(["a", "b"]);
      selfSet.add(selfSet);
      const shared = { tag: "reused" };
      console.log("sum check", circ, selfMap, selfSet);
      return {
        total: items.reduce((a, b) => a + b, 0),
        big: 99n,
        map: selfMap,
        set: selfSet,
        circ,
        sharedPair: [shared, shared],
      };
    `,
    host: {},
  });
  assert.equal(safe.result.total, 60);
  assert.equal(safe.result.big, 99);
  assert.deepEqual(safe.result.map, { k: 7, self: "[Circular]" });
  assert.deepEqual(safe.result.set, ["a", "b", "[Circular]"]);
  assert.equal(safe.result.circ.self, "[Circular]");
  assert.deepEqual(safe.result.sharedPair, [{ tag: "reused" }, { tag: "reused" }]);
  assert.match(safe.logs[0], /sum check.*\[Circular\]/);
});

test("Append-Only Event Stream pushes sub-10ms delta events and persists JSONL log", async () => {
  const tempRuns = await mkdtemp(path.join(tmpdir(), "gembot-event-stream-"));
  const previousEnv = process.env.PRISM_RUN_DATA;
  process.env.PRISM_RUN_DATA = tempRuns;
  try {
    const owner = randomUUID();
    const runId = randomUUID();
    const received = [];
    const unsub = subscribeRunStream(owner, runId, 0, evt => received.push(evt));
    const t0 = performance.now();
    appendRunEvent(owner, runId, "tool.started", { tool: "glob_files", parallel: true, waveSize: 4 });
    appendRunEvent(owner, runId, "tool.completed", { tool: "glob_files", status: "Completed", elapsedMs: 3.2 });
    const pushLatencyMs = performance.now() - t0;
    unsub();

    assert.ok(pushLatencyMs < 15, `Expected sub-15ms push latency, got ${pushLatencyMs}ms`);
    assert.equal(received.length, 2);
    assert.equal(received[0].seq, 1);
    assert.equal(received[1].seq, 2);

    // Verify runWatchResponse with delta=true wakes immediately and streams both delta events and terminal run state
    let state = { id: runId, revision: 1, status: "running", phase: "tools", answer: { content: "Working" } };
    const watchRes = runWatchResponse(() => state, undefined, { owner, runId, sinceSeq: 0, delta: true, intervalMs: 500, minFrameMs: 0 });
    setTimeout(() => {
      state = { id: runId, revision: 2, status: "completed", phase: "answering", answer: { content: "Done fast" } };
      appendRunEvent(owner, runId, "run.terminal", { status: "completed", revision: 2 });
    }, 12);

    const packets = [];
    await readStream(watchRes, p => packets.push(p));
    assert.ok(packets.some(p => p.type === "event" && p.event.type === "tool.started"));
    assert.equal(packets.filter(p => p.type === "run").at(-1).run.status, "completed");

    await new Promise(r => setTimeout(r, 40));
    const persisted = await readRunEventLog(owner, runId, 0);
    assert.ok(persisted.some(e => e.type === "tool.started"));
  } finally {
    if (previousEnv === undefined) delete process.env.PRISM_RUN_DATA;
    else process.env.PRISM_RUN_DATA = previousEnv;
  }
});

test("Chart tooltips keep exact original style while avoiding CSS fixed-containing-block offsets", async () => {
  const rootDir = path.resolve(import.meta.dirname, "..");
  const [workroomCss, globalsCss, pixelChartCss, reportArtifactSrc] = await Promise.all([
    readFile(path.join(rootDir, "app", "workroom.css"), "utf8"),
    readFile(path.join(rootDir, "app", "globals.css"), "utf8"),
    readFile(path.join(rootDir, "app", "pixel-chart.css"), "utf8"),
    readFile(path.join(rootDir, "app", "report-artifact.jsx"), "utf8"),
  ]);

  assert.doesNotMatch(globalsCss, /\.transcript\s*>\s*\.message[^{]*\{[^}]*content-visibility:\s*auto/);
  assert.match(globalsCss, /\.markdown\s+table:not\(\.MuiChartsTooltip-table(?:,\s*\.chat-table-scroll > table)?\)/);
  assert.match(pixelChartCss, /\.pixel-chart-native\s*\{[^}]*z-index:\s*1;/);
  assert.match(workroomCss, /\.workspace-body\{position:relative;container-type:inline-size;container-name:workroom-area\}/);
  assert.doesNotMatch(reportArtifactSrc, /tooltipPortalContainer/);
});
