const oneMillion = 1_048_576;

export function contextWindowValue(value) {
  return Number.isSafeInteger(value) && value >= 1024 && value <= 16_777_216 ? value : null;
}

export function contextModelMetadata(config, value) {
  const window = contextWindowValue(value);
  return window ? { window, model: config.model, provider: config.provider, url: (config.url || "").replace(/\/+$/, "") } : undefined;
}

export function contextProfile(config = {}) {
  const id = typeof config.model === "string" ? config.model.trim().toLowerCase().split("/").at(-1) : "";
  const known = /^(?:deepseek-(?:flash(?=$|[: -])|v4(?=[.:-]|$))|hy[ -]?4(?:[ -]?flash)?(?=[. :-]|$)|glm[ -]?5\.[34](?=[. :-]|$))/u.test(id);
  const measured = config.contextMetadata;
  const reported = measured && measured.model === config.model && measured.provider === config.provider
    && measured.url === (config.url || "").replace(/\/+$/, "") ? contextWindowValue(measured.window) : null;
  const requested = contextWindowValue(config.contextWindowOverride);
  const window = reported && requested ? Math.min(reported, requested) : reported || requested || (known ? oneMillion : null);
  const source = window === null ? null : reported === window ? "Provider" : requested === window ? "Connection setting" : "Model default";
  if (!window) return { window, source, historyBudget: 20_000, inputBudget: 32_000, expanded: false };
  const outputReserve = Math.max(512, Math.min(32_768, Math.floor(window * .15)));
  const inputBudget = window - outputReserve;
  return { window, source, inputBudget, historyBudget: Math.max(512, Math.floor(inputBudget * .92)), expanded: inputBudget > 64_000 };
}

export function limitHistoryPayload(rows, maxBytes = 5_000_000) {
  const encoder = new TextEncoder();
  let used = 0;
  let index = rows.length;
  while (index > 0) {
    const size = encoder.encode(JSON.stringify(rows[index - 1])).byteLength + 1;
    if (index < rows.length && used + size > maxBytes) break;
    used += size;
    index--;
  }
  return rows.slice(index);
}
