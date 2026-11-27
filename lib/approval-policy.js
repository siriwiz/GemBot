import { randomUUID } from "node:crypto";
import { readApprovals, saveApprovals } from "./run-storage.js";

const day = 86_400_000;
const documentExtension = /\.(md|txt|csv|tsv|html?)$/i;
const unsafeSegment = /^(?:\.|node_modules$|secrets?$|credentials?$)/i;
const parentOf = target => target.slice(0, Math.max(0, target.lastIndexOf("/"))) || ".";

function reviewedNodeFiles(run, effect) {
  if (!Array.isArray(effect.manifest)) return false;
  const parent = parentOf(effect.path);
  let expected;
  for (const slot of Object.values(run.steps || {})) {
    const note = slot.result;
    if (note?.status !== "Completed" || !note.result?.verified || !slot.checkpoint) continue;
    if (note.result.createdFolder === parent) expected = new Map();
    else if (!expected || !["apply_patch", "apply_patch_set"].includes(note.activity?.tool)) continue;
    for (const entry of slot.checkpoint.entries) {
      if (parentOf(entry.path) === parent && (note.result.createdFolder === parent || expected.has(entry.path))) {
        expected.set(entry.path, entry.afterHash);
      }
    }
  }
  return !!expected && expected.size === effect.manifest.length && expected.get(effect.path) === effect.hash &&
    effect.manifest.every(entry => expected.get(entry.path) === entry.hash);
}

export function approvalCandidate(run, request, effect) {
  const { id: roomId, projectFolder: root } = run.input.room;
  const agent = (run.input.collaborators?.find(item => item.agent.id === run.mission?.activeAgentId) || run.input.team?.[run.mission?.activeRole] || run.input.responders?.[run.agentIndex] || run.input).agent;
  if (!root || request.chatId !== roomId || request.agentId !== agent.id || !effect?.identity) return null;
  const parts = effect.path?.split("/");
  if (!parts?.length || parts.some(part => !part || unsafeSegment.test(part))) return null;
  if (effect.tool === "run_node_check") return reviewedNodeFiles(run, effect) ? {
    roomId, root, agentId: agent.id, agentName: agent.name, tool: effect.tool, path: effect.path,
    identity: effect.identity, hash: effect.hash,
  } : null;
  if (effect.tool !== "make_directory" &&
      (effect.tool !== "create_file" || !documentExtension.test(effect.path) || !effect.hash)) return null;
  return {
    roomId, root, agentId: agent.id, agentName: agent.name, tool: effect.tool, path: parentOf(effect.path), identity: effect.identity,
    extension: effect.tool === "create_file" ? effect.path.match(documentExtension)[0].toLowerCase() : "",
  };
}

const scopeKey = rule => JSON.stringify([rule.roomId, rule.root, rule.agentId, rule.tool, rule.path, rule.identity, rule.extension, rule.hash]);

function matches(rule, candidate, effect) {
  return rule.roomId === candidate.roomId && rule.root === candidate.root && rule.agentId === candidate.agentId &&
    rule.tool === effect.tool && rule.extension === candidate.extension &&
    rule.identity === candidate.identity && (rule.tool === "run_node_check" ?
      effect.path === rule.path && effect.hash === rule.hash : parentOf(effect.path) === rule.path);
}

function prune(state) {
  state.rules = state.rules.filter(rule => rule.expiresAt > Date.now() && !rule.revokedAt);
}

function grant(state, candidate, runId) {
  prune(state);
  const existing = state.rules.find(rule => rule.runId === runId && scopeKey(rule) === scopeKey(candidate));
  if (existing) return existing;
  if (state.rules.length >= 120) throw new Error("Revoke an approval rule before adding another.");
  const rule = { ...candidate, id: randomUUID(), runId, expiresAt: Date.now() + (runId ? 3_600_000 : 7 * day),
    limit: candidate.tool === "run_node_check" ? 2 : runId ? 10 : 30, uses: 0 };
  state.rules.push(rule);
  return rule;
}

export function recordApproval(owner, run, pending, approved, delegate) {
  const candidate = pending.delegation;
  const state = readApprovals(owner);
  if (!state.reviews.some(item => item.id === pending.id)) {
    state.reviews.push({ id: pending.id, runId: run.id, roomId: run.input.room.id, target: candidate ? pending.args.path : pending.title,
      at: Date.now(), scope: candidate, approved });
    state.reviews = state.reviews.filter(item => item.at > Date.now() - 30 * day).slice(-300);
  }
  const rule = delegate ? grant(state, candidate, run.id) : null;
  if (rule && rule.uses >= rule.limit) throw new Error("This run has used its delegated approvals. Approve this action once.");
  saveApprovals(owner, state);
  return rule;
}

