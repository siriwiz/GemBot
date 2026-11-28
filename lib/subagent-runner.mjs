import { safeTextSlice } from "./unicode-text.mjs";

export const SUBAGENT_READ_ONLY_TOOLS = [
  "list_files",
  "glob_files",
  "search_files",
  "read_file",
  "read_files",
  "find_symbol",
  "code_outline",
  "check_diagnostics",
  "query_project_data",
  "git_status",
  "git_diff",
  "git_history",
  "run_tool_script",
];

export const subagentTool = {
  name: "spawn_subagent",
  label: "Run isolated subagent",
  readOnly: true,
  parallelizable: true,
  subagentTool: true,
  description:
    "Spawn an ephemeral read-only subagent with a fresh, isolated context window to inspect many project files, run code outline/diagnostics, query local project data, or execute PTC scripts, returning only a concise grounded summary without bloating the main conversation. Multiple independent spawn_subagent calls can run in parallel in one wave.",
  parameters: {
    type: "object",
    properties: {
      role: { type: "string", description: "Short worker role title (e.g. 'Codebase Auditor', 'Data Analyst', 'Diagnostics Scout')." },
      task: { type: "string", description: "Self-contained read-only investigation instructions and the exact findings to summarize." },
      scope: { type: "string", description: "Optional relative project folder or file path to focus on (e.g. 'lib/' or 'data/')." },
      maxTurns: { type: "integer", minimum: 2, maximum: 12, description: "Maximum internal tool rounds for this subagent (default 8)." },
    },
    required: ["role", "task"],
    additionalProperties: false,
  },
};

export async function runEphemeralSubagent({
  runAgent,
  args,
  parentConfig,
  parentRoom,
  parentAgent,
  api,
  signal,
  recordUsage,
  onStreamEvent,
  depth = 0,
  timeoutMs = 45_000,
}) {
  if (depth >= 1) throw new Error("Nested subagents are disabled (maximum depth is 1).");
  const role = String(args?.role || "").trim().slice(0, 80);
  const task = String(args?.task || "").trim().slice(0, 4000);
  const scope = typeof args?.scope === "string" ? args.scope.trim().slice(0, 240) : "";
  if (!role || !task) throw new Error("Provide both `role` and `task` for spawn_subagent.");
  const maxTurns = Number.isInteger(args?.maxTurns) ? Math.max(2, Math.min(12, args.maxTurns)) : 8;

  const subagentId = "subagent-" + crypto.randomUUID().slice(0, 8);
  const started = performance.now();
  const childSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const childUsageRows = [];

  try { onStreamEvent?.("subagent.started", { subagentId, role, scope: scope || ".", maxTurns }); } catch {}

  const workerAgent = {
    id: subagentId,
    name: role,
    role: "Ephemeral Isolated Worker",
    prompt:
      "You are an ephemeral read-only subagent with an isolated context window working on behalf of the main agent. " +
      "Use fast parallel reads, glob_files, read_files, code_outline, check_diagnostics, query_project_data, or run_tool_script (PTC) to gather verified evidence. " +
      "Never fabricate paths, line numbers, or values. Return a tight, high-signal summary (bullet points or compact table) containing only verified findings, exact file paths, line numbers, and numbers.",
    toolAccess: "all",
    localAccess: "read",
    memory: "off",
    skillIds: [],
  };

  const workerRoom = {
    id: parentRoom.id + "::" + subagentId,
    title: `${parentRoom.title || "Workspace"} · ${role}`,
    mode: "local",
    projectFolder: parentRoom.projectFolder,
    messages: [],
    pins: [],
  };

  const promptBody = [
    `Assigned role: ${role}`,
    ...(scope ? [`Focus scope (relative to linked project root): ${scope}`] : []),
    "Task:",
    task,
    "\nReturn a concise, evidence-grounded summary for the main orchestrator (max ~400 words). Include exact file paths, symbol names/line numbers, and exact figures.",
  ].join("\n");

  const childHistory = [{ id: subagentId + "-u1", role: "user", content: promptBody, at: Date.now() }];

  let childAnswer;
  try {
    childAnswer = await runAgent({
      owner: "subagent",
      runId: subagentId,
      agent: workerAgent,
      room: workerRoom,
      history: childHistory,
      config: parentConfig,
      thinking: "low",
      toolMode: true,
      memoryLearning: false,
      builtins: true,
      connectors: [],
      memories: [],
      skills: [],
      api,
      connectorKeys: {},
      signal: childSignal,
      approval: async () => ({ approved: false, reason: "Ephemeral subagents are strictly read-only." }),
      applyLocal: () => ({}),
      publishArtifact: () => ({}),
      publish: () => {},
      phase: () => {},
      recordUsage: u => {
        childUsageRows.push(u);
        try { recordUsage?.({ ...u, purpose: "subagent", subagentRole: role }, parentRoom, parentAgent, parentConfig); } catch {}
      },
      onlyProjectTools: SUBAGENT_READ_ONLY_TOOLS,
      isSubagent: true,
      subagentDepth: depth + 1,
      maxRounds: maxTurns,
    });
  } catch (error) {
    const elapsedMs = Math.round(performance.now() - started);
    try { onStreamEvent?.("subagent.completed", { subagentId, role, status: "failed", elapsedMs, error: error.message }); } catch {}
    throw error;
  }

  const elapsedMs = Math.round(performance.now() - started);
  const events = childAnswer.events || [];
  const toolsUsed = [...new Set(events.map(e => e.tool || e.name).filter(Boolean))].slice(0, 12);
  const filesInspected = new Set();
  for (const e of events) {
    if (typeof e.detail === "string" && /[./\\]/.test(e.detail) && !e.detail.startsWith("PTC")) {
      filesInspected.add(e.detail);
    }
  }
  const summary = safeTextSlice((childAnswer.content || "").trim(), 0, 4000);
  const status = childAnswer.error ? "failed" : "completed";
  try {
    onStreamEvent?.("subagent.completed", {
      subagentId,
      role,
      status,
      elapsedMs,
      turns: childUsageRows.length,
      toolCalls: events.length,
    });
  } catch {}

  return {
    subagentId,
    role,
    scope: scope || ".",
    status,
    ...(childAnswer.error ? { error: childAnswer.error } : {}),
    turns: childUsageRows.length,
    toolCalls: events.length,
    toolsUsed,
    filesInspected: [...filesInspected].slice(0, 24),
    elapsedMs,
    summary: summary || "(No summary returned by subagent.)",
  };
}
