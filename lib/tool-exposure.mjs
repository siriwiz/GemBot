// Direct calls are the default. Discovery is a fallback for catalogues larger than a provider's limit.
export function directToolMenu(tools, discovered = [], discoveryCount = 0, limit = 64, keepDirectory = false) {
  const direct = tools.filter(tool => !tool.directoryTool);
  const promoted = [...new Set(discovered)].map(name => direct.find(tool => tool.name === name)).filter(Boolean);
  const ordered = [...promoted, ...direct.filter(tool => !promoted.includes(tool))];
  if (!keepDirectory && (ordered.length <= limit || discoveryCount >= 2)) return ordered.slice(0, limit);
  const directory = tools.filter(tool => tool.directoryTool);
  return [...ordered.slice(0, limit - directory.length), ...directory];
}
