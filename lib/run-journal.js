import { createHash } from "node:crypto";
import { approvalCandidate, consumeApproval, selectApproval, globalApprovalSettings, recordAutomaticApproval } from "./approval-policy";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function makeJournal(run, save, waiting, signal, prefix = "", waitForQuestion) {
  const entry = key => run.steps[prefix + key] ??= {};
  return {
    hasModel() { return Boolean(run.steps[prefix + "model:0"]?.result); },
    async model(turn, execute) {
      const slot = entry("model:" + turn);
      if (slot.result) return { replay: true, value: slot.result };
      const value = await execute();
      slot.result = value;
      save();
      return { replay: false, value };
    },
    async tool(key, execute) {
      const slot = entry(key);
      if (slot.result) return slot.result;
      const value = await execute();
      slot.result = value;
      delete slot.executing;
      if (slot.checkpoint && value.result?.verified) {
        value.result.checkpointId = slot.checkpoint.id;
        value.activity.checkpointId = slot.checkpoint.id;
      }
      save();
      return value;
    },
    rememberFailure(key, result, activity) {
      const slot = entry(key);
      if (slot.executing || slot.result) return;
      slot.result = { result, status: "Failed", activity: { ...activity } };
      save();
    },
    uncertain(key) { return Boolean(run.steps[prefix + key]?.executing); },
    beforeEffect(key, checkpoint) {
      const slot = entry(key);
      if (slot.decision?.automatic && globalApprovalSettings(run.owner).mode !== "auto") {
        delete slot.decision;
        const error = new Error("Automatic approvals were turned off. Request approval before this action.");
        error.code = "PRISM_APPROVAL_CHANGED";
        throw error;
      }
      if (slot.executing) throw new Error("The previous action may have run. Review its outcome in Run Center.");
      slot.executing = true;
      if (checkpoint) slot.checkpoint = checkpoint;
      save();
    },
    authorize(key, actual) {
      const { decision, review } = entry(key);
      consumeApproval(run, decision, review.delegation, review.effect, actual);
    },
    async askUser(key, request, show) {
      const slot = entry(key);
      const question = slot.question ??= request;
      if (slot.questionAnswer) return { question, value: slot.questionAnswer };
      show(question);
      const value = await waitForQuestion(question, prefix + key);
      signal.throwIfAborted();
      return { question, value };
    },
    async approve(key, tool, args, request, show, effect) {
      const slot = entry(key);
      const fingerprint = digest(effect ? [tool.name, tool.folder, args, effect] : [tool.name, tool.folder, tool.connector?.url, args]);
      if (!slot.review || slot.review.fingerprint !== fingerprint) {
        slot.review = { fingerprint, request: { ...request, id: crypto.randomUUID() }, effect,
          delegation: approvalCandidate(run, request, effect) };
        delete slot.decision;
      }
      const global = globalApprovalSettings(run.owner);
      if (slot.decision?.automatic && global.mode !== "auto") delete slot.decision;
      const rule = global.configured && global.mode === "ask" ? null : selectApproval(run, slot.review.delegation, effect);
      if (!slot.decision && global.mode === "auto" && tool.name !== "delete_file") {
        slot.decision = { approved: true, automatic: true };
        recordAutomaticApproval(run.owner, run, slot.review.request);
        save();
      }
      if (slot.decision?.ruleId && rule?.id !== slot.decision.ruleId) delete slot.decision;
      if (!slot.decision && rule) slot.decision = { approved: true, ruleId: rule.id, expiresAt: rule.expiresAt };
      if (!slot.decision) {
        show(slot.review.request);
        const reviewTool = { name: tool.name, label: tool.label, folder: tool.folder, projectTool: tool.projectTool, ...(tool.connector ? { connector: { url: tool.connector.url } } : {}) };
        run.pending = { ...slot.review.request, tool: reviewTool, args, step: prefix + key, delegation: slot.review.delegation };
        save();
        await waiting();
      }
      signal.throwIfAborted();
      if (!slot.decision) throw new Error("The approval was interrupted.");
      const decision = slot.decision;
      return { ...decision, request: { ...slot.review.request, ...(decision.automatic ? { automatic: true } : {}), ...(decision.ruleId ? { policy: {
        ruleId: decision.ruleId, expiresAt: decision.expiresAt, path: effect.path,
        scope: decision.scope || rule,
      } } : {}) } };
    },
  };
}

