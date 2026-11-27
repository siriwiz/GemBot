function objectArguments(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value);
  } catch { return false; }
}

export function toolCallAssembler(tools = [], onOutput = () => {}) {
  const prefixes = new Set();
  for (const tool of tools) {
    for (let length = 1; length <= tool.name.length; length++) prefixes.add(tool.name.slice(0, length));
  }
  const records = [];
  const byIndex = new Map();
  const byId = new Map();
  const byPosition = new Map();

  function mergeName(current, chunk) {
    const appended = current + chunk;
    // Prefer ordinary deltas whenever they can still form a declared tool name.
    if (prefixes.has(appended)) return appended;
    // Some gateways repeat full names or send cumulative/stale name snapshots.
    if (prefixes.has(chunk) && chunk.startsWith(current)) return chunk;
    if (prefixes.has(current) && current.startsWith(chunk)) return current;
    // Never repair an unknown name by guessing a different permitted operation.
    return appended;
  }

  function recordFor(item, position) {
    const indexed = Number.isInteger(item.index) && item.index >= 0;
    let record = indexed ? byIndex.get(item.index) : undefined;
    const identified = item.id ? byId.get(item.id) : undefined;
    if (!record && identified && (!indexed || identified.index === undefined || identified.index === item.index)) record = identified;
    if (!record && !indexed) {
      const previous = byPosition.get(position);
      if (previous && (!item.id || !previous.id || previous.id === item.id)) record = previous;
    }
    if (!record) {
      record = { id: "", name: "", deltas: "", cumulative: "", snapshot: undefined };
      records.push(record);
    }
    if (indexed) {
      byIndex.set(item.index, record);
      record.index = item.index;
    }
    if (item.id) {
      record.id ||= item.id;
      byId.set(item.id, record);
    }
    byPosition.set(position, record);
    return record;
  }

  return {
    push(items, { snapshot = false } = {}) {
      for (const [position, item] of items.entries()) {
        const record = recordFor(item, position);
        const name = typeof item.function?.name === "string" ? item.function.name : "";
        if (name) {
          const merged = mergeName(record.name, name);
          onOutput(merged.startsWith(record.name) ? merged.slice(record.name.length) : name);
          record.name = merged;
        }
        const value = item.function?.arguments;
        if (value == null) continue;
        const structured = typeof value === "object";
        const chunk = typeof value === "string" ? value : JSON.stringify(value);
        if (snapshot || structured) {
          record.snapshot = chunk;
          onOutput(chunk.startsWith(record.cumulative) ? chunk.slice(record.cumulative.length) : chunk);
          record.cumulative = chunk;
          continue;
        }
        // Keep the lossless delta buffer: repeated content fragments can be intentional.
        record.deltas += chunk;
        const cumulative = chunk.startsWith(record.cumulative) ? chunk : record.cumulative + chunk;
        onOutput(cumulative.startsWith(record.cumulative) ? cumulative.slice(record.cumulative.length) : chunk);
        record.cumulative = cumulative;
      }
    },
    get size() { return records.length; },
    calls() {
      const ids = new Set();
      return records.map(record => {
        const id = record.id && !ids.has(record.id) ? record.id : "call_" + crypto.randomUUID();
        ids.add(id);
        return {
          id,
          type: "function",
          function: {
            name: record.name,
            arguments: record.snapshot !== undefined ? record.snapshot
              : objectArguments(record.deltas) ? record.deltas
              : objectArguments(record.cumulative) ? record.cumulative : record.deltas,
          },
        };
      });
    },
  };
}
