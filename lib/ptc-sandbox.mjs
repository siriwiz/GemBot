import vm from "node:vm";
import { parse } from "acorn";

const BLOCKED_IDENTIFIERS = new Set([
  "process",
  "require",
  "global",
  "globalThis",
  "Function",
  "AsyncFunction",
  "GeneratorFunction",
  "eval",
  "WebAssembly",
  "Proxy",
  "Reflect",
  "Atomics",
  "SharedArrayBuffer",
  "Buffer",
  "setImmediate",
  "setInterval",
  "setTimeout",
  "fetch",
  "XMLHttpRequest",
  "Worker",
]);

const BLOCKED_PROPERTIES = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
]);

function walkAst(node, visit) {
  if (!node || typeof node !== "object") return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item.type === "string") walkAst(item, visit);
      }
    } else if (value && typeof value.type === "string") {
      walkAst(value, visit);
    }
  }
}

export function validatePtcScript(code) {
  if (typeof code !== "string" || !code.trim()) {
    throw Object.assign(new Error("Provide a non-empty JavaScript async body in `code`."), { code: "PRISM_TOOL_ARGUMENTS" });
  }
  if (code.length > 24_000) {
    throw Object.assign(new Error("PTC script must be 24 KB or smaller."), { code: "PRISM_TOOL_ARGUMENTS" });
  }
  const wrapped = `(async function __ptcRun(tools) {\n"use strict";\n${code}\n})`;
  let ast;
  try {
    ast = parse(wrapped, { ecmaVersion: "latest", sourceType: "script" });
  } catch (error) {
    throw Object.assign(new Error("PTC syntax error: " + error.message), { code: "PRISM_TOOL_ARGUMENTS" });
  }
  walkAst(ast, node => {
    if (node.type === "ImportExpression" || node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") {
      throw new Error("Dynamic or static module imports are disallowed inside PTC scripts. Use the provided `tools` SDK.");
    }
    if (node.type === "WithStatement" || node.type === "DebuggerStatement") {
      throw new Error("Unsupported statement in PTC script.");
    }
    if (node.type === "Identifier" && BLOCKED_IDENTIFIERS.has(node.name)) {
      throw new Error(`Identifier '${node.name}' is restricted inside the PTC sandbox.`);
    }
    if (node.type === "MemberExpression") {
      if (!node.computed && node.property?.type === "Identifier" && BLOCKED_PROPERTIES.has(node.property.name)) {
        throw new Error(`Property '${node.property.name}' access is restricted inside the PTC sandbox.`);
      }
      if (node.computed && node.property?.type === "Literal" && BLOCKED_PROPERTIES.has(String(node.property.value))) {
        throw new Error(`Property '${node.property.value}' access is restricted inside the PTC sandbox.`);
      }
    }
  });
  return wrapped;
}

function enrichReadResult(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.lines)) return data;
  const text = data.lines.map(entry => entry.text).join("\n");
  return { ...data, text };
}

