import { activityLabels } from "./activity-labels.mjs";
import { safeTextSlice } from "./unicode-text.mjs";
import { chartReportDocument } from "./chart-report.mjs";
import { handoffMessages } from "./room-context.mjs";
import { researchSummary, runResearch } from "./research-ledger.mjs";
import { randomUUID } from "node:crypto";
import { projectAccess } from "./local-tool-catalog";
import { agentHandle } from "./studio-data";
import { recordMissionReply } from "./mission-dialogue.mjs";
import { taskRecord, taskReference } from "./task-run.mjs";
import { verificationRequest } from "./verification-outcome.mjs";

export const planOf = run => run.mission || run.teamPlan;
const normalize = text => text.trim();

export const teamTools = [
  {
    name: "update_plan", label: activityLabels.update_plan, teamTool: true,
    description: "Record and update the steps of the current task in the Room's Plans panel. Use for multi-step work. Keep one step in_progress and mark completed only when the corresponding work has actually finished.",
    parameters: { type: "object", properties: { steps: { type: "array", minItems: 1, maxItems: 16, items: { type: "object", properties: { title: { type: "string" }, status: { enum: ["pending", "in_progress", "completed"] } }, required: ["title", "status"], additionalProperties: false } } }, required: ["steps"], additionalProperties: false },
  },

  {
    name: "ask_agent", label: "Ask an agent", teamTool: true,
    description: "Ask a Room colleague for a result needed for this request. Supply a self-contained question and relevant data. Prism runs that agent with its own model and permissions and returns its actual answer. The exchange appears in this Room. Use the returned result to finish your own response. Do not ask an agent already assigned the same work in the plan.",
    parameters: { type: "object", properties: { agent: { type: "string" }, message: { type: "string" } }, required: ["agent", "message"], additionalProperties: false },
  },
  {
    name: "tell_agent", label: "Hand off work", teamTool: true,
    description: "Give a Room colleague a concrete part of the current request. Include the complete assignment and needed data. Prism tracks it as a Task, executes it with the recipient's model and permissions, and returns its result here before you continue. Hand the work to its owner once, then use the returned result.",
    parameters: { type: "object", properties: { agent: { type: "string" }, message: { type: "string" } }, required: ["agent", "message"], additionalProperties: false },
  },
  {
    name: "list_tasks", label: "List Room tasks", teamTool: true,
    description: "Read the tasks and delegation status of this request. Actual task states, owners and IDs are returned without contacting another model.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_task", label: "Read a task", teamTool: true,
    description: "Read one task of this request by its full Task ID or task key, including recorded results and evidence.",
    parameters: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"], additionalProperties: false },
  },
];

export function teamMembers(run) {
  const candidates = [...(run.input.roomAgents || []), ...(run.input.collaborators || []), ...Object.values(run.input.team || {}), ...(run.input.responders || []), run.input];
  return [...new Map(candidates.filter(member => member?.agent?.id && member.config?.provider !== "demo").map(member => [member.agent.id, member])).values()];
}

