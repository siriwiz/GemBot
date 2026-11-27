export function agentHandle(agent) {
  return (agent.handle || agent.name).trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");
}

export function canonicalMentionText(text, agents) {
  const entries = [...agents.values()].filter(agent => agent.name && agentHandle(agent));
  const names = [...new Set(entries.map(agent => agent.name))].sort((a,b)=>b.length-a.length);
  for (const name of names) {
    const matches = entries.filter(agent => agent.name === name);
    if (matches.length !== 1) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp("(?<![\\p{L}\\p{N}_@])@" + escaped + "(?![\\p{L}\\p{N}_-])", "giu"), "@" + agentHandle(matches[0]));
  }
  return text;
}
