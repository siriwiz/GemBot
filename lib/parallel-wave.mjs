export const MAX_PARALLEL_CALLS = 12;

const BUILTIN_PARALLEL_READS = new Set([
  "list_files",
  "glob_files",
  "read_file",
  "read_files",
  "search_files",
  "find_symbol",
  "git_status",
  "git_diff",
  "git_history",
  "list_project_jobs",
  "job_status",
  "run_tool_script",
  "code_outline",
  "check_diagnostics",
  "query_project_data",
  "spawn_subagent",
  "read_conversation",
  "search_chat_history",
  "search_memory",
  "list_artifacts",
  "read_artifact",
  "inspect_document",
  "query_tables",
  "list_attachments",
  "read_attachment",
  "search_attachments",
  "summarize_attachment",
  "calculate",
  "current_time",
  "read_tool_guide",
  "search_web",
  "read_web_page",
  "search_knowledge",
]);

export function resolveCallToolName(call) {
  const raw = call?.function?.name;
  if (raw !== "use_tool") return raw;
  try {
    const parsed = JSON.parse(call.function.arguments || "{}");
    return typeof parsed?.name === "string" ? parsed.name : raw;
  } catch {
    return raw;
  }
}

export function isParallelSafeTool(tool, requestedName) {
  if (!tool) return false;
  if (tool.approval || tool.terminal || tool.teamTool) return false;
  if (tool.name === "find_tools") return false;
  if (["create_canvas", "propose_memory", "create_chart_report", "publish_artifact", "export_excel", "export_pdf"].includes(tool.name)) {
    return false;
  }
  if (tool.parallelizable === true) return true;
  if (tool.parallelizable === false) return false;
  if (BUILTIN_PARALLEL_READS.has(tool.name) || BUILTIN_PARALLEL_READS.has(requestedName)) return true;
  if (tool.readOnly === true && !tool.connector) return true;
  if (tool.connector?.type === "app" && !tool.approval) return true;
  return false;
}

export function partitionToolWaves(calls, tools) {
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  const waves = [];
  for (const [callIndex, call] of calls.entries()) {
    const resolvedName = resolveCallToolName(call);
    const tool = byName.get(resolvedName);
    const parallel = isParallelSafeTool(tool, resolvedName);
    const previous = waves.at(-1);
    if (parallel && previous?.parallel && previous.items.length < MAX_PARALLEL_CALLS) {
      previous.items.push({ callIndex, call });
    } else {
      waves.push({ parallel, items: [{ callIndex, call }] });
    }
  }
  return waves;
}

export function createReadWriteLock({ maxReaders = 16, waitTimeoutMs = 8000 } = {}) {
  let activeReaders = 0;
  let writerActive = false;
  const waitingWriters = [];
  const waitingReaders = [];

  function pump() {
    if (writerActive) return;
    if (waitingWriters.length > 0) {
      if (activeReaders === 0) {
        const nextWriter = waitingWriters.shift();
        writerActive = true;
        nextWriter.grant();
      }
      return;
    }
    while (waitingReaders.length > 0 && activeReaders < maxReaders) {
      const nextReader = waitingReaders.shift();
      activeReaders++;
      nextReader.grant();
    }
  }

  function enqueue(queue, signal, releaseFn) {
    signal?.throwIfAborted?.();
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        const idx = queue.indexOf(entry);
        if (idx >= 0) queue.splice(idx, 1);
        reject(new Error("Wait for the current project tool to finish."));
      }, waitTimeoutMs);
      timer.unref?.();

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const idx = queue.indexOf(entry);
        if (idx >= 0) queue.splice(idx, 1);
        reject(signal.reason || new DOMException("Stopped", "AbortError"));
      };

      function cleanup() {
        clearTimeout(timer);
        signal?.removeEventListener?.("abort", onAbort);
      }

      const entry = {
        grant() {
          if (settled) {
            releaseFn();
            return;
          }
          settled = true;
          cleanup();
          resolve(releaseFn);
        },
      };

      signal?.addEventListener?.("abort", onAbort, { once: true });
      queue.push(entry);
      pump();
    });
  }

  return {
    get inUse() {
      return writerActive || activeReaders > 0;
    },
    get writerActive() {
      return writerActive;
    },
    get activeReaders() {
      return activeReaders;
    },
    acquireRead(signal) {
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        activeReaders = Math.max(0, activeReaders - 1);
        pump();
      };
      if (!writerActive && waitingWriters.length === 0 && activeReaders < maxReaders) {
        activeReaders++;
        return Promise.resolve(release);
      }
      return enqueue(waitingReaders, signal, release);
    },
    acquireWrite(signal) {
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        writerActive = false;
        pump();
      };
      if (!writerActive && activeReaders === 0 && waitingWriters.length === 0) {
        writerActive = true;
        return Promise.resolve(release);
      }
      return enqueue(waitingWriters, signal, release);
    },
  };
}
