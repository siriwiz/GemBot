import { verificationRequest } from "./verification-outcome.mjs";

const address = /(?:^[\t ]*(?:(?:[-*]|\d+[.)])[\t ]+)?(?:(?:ขอให้|ให้|ask|have)[\t ]+)?|(?:แล้ว(?:ให้|ส่งงานให้|ส่งต่อให้)?|จากนั้น(?:ให้)?|ต่อด้วย|ส่ง(?:งาน|ต่อ)?ให้|มอบหมายให้|เรียก|then(?:[ \t]+(?:ask|have))?|hand(?:[ \t]+it)?[ \t]+off[ \t]+to|send(?:[ \t]+it)?[ \t]+to|ask)[\t ]+)@([\p{L}\p{M}\p{N}_-]+)(?=$|[\s,:;：])/gimu;

function maskCode(text) {
  let fence;
  return text.split("\n").map(line => {
    const marker = /^\s*([~\x60]{3,})/u.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = undefined;
      return " ".repeat(line.length);
    }
    return fence ? " ".repeat(line.length) : line;
  }).join("\n");
}

export function roomAssignments(goal, participants, local) {
  const agents = new Map(participants.map(agent => [agent.handle, agent]));
  const source = maskCode(goal);
  const matches = [...source.matchAll(address)].filter(match => agents.has(match[1].toLowerCase()));
  if (new Set(matches.map(match => match[1].toLowerCase())).size < 2) return [];
  if (matches.length > 8) throw new Error("Address up to eight steps in a single team message.");
  const shared = goal.slice(0, matches[0].index).trim().slice(0, 1800);
  return matches.map((item, index) => {
    const member = agents.get(item[1].toLowerCase());
    const task = goal.slice(item.index + item[0].length, matches[index + 1]?.index).trim().replace(/^[:：,]\s*/u, "");
    const explicit = task || "Reply to the previous agent and carry out the requested handoff for your role.";
    const check = local && verificationRequest(explicit);
    const role = check && (["qa", "reviewer"].includes(member.handle) || index > 0) ? "qa" :
      ["reviewer", "qa"].includes(member.handle) ? "reviewer" : "builder";
    return { id: "turn-" + (index + 1), agentId: member.id, agentHandle: member.handle, title: member.name, role,
      prompt: [explicit, shared && "Shared request:\n" + shared].filter(Boolean).join("\n\n").slice(0, 4000),
      dependsOn: index ? ["turn-" + index] : [], status: "pending", attempts: 0 };
  });
}

export function handoffFor(text, handle) {
  if (!handle || typeof text !== "string") return undefined;
  const lines = text.split(/\r?\n/u);
  for (const line of lines.reverse()) {
    const item = /^\s*(?:handoff|ส่งต่อ|มอบหมาย)\s*:?\s+@([\p{L}\p{M}\p{N}_-]+)[\s:：-]+(.+)$/iu.exec(line);
    if (item?.[1].toLowerCase() === handle) return item[2].slice(0, 1000);
  }
}

