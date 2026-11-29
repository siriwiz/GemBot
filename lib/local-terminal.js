import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";
import { StringDecoder } from "node:string_decoder";
import { createTwoFilesPatch } from "diff";

const run = promisify(execFile);
const windows = process.platform === "win32";
const system32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const powershell = path.join(system32, "WindowsPowerShell", "v1.0", "powershell.exe");
const taskkill = path.join(system32, "taskkill.exe");
const outputDrainMs = 400;
const stopDeadlineMs = 2000;
const commandDeadlineMs = 120_000;
const envNames = new Set(["path", "systemroot", "windir", "comspec", "pathext", "temp", "tmp",
  "userprofile", "home", "appdata", "localappdata", "programfiles", "programfiles(x86)", "programdata"]);
const terminalEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => envNames.has(key.toLowerCase())));

export function executeProjectCommand(root, command, signal, finished, timeoutMs = commandDeadlineMs) {
  // Preserve the status of the last native program, including npm and test runners.
  const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n" +
    "$ErrorActionPreference = 'Stop'\n$ProgressPreference = 'SilentlyContinue'\n& {\n" + command +
    "\n}\n$success = $?\nif (!$success) { if ($LASTEXITCODE) { exit $LASTEXITCODE }; exit 1 }\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }\nexit 0";
  return executeProjectProcess(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-OutputFormat", "Text",
    "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], root, { ...terminalEnv(), PYTHONIOENCODING: "utf-8" }, signal, finished, timeoutMs);
}

export function executeNodeCheck(root, file, signal, finished) {
  const env = terminalEnv();
  if (process.versions.electron || process.env.ELECTRON_RUN_AS_NODE === "1") env.ELECTRON_RUN_AS_NODE = "1";
  return executeProjectProcess(process.execPath, ["--", file], root, env, signal, finished);
}

function executeProjectProcess(executable, args, root, env, signal, finished, timeoutMs) {
  signal.throwIfAborted();
  const encoder = new TextEncoder();
  let cancel;
  const stream = new ReadableStream({
    start(controller) {
      const child = spawn(executable, args, { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let total = 0;
      let settled = false;
      let cancelled = false;
      let truncated = false;
      let stopping = false;
      let drainTimer;
      let stopTimer;
      let commandTimer;
      let timedOut = false;
      const send = event => {
        if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      const channels = [[child.stdout, "stdout"], [child.stderr, "stderr"]].map(([source, channel]) => {
        const decoder = new StringDecoder("utf8");
        let ended = false;
        const write = text => {
          const remaining = 256_000 - total;
          if (text.length > remaining) truncated = true;
          if (remaining > 0 && text) {
            const part = text.slice(0, remaining);
            total += part.length;
            send({ type: channel, text: part });
          }
        };
        const flush = () => {
          if (ended) return;
          ended = true;
          write(decoder.end());
        };
        source.on("data", chunk => { if (!ended) write(decoder.write(chunk)); });
        source.once("end", flush);
        return { source, flush };
      });
      const complete = (code, exitSignal, incomplete = false, error) => {
        if (settled) return;
        settled = true;
        clearTimeout(drainTimer);
        clearTimeout(stopTimer);
        clearTimeout(commandTimer);
        signal.removeEventListener("abort", stop);
        for (const { source, flush } of channels) {
          flush();
          source.destroy();
        }
        finished();
        if (cancelled) return;
        if (error) send({ type: "error", error: error.message });
        else send({ type: "exit", code, signal: exitSignal, truncated: truncated || incomplete,
          ...(signal.aborted ? { stopped: true } : {}),
          ...(timedOut ? { timedOut: true, timeoutMs } : {}) });
        controller.close();
      };
      const stop = () => {
        if (settled || stopping) return;
        stopping = true;
        if (child.exitCode !== null || child.signalCode !== null) {
          complete(child.exitCode, child.signalCode, true);
          return;
        }
        stopTimer = setTimeout(() => {
          child.kill();
          complete(child.exitCode, child.signalCode, true);
        }, stopDeadlineMs);
        if (!child.pid) return;
        if (!windows) { child.kill(); return; }
        const killer = spawn(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        killer.once("error", () => child.kill());
        killer.once("exit", code => { if (code !== 0 && child.exitCode === null && child.signalCode === null) child.kill(); });
      };
      if (timeoutMs) commandTimer = setTimeout(() => {
        if (settled || stopping || child.exitCode !== null || child.signalCode !== null) return;
        timedOut = true;
        stop();
      }, timeoutMs);
      cancel = () => { cancelled = true; stop(); };
      signal.addEventListener("abort", stop, { once: true });
      child.once("error", error => complete(null, null, false, error));
      child.once("exit", (code, exitSignal) => {
        // A background child can inherit stdout and stderr and hold them open after PowerShell exits.
        if (!settled) drainTimer = setTimeout(() => complete(code, exitSignal, true), outputDrainMs);
      });
      child.once("close", (code, exitSignal) => complete(code, exitSignal));
      if (signal.aborted) stop();
    },
    cancel() { cancel?.(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}

async function gitExecutable() {
  const name = windows ? "git.exe" : "git";
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    if (!path.isAbsolute(directory)) continue;
    const candidate = path.join(directory, name);
    if ((await stat(candidate).catch(() => null))?.isFile()) return candidate;
  }
  throw new Error("Install Git or add it to Prism’s PATH to use Git diff.");
}

export async function projectGitInfo(root, relative, count, signal, history) {
  const git = await gitExecutable();
  const args = ["--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-C", root];
  const options = { signal, windowsHide: true, env: { ...terminalEnv(), GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" }, maxBuffer: 1_000_000 };
  const { stdout: top } = await run(git, [...args, "rev-parse", "--show-toplevel"], options);
  if (path.relative(root, top.trim())) throw new Error("Link the Git worktree root.");
  const limit = Number.isInteger(count) ? Math.max(1, Math.min(35, count)) : 12;
  const command = history ? ["log", "-n", String(limit), "--format=%h%x09%aI%x09%s", ...(relative === "." ? [] : ["--", relative])]
    : ["status", "--porcelain=v1", "--branch", "--untracked-files=normal", "--ignore-submodules=all"];
  const { stdout } = await run(git, [...args, ...command], options);
  return { output: stdout.slice(0, 12000), truncated: stdout.length > 12000 };
}

export async function projectGitDiff(root, relative, readWorkingFile, signal) {
  const git = await gitExecutable();
  const args = ["--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-C", root];
  const options = { signal, windowsHide: true, env: { ...terminalEnv(), GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" }, maxBuffer: 2_000_000 };
  let repo;
  try { repo = (await run(git, [...args, "rev-parse", "--show-toplevel"], options)).stdout.trim(); }
  catch (error) {
    signal.throwIfAborted();
    throw new Error("The linked folder is not a Git worktree.", { cause: error });
  }
  if (path.relative(root, repo)) throw new Error("Link the Git worktree root to inspect its diff.");
  // Read Git object bytes and compare in-process. Git's worktree diff can run
  // clean filters configured by the repository, so it is unsuitable for a read tool.
  const treeArgs = relative === "." ? [] : ["--", relative];
  const { stdout: tree } = await run(git, [...args, "ls-tree", "-r", "-z", "HEAD", ...treeArgs], options);
  const head = new Map(tree.split("\0").flatMap(entry => {
    const match = /^100(?:644|755) blob ([a-f\d]+)\t([\s\S]+)$/.exec(entry);
    return match ? [[match[2], match[1]]] : [];
  }));
  const { stdout: indexed } = await run(git, [...args, "ls-files", "-z", "--cached", ...treeArgs], options);
  const files = [...new Set([...head.keys(), ...indexed.split("\0").filter(Boolean)])];
  let diff = "";
  let omitted = 0;
  const scanLimit = 250;
  for (const file of files.slice(0, scanLimit)) {
    signal.throwIfAborted();
    try {
      const current = await readWorkingFile(file);
      const object = head.get(file);
      if (current === null && !object) continue;
      const before = object ? (await run(git, [...args, "cat-file", "blob", object], options)).stdout : "";
      if (before.includes("\0") || before.includes("\uFFFD") || before.length > 180000) { omitted++; continue; }
      if (before === current) continue;
      const patch = createTwoFilesPatch(object ? file : "/dev/null", current === null ? "/dev/null" : file, before, current || "", "", "",
        { stripTrailingCr: true, maxEditLength: 2000 });
      if (!patch) { omitted++; continue; }
      if (patch.includes("\n@@ ") || !object || current === null) diff += patch;
      if (diff.length > 64000) return { diff: diff.slice(0, 64000), truncated: true, omitted };
    } catch {
      signal.throwIfAborted();
      omitted++;
    }
  }
  return { diff, omitted: omitted + Math.max(0, files.length - scanLimit) };
}
