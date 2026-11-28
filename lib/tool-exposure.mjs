// Direct calls are the default. Discovery is a fallback for catalogues larger than a provider's limit.
// When all permitted tools fit inside the provider's tool limit, keep the base prefix order immutable
// and append newly discovered tools at the end so provider KV prompt caches stay warm across turns.
export function directToolMenu(tools, discovered = [], discoveryCount = 0, limit = 64, keepDirectory = false) {
  const direct = tools.filter(tool => !tool.directoryTool);
  const directory = tools.filter(tool => tool.directoryTool);
  const promotedSet = new Set(discovered);
  const promoted = [...promotedSet].map(name => direct.find(tool => tool.name === name)).filter(Boolean);
  const base = direct.filter(tool => !promotedSet.has(tool.name));
  const fits = direct.length + (keepDirectory ? directory.length : 0) <= limit;
  if (!keepDirectory && (direct.length <= limit || discoveryCount >= 2)) {
    const ordered = fits ? [...base, ...promoted] : [...promoted, ...base];
    return ordered.slice(0, limit);
  }
  if (fits) {
    // Keep [...base, ...directory] as an immutable prefix and append discovered MCP tools at the tail.
    return [...base, ...directory, ...promoted];
  }
  const ordered = [...promoted, ...base];
  return [...ordered.slice(0, limit - directory.length), ...directory];
}
