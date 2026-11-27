import { appendFile, mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RING_EVENTS = 512;
const STREAM_TTL_MS = 10 * 60 * 1000;
const streams = new Map();
const globalListeners = new Set();

function dataDir() {
  return process.env.PRISM_RUN_DATA || path.join(process.env.LOCALAPPDATA || homedir(), "Prism Agent Studio", "runs-" + (process.env.PRISM_DESKTOP_SECRET ? "desktop" : "web"));
}

function eventLogPath(owner, runId) {
  if (typeof owner !== "string" || !uuid.test(owner) || typeof runId !== "string" || !uuid.test(runId)) return null;
  return path.join(dataDir(), owner, runId + ".events.jsonl");
}

function streamKey(owner, runId) {
  return owner + "/" + runId;
}

function ensureStream(owner, runId) {
  const key = streamKey(owner, runId);
  let state = streams.get(key);
  if (!state) {
    state = {
      owner,
      runId,
      seq: 0,
      ring: [],
      listeners: new Set(),
      pendingBuffer: "",
      flushing: false,
      dirReady: false,
      cleanupTimer: null,
    };
    streams.set(key, state);
  }
  if (state.cleanupTimer) {
    clearTimeout(state.cleanupTimer);
    state.cleanupTimer = null;
  }
  return state;
}

async function flushPendingLog(state) {
  if (state.flushing || !state.pendingBuffer) return;
  const target = eventLogPath(state.owner, state.runId);
  if (!target) {
    state.pendingBuffer = "";
    return;
  }
  state.flushing = true;
  try {
    if (!state.dirReady) {
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      state.dirReady = true;
    }
    while (state.pendingBuffer) {
      const chunk = state.pendingBuffer;
      state.pendingBuffer = "";
      await appendFile(target, chunk, { encoding: "utf8", mode: 0o600 });
    }
  } catch {
    // Non-fatal: in-memory stream and run checkpoint remain authoritative.
  } finally {
    state.flushing = false;
  }
}

export function appendRunEvent(owner, runId, type, payload = {}, { persist = true } = {}) {
  if (!owner || !runId) return null;
  const state = ensureStream(owner, runId);
  const event = {
    seq: ++state.seq,
    ts: Date.now(),
    runId,
    type,
    ...payload,
  };
  state.ring.push(event);
  if (state.ring.length > MAX_RING_EVENTS) {
    state.ring.splice(0, state.ring.length - MAX_RING_EVENTS);
  }
  if (persist) {
    state.pendingBuffer += JSON.stringify(event) + "\n";
    void flushPendingLog(state);
  }
  for (const listener of state.listeners) {
    try { listener(event); } catch {}
  }
  for (const listener of globalListeners) {
    try { listener(owner, event); } catch {}
  }
  if (type === "run.terminal") {
    state.cleanupTimer = setTimeout(() => {
      if (state.listeners.size === 0 && !state.flushing) streams.delete(streamKey(owner, runId));
    }, STREAM_TTL_MS);
    state.cleanupTimer.unref?.();
  }
  return event;
}

export function currentRunSeq(owner, runId) {
  return streams.get(streamKey(owner, runId))?.seq || 0;
}

export function subscribeRunStream(owner, runId, sinceSeq = 0, onEvent) {
  const state = ensureStream(owner, runId);
  if (Number.isInteger(sinceSeq) && sinceSeq >= 0) {
    for (const past of state.ring) {
      if (past.seq > sinceSeq) {
        try { onEvent(past); } catch {}
      }
    }
  }
  state.listeners.add(onEvent);
  return () => {
    state.listeners.delete(onEvent);
  };
}

export function onAnyRunEvent(listener) {
  globalListeners.add(listener);
  return () => globalListeners.delete(listener);
}

export async function readRunEventLog(owner, runId, sinceSeq = 0) {
  const state = streams.get(streamKey(owner, runId));
  if (state && state.ring.length > 0 && state.ring[0].seq <= sinceSeq + 1) {
    return state.ring.filter(item => item.seq > sinceSeq);
  }
  const target = eventLogPath(owner, runId);
  if (!target) return [];
  try {
    const content = await readFile(target, "utf8");
    return content
      .split("\n")
      .filter(Boolean)
      .flatMap(line => {
        try { return [JSON.parse(line)]; } catch { return []; }
      })
      .filter(item => item.seq > sinceSeq);
  } catch {
    return state ? state.ring.filter(item => item.seq > sinceSeq) : [];
  }
}
