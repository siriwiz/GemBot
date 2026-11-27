import { closeSync, existsSync, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, open, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dataDir = () => process.env.PRISM_RUN_DATA || path.join(process.env.LOCALAPPDATA || homedir(), "Prism Agent Studio", "runs-" + (process.env.PRISM_DESKTOP_SECRET ? "desktop" : "web"));

// Authoritative write-through memory cache + async coalesced checkpoint queue.
// Eliminates synchronous NTFS fsyncSync stalls on intermediate streaming updates.
const runMemoryCache = new Map();
const pendingAsyncWrites = new Map();

function directory(owner) {
  if (typeof owner !== "string" || !uuid.test(owner)) throw new Error("Open Run Center from this Prism workspace.");
  return path.join(dataDir(), owner);
}

function file(owner, id) {
  if (typeof id !== "string" || !uuid.test(id)) throw new Error("Invalid run ID.");
  return path.join(directory(owner), id + ".json");
}

function cacheRun(target, value) {
  runMemoryCache.set(target, value);
  if (runMemoryCache.size > 400) {
    const oldest = runMemoryCache.keys().next().value;
    if (!pendingAsyncWrites.has(oldest)) runMemoryCache.delete(oldest);
  }
}

function recoverCompletedRun(target, run) {
  if (!["queued", "running", "approval", "interrupted"].includes(run.status) ||
      Object.values(run.steps || {}).some(step => step.executing)) return run;
  let tail;
  try {
    const handle = openSync(target.replace(/\.json$/, ".events.jsonl"), "r");
    try {
      const { size } = fstatSync(handle);
      const start = Math.max(0, size - 16_384);
      const bytes = Buffer.alloc(size - start);
      const count = readSync(handle, bytes, 0, bytes.length, start);
      tail = bytes.toString("utf8", 0, count);
      if (start > 0) tail = tail.slice(tail.indexOf("\n") + 1);
    } finally { closeSync(handle); }
  } catch { return run; }
  let terminal;
  try { terminal = JSON.parse(tail.trimEnd().split("\n").at(-1)); }
  catch { return run; }
  // A newer terminal event was written after the completed checkpoint.
  if (terminal?.type !== "run.terminal" || terminal.status !== "completed" || terminal.runId !== run.id ||
      !Number.isSafeInteger(terminal.revision) || terminal.revision <= (run.revision || 0) ||
      !Number.isFinite(terminal.ts) || terminal.ts < run.updatedAt) return run;
  return { ...run, status: "completed", revision: terminal.revision, updatedAt: terminal.ts,
    finishedAt: terminal.ts, pending: null, error: "" };
}

export function readRun(owner, id) {
  const target = file(owner, id);
  const pending = pendingAsyncWrites.get(target);
  if (pending?.latestSerialized) {
    return JSON.parse(pending.latestSerialized);
  }
  const cached = runMemoryCache.get(target);
  if (cached && existsSync(target)) {
    return JSON.parse(cached);
  }
  runMemoryCache.delete(target);
  try {
    const raw = readFileSync(target, "utf8");
    const run = JSON.parse(raw);
    const recovered = recoverCompletedRun(target, run);
    cacheRun(target, recovered === run ? raw : JSON.stringify(recovered));
    return recovered;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("Run not found.");
    throw error;
  }
}

function writeRecordSync(target, serialized, durable = true) {
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temp = target + "." + crypto.randomUUID() + ".tmp";
  try {
    const handle = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(handle, serialized);
      if (durable) fsyncSync(handle);
    } finally { closeSync(handle); }
    renameSync(temp, target);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

async function flushAsyncWrite(target, entry) {
  if (entry.writing) return;
  entry.writing = true;
  try {
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    while (entry.dirty && pendingAsyncWrites.get(target) === entry) {
      entry.dirty = false;
      const payload = entry.latestSerialized;
      const temp = target + "." + crypto.randomUUID() + ".tmp";
      try {
        const handle = await open(temp, "wx", 0o600);
        try {
          await handle.writeFile(payload, "utf8");
        } finally {
          await handle.close();
        }
        // Commit atomically without yielding after checking for a synchronous save.
        if (pendingAsyncWrites.get(target) !== entry) continue;
        renameSync(temp, target);
        cacheRun(target, payload);
      } finally {
        await unlink(temp).catch(() => {});
      }
    }
  } catch {
    // Fallback to sync write if async rename hit transient Windows lock
    try {
      if (pendingAsyncWrites.get(target) === entry) {
        writeRecordSync(target, entry.latestSerialized, false);
        cacheRun(target, entry.latestSerialized);
        entry.dirty = false;
      }
    } catch {}
  } finally {
    entry.writing = false;
    if (!entry.dirty && pendingAsyncWrites.get(target) === entry) {
      pendingAsyncWrites.delete(target);
    }
  }
}

export function saveRun(run, { sync = false, durable = false } = {}) {
  const target = file(run.owner, run.id);
  const serialized = JSON.stringify(run);
  if (sync) {
    writeRecordSync(target, serialized, durable);
    pendingAsyncWrites.delete(target);
    cacheRun(target, serialized);
    return;
  }
  cacheRun(target, serialized);
  let entry = pendingAsyncWrites.get(target);
  if (!entry) {
    entry = { latestSerialized: serialized, dirty: true, writing: false };
    pendingAsyncWrites.set(target, entry);
  } else {
    entry.latestSerialized = serialized;
    entry.dirty = true;
  }
  void flushAsyncWrite(target, entry);
}

process.once("beforeExit", () => {
  for (const [target, entry] of [...pendingAsyncWrites.entries()]) {
    if (entry.latestSerialized) {
      try { writeRecordSync(target, entry.latestSerialized, false); } catch {}
    }
    pendingAsyncWrites.delete(target);
  }
});

export function readApprovals(owner) {
  try { return JSON.parse(readFileSync(path.join(directory(owner), "approvals.json"), "utf8")); }
  catch (error) { if (error.code === "ENOENT") return { rules: [], reviews: [] }; throw error; }
}

export function saveApprovals(owner, state) { writeRecordSync(path.join(directory(owner), "approvals.json"), JSON.stringify(state), true); }

export function readRunOwners() {
  try { return readdirSync(/*turbopackIgnore: true*/ dataDir(), { withFileTypes: true }).filter(item => item.isDirectory() && uuid.test(item.name)).map(item => item.name); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}

export function readRuns(owner) {
  const dir = directory(owner);
  let files = [];
  try { files = readdirSync(dir); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const ids = new Set(files.filter(item => uuid.test(item.slice(0, -5)) && item.endsWith(".json")).map(item => item.slice(0, -5)));
  const prefix = dir + path.sep;
  for (const target of pendingAsyncWrites.keys()) {
    if (target.startsWith(prefix) && target.endsWith(".json")) {
      const id = path.basename(target, ".json");
      if (uuid.test(id)) ids.add(id);
    }
  }
  return [...ids].flatMap(id => {
    try { return [readRun(owner, id)]; } catch { return []; }
  }).sort((a, b) => b.startedAt - a.startedAt);
}