export function selectApproval(run, candidate, effect) {
  if (!candidate) return null;
  return readApprovals(run.owner).rules.find(rule => live(rule, run) && matches(rule, candidate, effect)) || null;
}

function live(rule, run) {
  return !rule.revokedAt && rule.expiresAt > Date.now() && rule.uses < rule.limit &&
    (rule.runId ? rule.runId === run.id : true);
}

export function consumeApproval(run, decision, candidate, effect, actual) {
  const state = readApprovals(run.owner);
  const rule = state.rules.find(item => item.id === decision.ruleId);
  if (!rule || !live(rule, run) || !candidate || !effect || !actual || actual.root !== candidate.root ||
      actual.tool !== effect.tool || actual.path !== effect.path || actual.hash !== effect.hash || actual.identity !== effect.identity ||
      !matches(rule, candidate, actual) || (rule.tool === "run_node_check" && !reviewedNodeFiles(run, actual))) {
    const error = new Error("The delegated approval expired, was revoked or no longer matches the action. Ask for approval again.");
    error.code = "PRISM_DELEGATION_CHANGED";
    throw error;
  }
  rule.uses++;
  saveApprovals(run.owner, state);
}

function proposals(state, roomId) {
  const recent = state.reviews.filter(item => item.roomId === roomId && item.at > Date.now() - 30 * day);
  const groups = new Map();
  for (const item of recent) {
    if (item.scope && item.scope.tool !== "run_node_check" && item.approved && !groups.has(scopeKey(item.scope))) groups.set(scopeKey(item.scope), item);
  }
  return [...groups.values()].flatMap(item => {
    const { scope } = item;
    if (state.rules.some(rule => !rule.runId && scopeKey(rule) === scopeKey(scope))) return [];
    const examples = recent.map(row => ({ ...row, autoApprove: Boolean(row.scope &&
      matches(scope, row.scope, { tool: row.scope.tool, path: row.target })) }));
    const approved = examples.filter(row => row.approved && row.autoApprove);
    if (new Set(approved.map(row => row.runId)).size < 2) return [];
    const rejected = examples.filter(row => !row.approved && row.autoApprove).length;
    const review = examples.filter(row => !row.autoApprove).length;
    const shown = examples.reverse().sort((a, b) => Number(!b.approved && b.autoApprove) - Number(!a.approved && a.autoApprove));
    return [{ id: item.id, scope, approved: approved.length, rejected, review, examples: shown.slice(0, 8).map(row => ({
      id: row.id, target: row.target, at: row.at, approved: row.approved, autoApprove: row.autoApprove,
    })) }];
  }).slice(-20).reverse();
}

export function approvalRulesAction(owner, operation, { roomId, id, ruleId }) {
  if (typeof roomId !== "string" || !roomId || roomId.length > 200) throw new Error("Open a Local Work conversation.");
  const state = readApprovals(owner);
  prune(state);
  if (operation === "activate_approval_rule") {
    const proposal = proposals(state, roomId).find(item => item.id === ruleId);
    if (!proposal || proposal.rejected) throw new Error("This suggestion is no longer eligible. Refresh the approval rules.");
    grant(state, proposal.scope);
    saveApprovals(owner, state);
  }
  if (operation === "revoke_approval_rule") {
    const index = state.rules.findIndex(rule => rule.id === ruleId && rule.roomId === roomId);
    if (index === -1) throw new Error("This approval rule is no longer active.");
    state.rules.splice(index, 1);
    saveApprovals(owner, state);
  }
  return {
    rules: state.rules.filter(rule => rule.roomId === roomId && (!rule.runId || rule.runId === id)),
    proposals: proposals(state, roomId),
  };
}


export function globalApprovalSettings(owner) {
  const state = readApprovals(owner);
  return { mode: state.mode === "auto" ? "auto" : "ask", configured: ["auto", "ask"].includes(state.mode), updatedAt: state.modeUpdatedAt || 0 };
}

export function setGlobalApprovalMode(owner, mode) {
  if (!["auto", "ask"].includes(mode)) throw new Error("Choose automatic approvals or ask first.");
  const state = readApprovals(owner);
  if (state.mode !== mode) { state.mode = mode; state.modeUpdatedAt = Date.now(); saveApprovals(owner, state); }
  return globalApprovalSettings(owner);
}

export function recordAutomaticApproval(owner, run, request) {
  const state = readApprovals(owner);
  if (!state.reviews.some(row => row.id === request.id)) {
    state.reviews.push({ id: request.id, runId: run.id, roomId: run.input.room.id, target: request.title,
      at: Date.now(), approved: true, policy: "workspace-auto", scope: null });
    state.reviews = state.reviews.filter(row => row.at > Date.now() - 30 * day).slice(-300);
    saveApprovals(owner, state);
  }
}
