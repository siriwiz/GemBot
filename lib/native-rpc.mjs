import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { stat } from "node:fs/promises";
import path from "node:path";
import { nativeSetup } from "./native-provider-config.mjs";

export const clientInfo = { name: "prism_agent_studio", title: "Prism Agent Studio", version: "3.2.6" };

const binaryCache = new Map();
const cli = {
  chatgpt: ["codex", "PRISM_CODEX_PATH"],
  "claude-code": ["claude", "PRISM_CLAUDE_CODE_PATH"],
  antigravity: ["agy", "PRISM_ANTIGRAVITY_PATH"],
  "grok-build": ["grok", "GEMBOT_GROK_PATH"],
  copilot: ["copilot", "GEMBOT_COPILOT_PATH"],
};

export async function executable(provider) {
  const [name, overrideKey] = cli[provider];
  const override = process.env[overrideKey];
  const cacheKey = provider + "::" + (override || "");
  const cached = binaryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.bin;
  const windows = process.platform === "win32";
  const executableName = name + (windows ? ".exe" : "");
  const envPath = process.env.PATH || process.env.Path || "";
  const home = process.env.USERPROFILE || process.env.HOME;
  const appData = process.env.APPDATA;
  const localData = process.env.LOCALAPPDATA;
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const npmCodex = windows && appData && provider === "chatgpt" && path.join(appData, "npm", "node_modules", "@openai", "codex", "node_modules", "@openai", "codex-win32-" + arch, "vendor", (arch === "arm64" ? "aarch64" : "x86_64") + "-pc-windows-msvc", "bin", executableName);
  const search = [override, npmCodex,
    provider === "grok-build" && process.env.GROK_BIN_DIR && path.join(process.env.GROK_BIN_DIR, executableName),
    provider === "grok-build" && home && path.join(home, ".grok", "bin", executableName),
    windows && localData && provider === "copilot" && path.join(localData, "GitHubCopilotCLI", executableName),
    windows && localData && provider === "antigravity" && path.join(localData, "agy", "bin", executableName),
    ...envPath.split(path.delimiter).map(dir => path.isAbsolute(dir) && path.join(dir, executableName)),
    home && path.join(home, ".local", "bin", executableName),
    home && path.join(home, ".antigravity", "bin", executableName)];
  for (const target of search) {
    if (!target || !path.isAbsolute(target)) continue;
    if (await stat(target).then(file => file.isFile(), () => false)) {
      binaryCache.set(cacheKey, { bin: target, expiresAt: Date.now() + 60_000 });
      return target;
    }
  }
  throw Object.assign(new Error("Install " + nativeSetup[provider].runtime + " on this computer, then check again."), { code: "missing_runtime" });
}

export function runtimeEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:OPENAI_API_KEY|OPENAI_BASE_URL|CODEX_API_KEY|CODEX_THREAD_ID|CODEX_SESSION_ID|CODEX_SANDBOX|CODEX_MANAGED_BY_NPM|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_CLOUD_ACCESS_TOKEN|PRISM_.*)$/i.test(key)));
}

export class NativeRpc {
  pending = new Map();
  id = 0;
  ended = false;

  constructor({ bin, args, cwd, acp, signal, onEvent, onClose, onOutput, rejectPermissions = false, onNativeRequest, env = runtimeEnv() }) {
    signal?.throwIfAborted();
    this.acp = acp;
    this.signal = signal;
    this.eventHandler = onEvent;
    this.child = spawn(bin, args, { cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    this.abort = () => this.close();
    this.child.stdin.on("error", () => {});
    this.child.stderr.on("data", chunk => onOutput?.(chunk));
    this.child.on("error", () => this.close(new Error("The provider runtime could not start. Check its installation.")));
    this.child.on("exit", () => this.close(new Error("The provider runtime closed the connection.")));
    this.lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.lines.on("line", line => {
      let msg;
      try { msg = JSON.parse(line); }
      catch { onOutput?.(line); return; }
      if (!msg || typeof msg !== "object") return;
      if (msg.method && msg.id !== undefined) {
        // Never grant filesystem, terminal or tool approvals from a native runtime.
        try { onNativeRequest?.(msg.method, msg.params); } catch {}
        const reject = rejectPermissions && msg.params?.options?.find(option => option.kind === "reject_once" || option.kind === "reject_always");
        this.send(msg.method === "session/request_permission"
          ? { id: msg.id, result: { outcome: reject ? { outcome: "selected", optionId: reject.optionId } : { outcome: "cancelled" } } }
          : { id: msg.id, error: { code: -32601, message: "Prism does not grant this runtime access." } });
      } else if (msg.method) {
        this.eventHandler?.(msg.method, msg.params);
      } else {
        const pending = this.pending.get(msg.id);
        if (!pending) return;
        this.pending.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.error) pending.reject(Object.assign(new Error("The provider rejected " + pending.method + "."), { rpc: msg.error }));
        else pending.resolve(msg.result);
      }
    });
    signal?.addEventListener("abort", this.abort, { once: true });
    if (signal?.aborted) this.close();
    this.onClose = onClose;
  }

  attachTurn(signal, onEvent) {
    this.signal?.removeEventListener("abort", this.abort);
    this.signal = signal;
    this.eventHandler = onEvent;
    signal?.addEventListener("abort", this.abort, { once: true });
    if (signal?.aborted) this.close();
  }

  detachTurn() {
    this.signal?.removeEventListener("abort", this.abort);
    this.signal = undefined;
    this.eventHandler = undefined;
  }

  send(message) {
    if (!this.ended && this.child.stdin.writable) this.child.stdin.write(JSON.stringify(this.acp ? { jsonrpc: "2.0", ...message } : message) + "\n");
  }

  call(method, params, timeout = 30000) {
    if (this.ended) return Promise.reject(new Error("The provider runtime has closed."));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("The provider did not respond to " + method + " in time."));
      }, timeout);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer, method });
      this.send({ id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  close(error = new Error("The provider connection ended.")) {
    if (this.ended) return;
    this.ended = true;
    this.signal?.removeEventListener("abort", this.abort);
    this.lines.close();
    this.child.stdin.destroy();
    this.child.kill();
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
    this.onClose?.(error);
  }
}
