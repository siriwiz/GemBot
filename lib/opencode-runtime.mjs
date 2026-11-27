import { spawn } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { runtimeEnv } from "./native-rpc.mjs";
const maxBodyBytes = 4_000_000;

export async function openCodeExecutable() {
  const appData = process.env.APPDATA;
  const localData = process.env.LOCALAPPDATA;
  const candidates = [process.env.PRISM_OPENCODE_PATH];
  if (appData) {
    const directory = path.join(appData, "ai.opencode.desktop", "cli");
    const versions = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const version of versions.filter(item => item.isDirectory() && /^\d+\.\d+\.\d+-(?:x64|arm64)$/.test(item.name) && item.name.endsWith("-"+(process.arch === "arm64" ? "arm64" : "x64"))).sort((a,b) => b.name.localeCompare(a.name, undefined, {numeric:true}))) {
      candidates.push(path.join(directory, version.name, "opencode-cli.exe"));
    }
  }
  if (localData) candidates.push(path.join(localData, "Programs", "ai.opencode.desktop", "resources", "opencode-cli.exe"));
  for (const directory of (process.env.PATH || process.env.Path || "").split(path.delimiter)) {
    if (path.isAbsolute(directory)) candidates.push(path.join(directory, process.platform === "win32" ? "opencode.exe" : "opencode"));
  }
  for (const candidate of candidates) {
    if (candidate && path.isAbsolute(candidate) && await stat(candidate).then(file => file.isFile(), () => false)) return candidate;
  }
  throw new Error("Open OpenCode Desktop 2.x on this computer, then connect again. The older OpenCode 1.x launcher cannot provide this model connection.");
}

export async function runOpenCodeCLI(args, signal) {
  const bin = await openCodeExecutable();
  signal?.throwIfAborted();
  const deadline = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(20_000)]);
  return new Promise((resolve, reject) => {
    const child = spawn(/* turbopackIgnore: true */ bin, ["api", ...args], { windowsHide: true, env: runtimeEnv(), stdio: ["ignore", "pipe", "pipe"], signal: deadline });
    let stdout = "", size = 0;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      size += Buffer.byteLength(chunk);
      if (size > maxBodyBytes) { child.kill();reject(new Error("OpenCode returned too much model metadata."));return; }
      stdout += chunk;
    });
    // CLI diagnostics may contain account details; never return them to a model/client.
    child.stderr.resume();
    child.once("error", () => reject(new Error(deadline.aborted ? "The OpenCode connection was cancelled or timed out." : "OpenCode Desktop could not start its API client.")));
    child.once("close", code => {
      if (code !== 0) { reject(new Error("OpenCode Desktop could not reach its server. Open the desktop app and reconnect in Models."));return; }
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error("OpenCode returned an unsupported API response. Update OpenCode Desktop 2.x and try again.")); }
    });
  });
}

