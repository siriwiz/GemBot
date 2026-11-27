import { verificationOutcome } from "./verification-outcome.mjs";

export const liveStates = new Set(["queued", "running", "approval"]);
export const attentionStates = new Set(["failed", "review", "interrupted", "needs_input", "unverified"]);
const n = value => Number.isFinite(value) && value > 0 ? value : 0;
const unique = items => [...new Map(items.filter(Boolean).map((item, index) => [item.id || index, item])).values()];
export function phaseBucket(run) {
  if (run.status === "approval") return "approval";
  if (run.status === "queued") return "preparing";
  const phase = String(run.phase || "").split(" · ").at(-1);
  return ({ thinking: "model", answering: "model", finalizing: "model", tools: "tools", learning: "memory", approval: "approval", waiting: "preparing" })[phase] || "other";
}
// Accumulate only observed phase intervals. Historical runs have no invented timing.
export function recordRunTiming(run, now = Date.now()) {
  const clock = run.observability ||= { version: 1, durations: {}, trackedFrom: now };
  if (clock.since != null && clock.bucket) clock.durations[clock.bucket] = n(clock.durations[clock.bucket]) + Math.max(0, now - clock.since);
  clock.since = now;
  clock.bucket = liveStates.has(run.status) ? phaseBucket(run) : null;
}
export function runTelemetry(run, status = run.status, now = Date.now()) {
  const tasks = run.mission?.tasks || run.teamPlan?.tasks || [];
  const answers = unique([run.answer, ...(run.answers || []), ...tasks.map(task => task.answer)]);
  const answerEvents = answers.flatMap(answer => answer.events || []);
  // Journal entries and published answers describe the same calls; never count both.
  const events = (answerEvents.length ? answerEvents : Object.values(run.steps || {}).flatMap(slot => slot.result?.activity ? [slot.result.activity] : [])).filter(event => event.tool || event.name);
  const tools = new Map();
  for (const event of events) {
    const name = event.tool || event.name;
    const tool = tools.get(name) || { name, completed: 0, failed: 0, pending: 0, elapsedMs: 0 };
    tool[event.status === "Completed" ? "completed" : event.status === "Failed" ? "failed" : "pending"]++;
    tool.elapsedMs += n(event.elapsedMs);tools.set(name, tool);
  }
  const finished = !liveStates.has(status);
  const passedCheck = events.some(event => event.status === "Completed" && event.exitCode === 0) && !verificationOutcome({}, events);
  const qa = tasks.some(task => task.role === "qa" && task.status === "completed" && task.verified === true);
  const verified = status === "completed" && (passedCheck || qa);
  const outcome = status === "completed" ? verified ? "verified" : "delivered" : status === "failed" ? "failed" : status === "stopped" ? "cancelled" : attentionStates.has(status) ? "unverified" : "active";
  const failedTools = events.filter(event => event.status === "Failed").length;
  const retries = tasks.reduce((sum, task) => sum + Math.max(0, (task.attempts || 1) - 1), 0) + n(run.mission?.repairs);
  const rows = unique(run.usage || []);
  const tokens = rows.reduce((sum, row) => sum + n(row.totalTokens || n(row.promptTokens) + n(row.completionTokens)), 0);
  const rates = rows.filter(row => n(row.tokensPerSecond) && n(row.rateMs ?? row.decodeMs));
  const modelUsage = new Map();
  for (const row of rows) {
    const model = row.model || run.model || run.input?.config?.model || "Unknown model";
    const provider = row.provider || run.provider || run.input?.config?.provider || "";
    const key = [row.connectionId || provider, model].join(":");
    const item = modelUsage.get(key) || { key, name: model, provider, connection: row.connection, tokens: 0, requests: 0, rateWeight: 0, rateTotal: 0, estimated: false };
    item.tokens += n(row.totalTokens || n(row.promptTokens) + n(row.completionTokens));item.requests++;
    if (n(row.tokensPerSecond) && n(row.rateMs ?? row.decodeMs)) { const weight = n(row.rateMs ?? row.decodeMs);item.rateWeight += weight;item.rateTotal += row.tokensPerSecond * weight;item.estimated ||= row.rateSource === "estimated"; }
    else if (rows.length === 1 && n(row.tokensPerSecond)) { item.rateWeight = 1;item.rateTotal = row.tokensPerSecond;item.estimated = row.rateSource === "estimated"; }
    modelUsage.set(key, item);
  }
  const rateTime = rates.reduce((sum, row) => sum + n(row.rateMs ?? row.decodeMs), 0);
  const rate = rateTime ? rates.reduce((sum, row) => sum + row.tokensPerSecond * n(row.rateMs ?? row.decodeMs), 0) / rateTime : rows.length === 1 ? n(rows[0].tokensPerSecond) || null : null;
  const durations = { ...(run.observability?.durations || {}) };
  if (liveStates.has(status) && run.observability?.bucket) durations[run.observability.bucket] = n(durations[run.observability.bucket]) + Math.max(0, now - run.observability.since);
  const references = unique(answers.flatMap(answer => answer.memoryReferences || answer.memoryUsed || []));
  const saved = unique([...(run.memories || []), ...answers.flatMap(answer => answer.memorySaved || [])]);
  return { version: 1, observedAt: now, activeBucket: liveStates.has(status) ? run.observability?.bucket : null, outcome, verified, failedTools, retries, recovered: verified && Boolean(failedTools || retries), firstPass: verified && !failedTools && !retries,
    durationMs: Math.max(0, (finished ? run.finishedAt || run.endedAt || run.updatedAt || now : now) - (run.startedAt || now)),
    tokens, rate, modelUsage: [...modelUsage.values()], estimatedRate: rates.some(row => row.rateSource === "estimated") || rows.length === 1 && rows[0].rateSource === "estimated",
    trail: events.map((event,index) => ({ index, name: event.name || event.tool, tool: event.tool, status: event.status, exitCode: event.exitCode, elapsedMs: event.elapsedMs, editedFiles: event.fileChanges?.length || 0 })),
    tools: [...tools.values()], timings: run.observability ? durations : null,
    memory: { used: references.map(note => ({ id: note.id, title: note.title || "Memory" })), saved: saved.map(note => ({ id: note.id, title: note.title || "Memory" })) },
    tasks: tasks.map(task => ({ id: task.id, title: task.title, agentId: task.agentId, agent: task.agentName || task.agent, status: task.status, attempts: task.attempts, parentTaskId: task.parentTaskId, verified: task.verified, startedAt: task.startedAt, finishedAt: task.finishedAt })),
  };
}
const median = values => { const sorted = values.slice().sort((a,b) => a-b);return sorted.length ? (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.ceil((sorted.length-1)/2)]) / 2 : null; };
export function runAnalytics(runs, now = Date.now()) {
  const rows = runs.map(run => {
    let telemetry = run.telemetry || runTelemetry(run, run.status, now);
    if (liveStates.has(run.status)) {
      const timings = telemetry.timings ? { ...telemetry.timings } : null;
      if (timings && telemetry.activeBucket) timings[telemetry.activeBucket] = n(timings[telemetry.activeBucket]) + Math.max(0, now - (telemetry.observedAt || now));
      telemetry = { ...telemetry, durationMs: Math.max(0,now-run.startedAt), timings };
    }
    return { ...run, telemetry };
  });
  const counts = { verified: 0, delivered: 0, failed: 0, unverified: 0, cancelled: 0, active: 0 };
  const tools = new Map(), models = new Map();
  for (const row of rows) {
    const t = row.telemetry;counts[t.outcome]++;
    for (const tool of t.tools) { const total = tools.get(tool.name) || { name: tool.name, completed: 0, failed: 0, pending: 0, elapsedMs: 0 };for (const key of ["completed","failed","pending","elapsedMs"]) total[key] += tool[key];tools.set(tool.name,total); }
    for (const item of t.modelUsage || []) {
      const model = models.get(item.key) || { ...item, tokens: 0, requests: 0, rateWeight: 0, rateTotal: 0, runs: 0, estimated: false };
      model.tokens += item.tokens;model.requests += item.requests;model.rateWeight += item.rateWeight;model.rateTotal += item.rateTotal;model.runs++;model.estimated ||= item.estimated;models.set(item.key,model);
    }
  }
  const evaluated = counts.verified + counts.delivered + counts.failed + counts.unverified;
  const errorRuns = rows.filter(row => !liveStates.has(row.status) && row.status !== "stopped" && (row.telemetry.failedTools || row.telemetry.retries || row.status === "failed"));
  const delegated = rows.flatMap(row => row.telemetry.tasks.filter(task => task.parentTaskId).map(task => ({ ...task, runId: row.id, chatId: row.chatId })));
  return { rows, counts, evaluated, verifiedRate: evaluated ? counts.verified / evaluated : null, failedRate: evaluated ? counts.failed / evaluated : null,
    firstPass: rows.filter(row => row.telemetry.firstPass).length, recovered: errorRuns.filter(row => row.telemetry.recovered).length, errorRuns: errorRuns.length,
    tokens: rows.reduce((sum,row) => sum + row.telemetry.tokens,0), medianRate: median(rows.map(row=>row.telemetry.rate).filter(value=>value!=null)), estimatedRate: rows.some(row=>row.telemetry.estimatedRate), medianMs: median(rows.filter(row => !liveStates.has(row.status) && row.status !== "stopped").map(row => row.telemetry.durationMs)),
    tools: [...tools.values()].sort((a,b) => b.failed-a.failed || b.completed-a.completed), models: [...models.values()].map(model => ({ ...model, rate: model.rateWeight ? model.rateTotal / model.rateWeight : null })).sort((a,b) => b.tokens-a.tokens), delegated,
    memoryUsed: rows.reduce((sum,row) => sum + row.telemetry.memory.used.length,0), memorySaved: rows.reduce((sum,row) => sum + row.telemetry.memory.saved.length,0),
  };
}
