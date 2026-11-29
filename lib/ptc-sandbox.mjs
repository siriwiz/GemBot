import { spawn } from "node:child_process";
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
  "WebSocket",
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

function staticPropertyName(node, computed) {
  if (!node) return null;
  if (!computed && node.type === "Identifier") return node.name;
  if (node.type === "Literal") return String(node.value);
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis.map(q => q.value.cooked ?? q.value.raw).join("");
  }
  return null;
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
      const prop = staticPropertyName(node.property, node.computed);
      if (prop && BLOCKED_PROPERTIES.has(prop)) {
        throw new Error(`Property '${prop}' access is restricted inside the PTC sandbox.`);
      }
    }
    if (node.type === "ObjectPattern") {
      for (const propNode of node.properties || []) {
        if (propNode.type !== "Property") continue;
        const prop = staticPropertyName(propNode.key, propNode.computed);
        if (prop && BLOCKED_PROPERTIES.has(prop)) {
          throw new Error(`Property '${prop}' destructuring is restricted inside the PTC sandbox.`);
        }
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

function permissionFlag() {
  if (process.allowedNodeEnvironmentFlags?.has("--permission")) return "--permission";
  const [major, minor] = String(process.versions.node || "0.0").split(".").map(Number);
  return major > 22 || (major === 22 && minor >= 13) ? "--permission" : "--experimental-permission";
}

function toJsonSafe(value, ancestors = new Set(), depth = 0) {
  if (value === undefined) return undefined;
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "bigint") {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : value.toString();
  }
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (typeof value !== "object") return String(value);
  if (ancestors.has(value)) return "[Circular]";
  if (depth > 64) return "[MaxDepth]";
  const tag = Object.prototype.toString.call(value);
  if (tag === "[object Error]" || value instanceof Error) {
    return { name: String(value.name || "Error"), message: String(value.message || "") };
  }
  if (value instanceof Date || tag === "[object Date]") return value.toJSON();
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map(item => {
        const next = toJsonSafe(item, ancestors, depth + 1);
        return next === undefined ? null : next;
      });
    }
    if (tag === "[object Map]" || value instanceof Map) {
      const out = {};
      for (const [k, v] of value.entries()) {
        const next = toJsonSafe(v, ancestors, depth + 1);
        if (next !== undefined) out[String(k)] = next;
      }
      return out;
    }
    if (tag === "[object Set]" || value instanceof Set) {
      const out = [];
      for (const item of value.values()) {
        const next = toJsonSafe(item, ancestors, depth + 1);
        out.push(next === undefined ? null : next);
      }
      return out;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const next = toJsonSafe(v, ancestors, depth + 1);
      if (next !== undefined) out[k] = next;
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

function safeJsonStringify(value, maxChars = Infinity) {
  const safe = toJsonSafe(value);
  const text = JSON.stringify(safe === undefined ? null : safe) ?? "null";
  return Number.isFinite(maxChars) && text.length > maxChars ? text.slice(0, maxChars) : text;
}

// Inline worker executed inside a hardened child Node process:
// --disallow-code-generation-from-strings --permission (or --experimental-permission on Node <22.13) --no-addons --max-old-space-size=128
const CHILD_RUNNER = `
import vm from "node:vm";
import readline from "node:readline";

for (const k of ["fetch", "WebSocket", "XMLHttpRequest", "EventSource"]) {
  try { delete globalThis[k]; } catch {}
}

function toSafe(value, ancestors = new Set(), depth = 0) {
  if (value === undefined) return undefined;
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "bigint") {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : value.toString();
  }
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (typeof value !== "object") return String(value);
  if (ancestors.has(value)) return "[Circular]";
  if (depth > 64) return "[MaxDepth]";
  const tag = Object.prototype.toString.call(value);
  if (tag === "[object Error]" || value instanceof Error) {
    return { name: String(value.name || "Error"), message: String(value.message || "") };
  }
  if (tag === "[object Date]") return value.toJSON();
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map(item => {
        const next = toSafe(item, ancestors, depth + 1);
        return next === undefined ? null : next;
      });
    }
    if (tag === "[object Map]") {
      const out = {};
      for (const [k, v] of value.entries()) {
        const next = toSafe(v, ancestors, depth + 1);
        if (next !== undefined) out[String(k)] = next;
      }
      return out;
    }
    if (tag === "[object Set]") {
      const out = [];
      for (const item of value.values()) {
        const next = toSafe(item, ancestors, depth + 1);
        out.push(next === undefined ? null : next);
      }
      return out;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const next = toSafe(v, ancestors, depth + 1);
      if (next !== undefined) out[k] = next;
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

function safeSerialize(value) {
  const safe = toSafe(value);
  return JSON.stringify(safe === undefined ? null : safe) ?? "null";
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const pending = new Map();
const logs = [];
let nextId = 1;
let started = false;

function rpc(op, args) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    send({ type: "call", id, op, args });
  });
}

function recordLog(...values) {
  if (logs.length >= 30) return;
  const line = values.map(v => {
    if (typeof v === "string") return v;
    try { return safeSerialize(v); } catch { return String(v); }
  }).join(" ").slice(0, 500);
  logs.push(line);
}

rl.on("line", async line => {
  if (!line) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.type === "res") {
    const slot = pending.get(msg.id);
    if (!slot) return;
    pending.delete(msg.id);
    if (msg.ok) slot.resolve(msg.value);
    else slot.reject(new Error(msg.error || "PTC host tool failed."));
    return;
  }
  if (msg.type === "run" && !started) {
    started = true;
    try {
      const sdk = Object.freeze({
        glob: (pattern, options = {}) => rpc("glob", { pattern, options }),
        listFiles: (dir = ".", options = {}) => rpc("listFiles", { dir, options }),
        readFile: (filePath, options = {}) => rpc("readFile", { filePath, options }),
        readFiles: items => rpc("readFiles", { items }),
        readJson: filePath => rpc("readJson", { filePath }),
        grep: (query, options = {}) => rpc("grep", { query, options }),
        findSymbol: (symbol, options = {}) => rpc("findSymbol", { symbol, options }),
        gitStatus: (dir = ".") => rpc("gitStatus", { dir }),
        gitDiff: (dir = ".") => rpc("gitDiff", { dir }),
        codeOutline: filePath => rpc("codeOutline", { filePath }),
        checkDiagnostics: paths => rpc("checkDiagnostics", { paths }),
        queryData: (sqlOrArgs, paths) => rpc("queryData", typeof sqlOrArgs === "object" && sqlOrArgs !== null ? sqlOrArgs : { sql: sqlOrArgs, paths }),
        log: (...values) => recordLog(...values),
      });
      const sandbox = Object.create(null);
      sandbox.console = Object.freeze({
        log: (...args) => recordLog(...args),
        info: (...args) => recordLog(...args),
        warn: (...args) => recordLog(...args),
        error: (...args) => recordLog(...args),
      });
      const context = vm.createContext(sandbox, {
        name: "GemBotPtcSandbox",
        codeGeneration: { strings: false, wasm: false },
      });
      const script = new vm.Script(msg.wrapped, { filename: "ptc-script.mjs" });
      const entryFn = script.runInContext(context, { timeout: 2000 });
      const rawResult = await entryFn(sdk);
      const serialized = safeSerialize(rawResult);
      send({ type: "done", ok: true, serialized, logs });
      process.exit(0);
    } catch (error) {
      send({ type: "done", ok: false, error: error?.message || String(error), logs });
      process.exit(0);
    }
  }
});
`;

export async function executePtcScript({ code, timeoutMs = 6000, maxOps = 48, maxOutputChars = 32_000, host = {}, signal }) {
  const wrapped = validatePtcScript(code);
  const clampedTimeout = Math.min(10_000, Math.max(500, Number.isInteger(timeoutMs) ? timeoutMs : 6000));
  const combinedSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(clampedTimeout)]) : AbortSignal.timeout(clampedTimeout);
  combinedSignal.throwIfAborted();

  const started = performance.now();
  let opsCount = 0;
  const filesTouched = new Set();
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

  async function dispatchHostOp(op, args = {}) {
    switch (op) {
      case "glob": {
        if (typeof host.globFiles !== "function") throw new Error("glob is unavailable in this PTC host.");
        const opts = args.options && typeof args.options === "object" ? args.options : {};
        return guardOp("glob", args.pattern, sig => host.globFiles({ ...opts, pattern: args.pattern }, sig));
      }
      case "listFiles": {
        if (typeof host.listFiles !== "function") throw new Error("listFiles is unavailable in this PTC host.");
        const opts = args.options && typeof args.options === "object" ? args.options : {};
        return guardOp("listFiles", args.dir ?? ".", sig => host.listFiles({ ...opts, path: args.dir ?? "." }, sig));
      }
      case "readFile": {
        if (typeof host.readFile !== "function") throw new Error("readFile is unavailable in this PTC host.");
        const opts = args.options && typeof args.options === "object" ? args.options : {};
        filesTouched.add(String(args.filePath));
        const res = await guardOp("readFile", args.filePath, sig => host.readFile({ ...opts, path: args.filePath }, sig));
        return enrichReadResult(res);
      }
      case "readFiles": {
        if (typeof host.readFiles !== "function") throw new Error("readFiles is unavailable in this PTC host.");
        const items = args.items;
        if (!Array.isArray(items) || !items.length) return [];
        const specs = items.slice(0, 16).map(item => (typeof item === "string"
          ? { path: item }
          : { path: item?.path, ...(item?.start != null ? { start: item.start } : {}), ...(item?.count != null ? { count: item.count } : {}) }));
        for (const spec of specs) if (spec?.path) filesTouched.add(String(spec.path));
        const batch = await guardOp("readFiles", `${specs.length} files`, sig => host.readFiles({ files: specs }, sig));
        return (batch.files || []).map(enrichReadResult);
      }
      case "grep": {
        if (typeof host.searchFiles !== "function") throw new Error("grep is unavailable in this PTC host.");
        const opts = args.options && typeof args.options === "object" ? args.options : {};
        return guardOp("grep", args.query, sig => host.searchFiles({ ...opts, query: args.query }, sig));
      }
      case "findSymbol": {
        if (typeof host.findSymbol !== "function") throw new Error("findSymbol is unavailable in this PTC host.");
        const opts = args.options && typeof args.options === "object" ? args.options : {};
        return guardOp("findSymbol", args.symbol, sig => host.findSymbol({ ...opts, symbol: args.symbol }, sig));
      }
      case "gitStatus": {
        if (typeof host.gitStatus !== "function") throw new Error("gitStatus is unavailable in this PTC host.");
        return guardOp("gitStatus", args.dir ?? ".", sig => host.gitStatus({ path: args.dir ?? "." }, sig));
      }
      case "gitDiff": {
        if (typeof host.gitDiff !== "function") throw new Error("gitDiff is unavailable in this PTC host.");
        return guardOp("gitDiff", args.dir ?? ".", sig => host.gitDiff({ path: args.dir ?? "." }, sig));
      }
      case "readJson": {
        if (typeof host.readJson !== "function") throw new Error("readJson is unavailable in this PTC host.");
        filesTouched.add(String(args.filePath));
        return guardOp("readJson", args.filePath, sig => host.readJson({ path: args.filePath }, sig));
      }
      case "codeOutline": {
        if (typeof host.codeOutline !== "function") throw new Error("codeOutline is unavailable in this PTC host.");
        const path = typeof args.filePath === "string" ? args.filePath : args.filePath?.path;
        if (typeof path !== "string" || !path.trim()) throw new Error("Use tools.codeOutline(path) or tools.codeOutline({ path }) with a relative file path.");
        filesTouched.add(path);
        return guardOp("codeOutline", path, sig => host.codeOutline({ path }, sig));
      }
      case "checkDiagnostics": {
        if (typeof host.checkDiagnostics !== "function") throw new Error("checkDiagnostics is unavailable in this PTC host.");
        const paths = Array.isArray(args.paths) ? args.paths : args.paths?.paths;
        if (args.paths !== undefined && (!Array.isArray(paths) || paths.some(path => typeof path !== "string" || !path.trim()))) {
          throw new Error("Use tools.checkDiagnostics(paths) or tools.checkDiagnostics({ paths }) with an array of relative file paths. Omit the argument to check session edits.");
        }
        return guardOp("checkDiagnostics", paths ? `${paths.length} paths` : "session", sig => host.checkDiagnostics({ paths }, sig));
      }
      case "queryData": {
        if (typeof host.queryData !== "function") throw new Error("queryData is unavailable in this PTC host.");
        const sql = args.sql;
        const paths = Array.isArray(args.paths) ? args.paths : undefined;
        return guardOp("queryData", String(sql || "").slice(0, 80), sig => host.queryData({ sql, paths }, sig));
      }
      default:
        throw new Error("Unknown PTC SDK operation: " + op);
    }
  }

  const childEnv = { NODE_ENV: "production" };
  if (process.versions.electron || process.env.ELECTRON_RUN_AS_NODE) childEnv.ELECTRON_RUN_AS_NODE = "1";

  const child = spawn(
    process.execPath,
    [
      "--disallow-code-generation-from-strings",
      permissionFlag(),
      "--no-addons",
      "--no-warnings",
      "--max-old-space-size=128",
      "--input-type=module",
      "-e",
      CHILD_RUNNER,
    ],
    {
      env: childEnv,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    }
  );

  const maxIpcBytes = Math.max(256_000, maxOutputChars * 4);
  let stdoutBuffer = "";
  let totalStdoutBytes = 0;
  let stderrText = "";
  let settled = false;

  const outcome = await new Promise((resolve, reject) => {
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      combinedSignal.removeEventListener("abort", onAbort);
      try { child.kill("SIGKILL"); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    const onAbort = () => {
      const reason = combinedSignal.reason;
      finish(reason instanceof Error ? reason : new Error(`PTC script timed out after ${clampedTimeout}ms.`));
    };
    combinedSignal.addEventListener("abort", onAbort, { once: true });

    child.once("error", err => finish(err));
    child.stdin.on("error", () => {});

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", chunk => {
      if (stderrText.length < 4000) stderrText += chunk;
    });

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      if (settled) return;
      totalStdoutBytes += Buffer.byteLength(chunk, "utf8");
      if (totalStdoutBytes > maxIpcBytes) {
        finish(new Error("PTC script output exceeded maximum IPC limit."));
        return;
      }
      stdoutBuffer += chunk;
      let nl;
      while ((nl = stdoutBuffer.indexOf("\n")) !== -1) {
        const line = stdoutBuffer.slice(0, nl).trim();
        stdoutBuffer = stdoutBuffer.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.type === "call") {
          void dispatchHostOp(msg.op, msg.args).then(
            value => {
              if (!settled && !child.stdin.destroyed) {
                child.stdin.write(safeJsonStringify({ type: "res", id: msg.id, ok: true, value }) + "\n");
              }
            },
            err => {
              if (!settled && !child.stdin.destroyed) {
                child.stdin.write(safeJsonStringify({ type: "res", id: msg.id, ok: false, error: err?.message || String(err) }) + "\n");
              }
            }
          );
        } else if (msg.type === "done") {
          if (msg.ok) finish(null, { serialized: String(msg.serialized ?? "null"), logs: Array.isArray(msg.logs) ? msg.logs : [] });
          else finish(new Error(msg.error || "PTC script failed."));
          return;
        }
      }
    });

    child.once("close", (code, sig) => {
      if (settled) return;
      if (combinedSignal.aborted) {
        onAbort();
        return;
      }
      const detail = stderrText.trim().slice(0, 300);
      finish(new Error(detail || `PTC sandbox exited unexpectedly (${sig || "code " + code}).`));
    });

    child.stdin.write(JSON.stringify({ type: "run", wrapped }) + "\n");
  });

  const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
  const serialized = outcome.serialized || "null";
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
    ...(outcome.logs.length ? { logs: outcome.logs } : {}),
  };
}