export async function executePtcScript({ code, timeoutMs = 6000, maxOps = 48, maxOutputChars = 32_000, host, signal }) {
  const wrapped = validatePtcScript(code);
  const clampedTimeout = Math.min(10_000, Math.max(500, Number.isInteger(timeoutMs) ? timeoutMs : 6000));
  const combinedSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(clampedTimeout)]) : AbortSignal.timeout(clampedTimeout);
  combinedSignal.throwIfAborted();

  const started = performance.now();
  let opsCount = 0;
  const filesTouched = new Set();
  const logs = [];
  const trace = [];

  async function guardOp(name, detail, work) {
    combinedSignal.throwIfAborted();
    if (++opsCount > maxOps) {
      throw new Error(`PTC script exceeded maximum of ${maxOps} tool operations. Narrow your filter or return intermediate findings.`);
    }
    const opStart = performance.now();
    const out = await work(combinedSignal);
    trace.push({ op: name, detail: String(detail || "").slice(0, 120), ms: Math.round((performance.now() - opStart) * 10) / 10 });
    return out;
  }

  const sdk = Object.freeze({
    glob: (pattern, options = {}) =>
      guardOp("glob", pattern, sig => host.globFiles({ ...options, pattern }, sig)),
    listFiles: (dir = ".", options = {}) =>
      guardOp("listFiles", dir, sig => host.listFiles({ ...options, path: dir }, sig)),
    readFile: async (filePath, options = {}) => {
      filesTouched.add(String(filePath));
      const res = await guardOp("readFile", filePath, sig => host.readFile({ ...options, path: filePath }, sig));
      return enrichReadResult(res);
    },
    readFiles: async items => {
      if (!Array.isArray(items) || !items.length) return [];
      const specs = items.slice(0, 16).map(item => (typeof item === "string"
        ? { path: item }
        : { path: item.path, ...(item.start != null ? { start: item.start } : {}), ...(item.count != null ? { count: item.count } : {}) }));
      for (const spec of specs) if (spec?.path) filesTouched.add(String(spec.path));
      const batch = await guardOp("readFiles", `${specs.length} files`, sig => host.readFiles({ files: specs }, sig));
      return (batch.files || []).map(enrichReadResult);
    },
    grep: (query, options = {}) =>
      guardOp("grep", query, sig => host.searchFiles({ ...options, query }, sig)),
    findSymbol: (symbol, options = {}) =>
      guardOp("findSymbol", symbol, sig => host.findSymbol({ ...options, symbol }, sig)),
    gitStatus: (dir = ".") =>
      guardOp("gitStatus", dir, sig => host.gitStatus({ path: dir }, sig)),
    gitDiff: (dir = ".") =>
      guardOp("gitDiff", dir, sig => host.gitDiff({ path: dir }, sig)),
    log: (...values) => {
      if (logs.length >= 30) return;
      logs.push(values.map(v => (typeof v === "string" ? v : JSON.stringify(v))).join(" ").slice(0, 500));
    },
  });

  const sandbox = Object.create(null);
  Object.assign(sandbox, {
    Math,
    JSON,
    Date,
    RegExp,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    TypeError,
    RangeError,
    URIError,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    console: Object.freeze({
      log: (...args) => sdk.log(...args),
      info: (...args) => sdk.log(...args),
      warn: (...args) => sdk.log(...args),
      error: (...args) => sdk.log(...args),
    }),
  });

  const context = vm.createContext(sandbox, {
    name: "GemBotPtcSandbox",
    codeGeneration: { strings: false, wasm: false },
  });

  const script = new vm.Script(wrapped, { filename: "ptc-script.mjs" });
  const entryFn = script.runInContext(context, { timeout: Math.min(clampedTimeout, 2500) });

  let timeoutHandle;
  const raceTimeout = new Promise((_, reject) => {
    const onAbort = () => reject(combinedSignal.reason || new Error(`PTC script timed out after ${clampedTimeout}ms.`));
    if (combinedSignal.aborted) {
      onAbort();
      return;
    }
    combinedSignal.addEventListener("abort", onAbort, { once: true });
    timeoutHandle = () => combinedSignal.removeEventListener("abort", onAbort);
  });

  let rawResult;
  try {
    rawResult = await Promise.race([entryFn(sdk), raceTimeout]);
  } finally {
    timeoutHandle?.();
  }

  const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
  const serialized = JSON.stringify(rawResult === undefined ? null : rawResult) ?? "null";
  const truncated = serialized.length > maxOutputChars;
  return {
    result: truncated ? serialized.slice(0, maxOutputChars) : JSON.parse(serialized),
    ...(truncated ? { truncated: true } : {}),
    ptcStats: {
      opsCount,
      filesRead: filesTouched.size,
      elapsedMs,
      trace: trace.slice(0, 24),
    },
    ...(logs.length ? { logs } : {}),
  };
}
