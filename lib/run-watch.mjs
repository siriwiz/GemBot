import { currentRunSeq, subscribeRunStream } from "./run-event-stream.mjs";

// Watching a run never owns or cancels its model/tool execution.
// Push-driven Append-Only Event Stream: wakes in <1ms on tool/token events instead of blind 90ms polling,
// while retaining a safety poll fallback when owner/runId are omitted.
export function runWatchResponse(read, signal, { owner, runId, sinceSeq = 0, delta = false, intervalMs, minFrameMs, lifetimeMs = 45000 } = {}) {
  const pollMs = intervalMs ?? (owner && runId ? 250 : 90);
  const frameMs = minFrameMs ?? (delta ? 16 : 0);
  let cancelled = false;
  let wake;
  const pendingEvents = [];
  let unsubscribe;

  const stop = () => {
    cancelled = true;
    unsubscribe?.();
    unsubscribe = undefined;
    wake?.();
  };
  signal?.addEventListener("abort", stop, { once: true });

  if (owner && runId) {
    unsubscribe = subscribeRunStream(owner, runId, sinceSeq, event => {
      if (delta) {
        pendingEvents.push(event);
        if (pendingEvents.length > 256) pendingEvents.splice(0, pendingEvents.length - 256);
      }
      wake?.();
    });
  }

  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      let version;
      let lastSnapshotAt = 0;
      const started = Date.now();
      const send = packet => controller.enqueue(encoder.encode(JSON.stringify(packet) + "\n"));
      try {
        while (!cancelled && !signal?.aborted && Date.now() - started < lifetimeMs) {
          while (delta && pendingEvents.length) {
            send({ type: "event", event: pendingEvents.shift() });
          }
          const run = read();
          const next = `${run.revision}:${run.status}`;
          const terminal = !["queued", "running", "approval"].includes(run.status);
          const now = Date.now();
          if (next !== version && (terminal || version === undefined || frameMs === 0 || now - lastSnapshotAt >= frameMs)) {
            send({ type: "run", run, ...(owner && runId ? { seq: currentRunSeq(owner, runId) } : {}) });
            version = next;
            lastSnapshotAt = now;
          }
          if (terminal) {
            while (delta && pendingEvents.length) {
              send({ type: "event", event: pendingEvents.shift() });
            }
            break;
          }
          const waitMs = next !== version && frameMs > 0 ? Math.max(4, frameMs - (now - lastSnapshotAt)) : pollMs;
          await new Promise(resolve => {
            if (delta && pendingEvents.length) {
              resolve();
              return;
            }
            const timer = setTimeout(resolve, waitMs);
            wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          wake = undefined;
        }
        if (!cancelled && !signal?.aborted) {
          send({ type: "done" });
          controller.close();
        }
      } catch {
        if (!cancelled && !signal?.aborted) controller.error(new Error("The live run connection ended."));
      } finally {
        unsubscribe?.();
        signal?.removeEventListener("abort", stop);
      }
    },
    cancel: stop,
  }), {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
