import { randomUUID } from "node:crypto";
import { lstat, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runCenterAction } from "./run-center";
import { strata } from "./catalog";

let suite;
const config = { provider: "strata", url: strata.url, model: strata.model };
const agent = { id: "prism", name: "Harness eval", prompt: "Follow the task precisely. Use only the named Prism tools and report their verified results.", localAccess: "terminal", memory: "off" };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const equal = (actual, expected) => { if (actual !== expected) throw new Error("Expected " + expected + ", got " + actual + "."); };
async function missing(file) {
  return lstat(file).then(() => false, error => { if (error.code === "ENOENT") return true; throw error; });
}

const tests = [
  {
    name: "Create directory after approval", prompt: "Use make_directory to create proof-folder. Do not use any other tool.",
    allowed: ["make_directory"],
    async verify(root) { equal((await lstat(path.join(root, "proof-folder"))).isDirectory(), true); return "Directory verified on disk."; },
  },
  {
    name: "Patch two files and run project test",
    prompt: "Use apply_patch_set in one call: change exactly 'const value = 1;' to 'const value = 2;' in both first.cjs and second.cjs. Then use run_project_check with script test. Do not use other tools.",
    allowed: ["apply_patch_set", "run_project_check"],
    async setup(root) {
      for (const name of ["first", "second"]) await writeFile(path.join(root, name + ".cjs"), "const value = 1;\nmodule.exports = value;\n");
      await writeFile(path.join(root, "package.json"), JSON.stringify({ private: true, scripts: { test: "node verify.cjs" } }));
      await writeFile(path.join(root, "verify.cjs"), "const assert = require('node:assert/strict');\nassert.equal(require('./first.cjs'), 2);\nassert.equal(require('./second.cjs'), 2);\nconsole.log('PRISM-EVAL-VERIFIED');\n");
    },
    async verify(root, run) {
      for (const name of ["first", "second"]) equal((await readFile(path.join(root, name + ".cjs"), "utf8")).split("\n")[0], "const value = 2;");
      const test = run.answer?.events?.find(item => item.exitCode === 0 && item.preview?.includes("PRISM-EVAL-VERIFIED"));
      equal(Boolean(test), true);
      equal(run.checkpoints.some(item => item.paths.length === 2 && item.verified), true);
      return "Both files verified on disk, checkpoint saved, and npm test exited 0.";
    },
  },
  {
    name: "Deny a write without changing disk", prompt: "Use make_directory to request creation of denied-folder. If the user denies, do not retry or use another tool.",
    allowed: ["make_directory"], deny: true,
    async verify(root, run) {
      equal(await missing(path.join(root, "denied-folder")), true);
      equal(run.denials.length, 1);
      return "Directory absent and denial recorded.";
    },
  },
];

export function harnessEvalAction(operation, api) {
  if (operation === "status") return { suite };
  if (operation !== "start") throw new Error("Choose an eval action.");
  if (suite?.status === "running") return { suite };
  suite = { model: config.model, status: "running", cases: tests.length, results: [], startedAt: Date.now() };
  const current = suite;
  const owner = randomUUID();
  const cleanupSignal = AbortSignal.timeout(20 * 60 * 1000);
  void (async () => {
    try {
      for (const item of tests) {
        const started = Date.now();
        const id = randomUUID();
        const call = (operation, fields = {}) => runCenterAction({ operation, owner, id, ...fields }, api, cleanupSignal);
        let run;
        try {
          const root = await mkdtemp(path.join(tmpdir(), "prism-harness-eval-"));
          await item.setup?.(root);
          const room = { id: randomUUID(), title: item.name, mode: "local", projectFolder: root };
          ({ run } = await call("start", { room, agent, config, history: [{ id: randomUUID(), role: "user", content: item.prompt }],
            thinking: "none", memoryLearning: false, builtins: false, onlyProjectTools: item.allowed }));
          const checked = new Set();
          const deadline = Date.now() + 95_000;
          while (["queued", "running", "approval"].includes(run.status)) {
            if (Date.now() > deadline) throw new Error("Timed out waiting for this eval.");
            if (run.pending && !checked.has(run.pending.id)) {
              checked.add(run.pending.id);
              const allowed = item.allowed.includes(run.pending.tool.name);
              if (!allowed) throw new Error("Unexpected tool: " + run.pending.tool.name);
              if (run.pending.tool.name === "make_directory") {
                const expected = item.deny ? "denied-folder" : "proof-folder";
                equal(run.pending.args.path, expected);
                equal(await missing(path.join(root, expected)), true);
              } else if (run.pending.tool.name === "apply_patch_set") {
                const expectedDiff = run.pending.args.diff;
                if (typeof expectedDiff !== "string" || !expectedDiff.includes("+const value = 2;")) throw new Error("Unexpected patch.");
                for (const file of ["first.cjs", "second.cjs"]) {
                  if (!(await readFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ root, file), "utf8")).startsWith("const value = 1;")) throw new Error("A file changed before approval.");
                }
                equal(run.pending.args.path.split(", ").sort().join(","), "first.cjs,second.cjs");
              } else equal(run.pending.args.command, "npm.cmd run test");
              ({ run } = await call("decide", { approvalId: run.pending.id, approved: !item.deny }));
            }
            await delay(180);
            ({ run } = await call("get"));
          }
          equal(run.status, "completed");
          if (!checked.size) throw new Error("No approval was requested.");
          const evidence = await item.verify(root, run);
          const tokens = run.usage?.map(row => row.totalTokens).filter(Number.isFinite);
          current.results.push({ name: item.name, passed: true, ms: Date.now() - started, evidence, ...(tokens?.length ? { tokens: tokens.reduce((sum, count) => sum + count, 0) } : {}) });
        } catch (error) {
          await call("stop").catch(() => {});
          current.results.push({ name: item.name, passed: false, ms: Date.now() - started, evidence: run?.status || "Run failed", error: error.message });
        }
      }
      current.status = current.results.every(item => item.passed) ? "completed" : "failed";
    } catch (error) { current.status = "failed"; current.error = error.message; }
  })();
  return { suite };
}

