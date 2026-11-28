// Doom-Loop Detector & Two-Stage Circuit Breaker for long-horizon agentic runs.
// Stage 1 ("pivot", default 3 repeats): injects a strategy-pivot steering note without mutating messages[0].
// Stage 2 ("halt", default 5 repeats): sets finishNext so the agent reports verified progress and the exact blocker.

export function normalizeErrorSignature(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\bline\s+\d+\b/g, "line #")
    .replace(/:\d+(?::\d+)?/g, ":#")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
    .replace(/\b\d{4,}\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

function failureSignature(tool, args, status, result) {
  if (tool === "check_diagnostics" && Array.isArray(result?.diagnostics) && result.diagnostics.length > 0) {
    const first = result.diagnostics[0];
    return `diag:${first?.file || ""}:${normalizeErrorSignature(first?.message || "")}`;
  }
  if (Number.isInteger(result?.exitCode) && result.exitCode !== 0) {
    const target = typeof args?.path === "string" ? args.path : typeof args?.script === "string" ? args.script : typeof args?.command === "string" ? args.command.slice(0, 60) : "";
    const snippet = normalizeErrorSignature(result.output || result.error || `exit ${result.exitCode}`);
    return `exit:${tool}:${target}:${snippet}`;
  }
  if (status === "Failed" || result?.error) {
    const target = typeof args?.path === "string" ? args.path : "";
    return `err:${tool}:${target}:${normalizeErrorSignature(result?.error || "failed")}`;
  }
  return null;
}

export function createDoomLoopGuard({ pivotAt = 3, haltAt = 5 } = {}) {
  const failureCounts = new Map();
  const readRepeatCounts = new Map();
  const editThrashCounts = new Map();
  let lastFailureSig = null;
  const triggers = [];

  function evaluate(pattern, count, detail) {
    if (count === pivotAt) {
      const event = {
        level: "pivot",
        pattern,
        count,
        detail,
        steering:
          `Loop breaker (pivot): Detected ${count} repeated occurrences of ${pattern} (${detail}). ` +
          "Stop repeating the same failing call or read. Step back, inspect the root cause using diagnostics/outline/read_file, and try a fundamentally different approach.",
      };
      triggers.push(event);
      return event;
    }
    if (count >= haltAt) {
      const event = {
        level: "halt",
        pattern,
        count,
        detail,
        steering:
          `Loop breaker (halt): Detected ${count} repeated occurrences of ${pattern} (${detail}). ` +
          "Stop retrying immediately. Summarize what was verified, state the exact unresolved error/blocker clearly, and ask for user guidance if needed.",
      };
      triggers.push(event);
      return event;
    }
    return null;
  }

  return {
    triggers,
    record({ tool, args, status, result, readOnly = false, fileRevision = 0 }) {
      const failSig = failureSignature(tool, args, status, result);
      if (failSig) {
        lastFailureSig = failSig;
        const count = (failureCounts.get(failSig) || 0) + 1;
        failureCounts.set(failSig, count);
        return evaluate("repeated_failure", count, failSig);
      }

      // Clear failure streaks when a verification/check tool passes cleanly.
      if (
        (tool === "check_diagnostics" && Array.isArray(result?.diagnostics) && result.diagnostics.length === 0) ||
        (Number.isInteger(result?.exitCode) && result.exitCode === 0)
      ) {
        failureCounts.clear();
        editThrashCounts.clear();
        lastFailureSig = null;
      }

      // Detect edit-thrash: repeatedly patching the exact same file while the same failure remains unresolved.
      if (["apply_patch", "apply_patch_set", "create_file"].includes(tool) && status === "Completed" && lastFailureSig) {
        const target = typeof args?.path === "string"
          ? args.path
          : Array.isArray(args?.files)
            ? args.files.map(f => f?.path).filter(Boolean).sort().join(",")
            : "";
        if (target) {
          const thrashKey = `${target}::${lastFailureSig}`;
          const count = (editThrashCounts.get(thrashKey) || 0) + 1;
          editThrashCounts.set(thrashKey, count);
          const verdict = evaluate("edit_thrash", count, `${target} (${lastFailureSig})`);
          if (verdict) return verdict;
        }
      }

      // Detect identical read-only spins at the exact same fileRevision (no edits happened between repeats).
      if (readOnly && status === "Completed" && tool && tool !== "spawn_subagent") {
        let argKey = "";
        try { argKey = JSON.stringify(args ?? {}); } catch {}
        const readKey = `${fileRevision}:${tool}:${argKey}`;
        const count = (readRepeatCounts.get(readKey) || 0) + 1;
        readRepeatCounts.set(readKey, count);
        if (readRepeatCounts.size > 128) {
          const oldest = readRepeatCounts.keys().next().value;
          readRepeatCounts.delete(oldest);
        }
        return evaluate("duplicate_read_spin", count, `${tool}(${argKey.slice(0, 100)})`);
      }

      return null;
    },
  };
}