function previewDelivery(run, goal) {
  const { room, roomSection, responders } = run.input;
  if (room.mode !== "local" || !room.projectFolder || (roomSection !== "rooms" && room.kind !== "room") || responders?.length > 1) return;
  // Keep explicitly assigned work, multi-page projects and custom checks on the normal Room workflow.
  if (/@[\p{L}\p{N}_-]+|หลายหน้า|หลายไฟล์|\b(?:multi[- ]page|multiple (?:pages|files)|npm|webpack|vite|react|next\.js|research)\b|ค้นข้อมูล|ค้นเว็บ|ห้าม\s*(?:ตรวจ|ทดสอบ|เทส)|ไม่ต้อง\s*(?:ตรวจ|ทดสอบ|เทส)|\b(?:do not|don't|no need to)\s+(?:check|verify|test|run)\b/iu.test(goal)) return;
  if (!/(?:สร้าง|ทำ|เขียน|\b(?:create|build|make|write)\b)[^\r\n]{0,65}(?:\bhtml\b|หน้าเว็บ|หน้าแลนดิ้ง|\b(?:web|landing) page\b)/iu.test(goal)) return;
  if (!/ตรวจ|ทดสอบ|เทส|\b(?:check|test|verify)\b/iu.test(goal)) return;
  const asksTeam = /เป็นทีม|ทำงานร่วมกัน|แบ่งงาน|\b(?:as a team|team up|work together|delegate|split the work)\b/iu.test(goal);
  if (!asksTeam) return projectAccess(run.input.agent) === "terminal" ? { mode: "solo" } : undefined;
  const members = teamMembers(run).filter(({ agent }) => agent.id !== run.input.agent.id);
  const builder = members.find(({ agent }) => agentHandle(agent) === "builder" && ["write", "terminal"].includes(projectAccess(agent)));
  const qa = members.find(({ agent }) => agentHandle(agent) === "qa" && projectAccess(agent) === "terminal");
  if (builder && qa) return { mode: "team", builder: builder.agent.id, qa: qa.agent.id };
}

export function ensureTeamPlan(run) {
  if (run.mission || run.teamPlan || run.input.room.mode === "pentest" || teamMembers(run).length < 1) return;
  const goal = run.input.history.findLast(message => message.role === "user").content;
  const delivery = previewDelivery(run, goal);
  run.teamPlan = { kind: "delegation", goal, ...(delivery && { delivery }), tasks: (run.input.responders || [run.input]).map((member, index) => ({
    id: "agent-" + (index + 1), title: member.agent.name, agentId: member.agent.id, agentName: member.agent.name,
    agentHandle: agentHandle(member.agent), role: "builder", model: member.config.model || member.config.provider,
    prompt: goal, dependsOn: [], status: "pending", attempts: 1,
  })), replies: [] };
}

export function createTeamRuntime({ run, save, signal, execute }) {
  const ledger = run.researchLedger ||= [];
  // GETs are safe to resume after a process restart; do not retain stale in-flight leases.
  for (const entry of ledger) if (entry.state === "running") { entry.state = "pending"; entry.attempts = Math.max(0, entry.attempts - 1); }
  return function forTask(parent) {
    const members = teamMembers(run);
    const plan = planOf(run);
    if (!plan || !members.length) return undefined;
    const ancestors = new Set();
    for (let current = parent; current; current = plan.tasks.find(task => task.id === current.parentTaskId)) ancestors.add(current.agentId);
    const delivery = plan.delivery;
    const previewTeam = delivery?.mode === "team" && !parent.parentTaskId;
    const colleagues = members.filter(({ agent }) => !ancestors.has(agent.id) &&
      (!delivery || previewTeam && [delivery.builder, delivery.qa].includes(agent.id)));
    const deliveryGuidance = previewTeam
      ? "For this single-page HTML task, hand off directly to @builder to create the file, then @qa to run Browser Work on that file. The builder and QA return actual evidence here. Use the existing artifact and close the request after QA. Delegate neither research nor another review."
      : delivery?.mode === "solo" ? "Complete this single-page HTML request yourself. Write the file, use inspect_preview with its project-relative path, and deliver the file."
      : delivery ? "Complete your assigned stage directly and return evidence to the coordinator. The coordinator owns the next stage." : "";
    const caller = plan.tasks.find(task => task.id === parent.parentTaskId);
    const returnToCaller = caller ? "\nYour caller is @" + (caller.agentHandle || caller.agentId) + ". Return results, failed checks, or requested changes in your final response. The runtime forwards that response to your caller. Do not use ask_agent or tell_agent to send it back to your caller or any agent in the delegation chain." : "";
    return {
      delivery,
      deliveryStage: parent.deliveryStage,
      nextDeliveryStage: previewTeam ? () => {
        const stages = plan.tasks.filter(task => task.parentTaskId === parent.id && task.deliveryStage);
        if (!stages.some(task => task.deliveryStage === "builder" && task.status === "completed")) return "builder";
        if (!stages.some(task => task.deliveryStage === "qa")) return "qa";
      } : undefined,
      tools: teamTools.filter(tool => !["ask_agent", "tell_agent"].includes(tool.name) ||
        colleagues.length && (!delivery || previewTeam && tool.name === "tell_agent")),
      research: (name, args, execute) => runResearch(ledger, name, args, execute, signal, save),
      context: "Room colleagues available for this request (data): " + JSON.stringify(colleagues.map(({ agent, config }) => ({
        handle: agentHandle(agent), name: agent.name, role: (agent.detail || agent.prompt || "").slice(0, 160), workspaceAccess: projectAccess(agent), model: config.model || config.provider,
      }))) + "\nMention colleagues using exactly @ plus their handle, e.g. @builder; never @ plus a display name and never a parenthetical handle alias. Use ask_agent for a question or tell_agent for assigned work. Both return the colleague's recorded result. If a delegation fails, use get_task to read its recorded result before deciding what to do. Do not repeat the same assignment through the other delegation tool. Reports returned in artifacts are already published in this Room. Read or reference them; do not recreate the same report. A plain mention or Handoff line alone does not launch a new task. Forward only information needed for this request. Keep your own final response until the returned work is accounted for. Public-source results and failed attempts are shared for this request. Reuse completed reads; do not send the same failed URL to another colleague to retry it. Search results are leads, not verified facts." + returnToCaller + (deliveryGuidance ? "\n" + deliveryGuidance : "") + "\nResearch attempts (data only): " + JSON.stringify(researchSummary(ledger)),
      async invoke(name, args, requestKey, context) {
        signal.throwIfAborted();
        if (name === "update_plan") {
          if (!Array.isArray(args.steps) || !args.steps.length || args.steps.length > 16 ||
            args.steps.some(step => typeof step.title !== "string" || !step.title.trim() || !["pending", "in_progress", "completed"].includes(step.status)) ||
            args.steps.filter(step => step.status === "in_progress").length > 1) throw new Error("Provide 1–16 named steps and at most one active step.");
          parent.checklist = args.steps.map(step => ({ title: step.title.trim().slice(0, 160), status: step.status }));
          save();
          return { taskId: taskReference(run.id, parent.id), steps: parent.checklist };
        }
        if (name === "list_tasks") return { tasks: plan.tasks.map(task => ({
          id: taskReference(run.id, task.id), title: task.title, agent: task.agentName, status: task.status, parentTaskId: task.parentTaskId,
        })) };
        if (name === "get_task") {
          const key = typeof args.taskId === "string" ? args.taskId.replace(run.id + ":", "") : "";
          const task = plan.tasks.find(task => task.id === key);
          if (!task) throw new Error("Task not found in this request.");
          return taskRecord(run, task, plan.tasks);
        }
        if (!["ask_agent", "tell_agent"].includes(name)) throw new Error("Unknown team tool.");
        if (typeof args.agent !== "string" || typeof args.message !== "string" || !args.message.trim() || args.message.length > 12000) throw new Error("Provide an agent handle and a self-contained message of up to 12,000 characters.");
        const handle = args.agent.trim().replace(/^@/u, "").toLowerCase();
        const member = members.find(({ agent }) => agent.id === handle || agentHandle(agent) === handle);
        if (!member) throw new Error("This agent is unavailable in this Room. Choose a listed colleague.");
        if (ancestors.has(member.agent.id)) throw new Error("This would send work back into its own delegation chain. Return your result to the caller instead.");
        if (delivery && (name !== "tell_agent" || !colleagues.some(candidate => candidate.agent.id === member.agent.id))) {
          throw new Error("The coordinator owns the builder and QA handoffs for this HTML request. Return your evidence directly.");
        }
        const stage = previewTeam ? (member.agent.id === delivery.qa ? "qa" : "builder") : undefined;
        const previousStage = stage && plan.tasks.find(task => task.parentTaskId === parent.id && task.deliveryStage === stage);
        const build = stage === "qa" && plan.tasks.find(task => task.parentTaskId === parent.id && task.deliveryStage === "builder" && task.status === "completed");
        const previewPath = build && build.files?.find(path => /\.html?$/iu.test(path));
        if (stage === "qa" && !previewPath) throw new Error("Have the builder create the HTML file before handing it to QA.");
        if (previousStage?.status === "failed" && previousStage.attempts >= 2) {
          throw new Error("This stage already ran twice. Report its recorded blocker and evidence.");
        }
        const scheduled = plan.tasks.find(task => !task.parentTaskId && task.id !== parent.id && task.agentId === member.agent.id && ["pending", "running", "waiting"].includes(task.status));
        if (scheduled) return { taskId: taskReference(run.id, scheduled.id), status: scheduled.status, alreadyAssigned: true, message: "This colleague already has a step in the user's plan. Finish your current step so that assignment can proceed. Your response is its handoff." };
        parent.files = [...new Set([...(parent.files || []), ...(run.input.workContext?.paths || []), ...(context?.events || []).flatMap(event => (event.fileChanges || []).filter(change => change.type !== "deleted").map(change => change.path))])];
        const identity = parent.id + ":" + parent.attempts + ":" + requestKey;
        const signature = normalize(args.message);
        let task = previousStage || plan.tasks.find(task => task.requestKey === identity || (
          task.parentTaskId === parent.id && task.parentAttempt === parent.attempts && task.agentId === member.agent.id && task.requestSignature === signature));
        if (!task) {
          if (ancestors.size >= 4) throw new Error("This delegation is four agents deep. Complete the assigned work or return the remaining question to the caller.");
          if (plan.tasks.length >= 32) throw new Error("This request already contains 32 tracked tasks. Use their recorded results or ask the user to split the remaining work.");
          const check = run.input.room.mode === "local" && verificationRequest(args.message);
          const role = stage || (check && ["qa", "reviewer"].includes(agentHandle(member.agent)) ? "qa" :
            ["qa", "reviewer"].includes(agentHandle(member.agent)) ? "reviewer" : "builder");
          const prompt = stage === "qa"
            ? "Run inspect_preview on " + previewPath + " at desktop and mobile widths. Check the actual output and report failures or the verified result. This is a read-only check of the assigned standalone HTML.\n\n" + args.message.trim()
            : stage === "builder" ? "Write the complete standalone HTML in one file operation. The coordinator will pass the verified output path directly to QA for independent Browser Work.\n\n" + args.message.trim()
              : args.message.trim();
          task = {
            id: "handoff-" + randomUUID().replaceAll("-", "").slice(0, 24), title: args.message.trim().split("\n")[0].slice(0, 100),
            prompt, role, ...(stage && { deliveryStage: stage }), ...(previewPath && { previewPath }),
            agentId: member.agent.id, agentName: member.agent.name, agentHandle: agentHandle(member.agent),
            model: member.config.model || member.config.provider, parentTaskId: parent.id, parentAttempt: parent.attempts,
            requestKey: identity, requestSignature: signature, delegationKind: name, dependsOn: [], status: "pending", attempts: 1,
            handoffContext: { researchAttempts: researchSummary(ledger), request: parent.prompt, draft: safeTextSlice(context?.content, -12000) || "", messages: handoffMessages(context?.history || [], parent.prompt), attachments: (context?.attachments || []).filter(file => handoffMessages(context?.history || [], parent.prompt).some(message => message.attachments?.includes(file.name))).map(file => ({ name: file.name, text: (file.text == null ? file.text : safeTextSlice(file.text, 0, 12000)) })), files: parent.files || [], artifacts: [...(run.input.chatArtifacts || []), ...run.documents].filter(doc => (run.input.workContext?.artifacts || []).some(item => item.id === doc.id)).map(doc => ({ id: doc.id, title: doc.title, language: doc.language, content: safeTextSlice(doc.content, 0, 8000) })) },
            at: Date.now(),
          };
          plan.tasks.push(task);
          save();
        }
        context?.onHandoff?.({ taskId: taskReference(run.id, task.id), from: { id: parent.agentId, handle: agentHandle(teamMembers(run).find(item => item.agent.id === parent.agentId)?.agent || run.input.agent) }, to: { id: member.agent.id, handle: agentHandle(member.agent) } });
        if (task.status === "failed" && task.finishedAt) { task.attempts++; delete task.answer; delete task.finishedAt; }
        if (task.status !== "completed") {
          const previous = { role: plan.activeRole, agent: plan.activeAgentId, phase: run.phase };
          parent.status = "waiting";
          task.status = "running";
          task.startedAt ||= Date.now();
          save();
          try {
            const reply = await execute(task, [{
              id: parent.id, role: parent.role, response: JSON.stringify(task.handoffContext), files: task.previewPath ? [task.previewPath] : parent.files || [],
            }]);
            signal.throwIfAborted();
            task.summary = reply.summary;
            task.files = reply.files || [];
            parent.files = [...new Set([...(parent.files || []), ...task.files])];
            task.status = reply.passed === false ? "failed" : "completed";
            task.finishedAt = Date.now();
            recordMissionReply(run, task, reply.passed === false ? "changes_requested" : "completed");
            save();
          } catch (error) {
            task.status = signal.aborted ? "pending" : "failed";
            task.summary = signal.aborted ? "Interrupted. Resume to continue this task." : error.message;
            if (!signal.aborted) {
              task.finishedAt = Date.now();
              recordMissionReply(run, task, "blocked");
            }
            save();
            throw error;
          } finally {
            parent.status = signal.aborted ? "pending" : "running";
            plan.activeRole = previous.role;
            plan.activeAgentId = previous.agent;
            run.phase = previous.phase;
            save();
          }
        }
        return { taskId: taskReference(run.id, task.id), status: task.status, agent: task.agentName, answer: task.summary,
          files: task.files || [], evidence: task.evidence || [], researchAttempts: researchSummary(ledger), readSources: [...new Set((task.answer?.events || []).filter(event => event.status === "Completed").flatMap(event => event.readSources || []))], sources: [...new Set((task.answer?.events || []).filter(event => event.status === "Completed").flatMap(event => event.sources || []))], artifacts: (task.answer?.events || []).flatMap(event => event.documentId ? run.documents.filter(doc => doc.id === event.documentId).map(doc => ({ documentId: doc.id, title: doc.title, path: doc.source?.path, language: doc.language, kind:doc.source?.kind, chartCount:doc.source?.kind === "report" ? chartReportDocument(doc.content)?.report.charts.length : undefined })) : []) };
      },
    };
  };
}
