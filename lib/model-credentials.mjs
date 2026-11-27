import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = id => typeof id === "string" && (id === "workspace-default" || uuid.test(id));
const directory = () => process.env.PRISM_MODEL_CREDENTIALS || path.join(process.env.LOCALAPPDATA || homedir(), "Prism Agent Studio", "model-credentials");
const queues = new Map();

function targetPath(owner, id) {
  if (typeof owner !== "string" || !uuid.test(owner) || !validId(id)) throw new Error("Invalid model credential identity.");
  return path.join(directory(), owner, id + ".dpapi");
}

function binding(connection) {
  if (!connection || !validId(connection.id) || typeof connection.provider !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(connection.provider)) throw new Error("Invalid model connection.");
  const url = new URL(connection.url);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash || url.href.length > 2048) throw new Error("Invalid model endpoint.");
  return { id: connection.id, provider: connection.provider, url: url.href.replace(/\/+$/, "") };
}

// Only the script is passed as an argument. Credential bytes travel through stdin.
function dpapi(input, protect, signal) {
  if (process.platform !== "win32") throw new Error("Encrypted model credentials require Windows on this computer.");
  const script = "$ErrorActionPreference='Stop'\nAdd-Type -AssemblyName System.Security\n" +
    "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())\n" +
    "$result=[Security.Cryptography.ProtectedData]::" + (protect ? "Protect" : "Unprotect") + "($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)\n" +
    "[Console]::Write([Convert]::ToBase64String($result))";
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
    let output = "";
    const fail = () => reject(new Error("Windows could not " + (protect ? "save" : "restore") + " the model API key. Save it again in Models."));
    child.once("error", fail);
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("ascii");
    child.stdout.on("data", data => { output += data; if (output.length > 100000) { child.kill(); fail(); } });
    child.once("close", code => code === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(output) ? resolve(Buffer.from(output, "base64")) : fail());
    child.stdin.end(input.toString("base64"));
  });
}

async function serialized(target, operation) {
  const previous = queues.get(target) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  queues.set(target, current);
  try { return await current; }
  finally { if (queues.get(target) === current) queues.delete(target); }
}

export async function modelCredentialAction(body, signal = new AbortController().signal) {
  // Validate the owner even for empty loads; never accept caller-supplied paths.
  targetPath(body.owner, "workspace-default");
  if (body.operation === "remove") {
    const target = targetPath(body.owner, body.id);
    await serialized(target, () => unlink(target).catch(error => { if (error.code !== "ENOENT") throw error; }));
    return { removed: true };
  }
  if (body.operation === "save") {
    const connection = binding(body.connection);
    const target = targetPath(body.owner, connection.id);
    if (typeof body.key !== "string" || body.key.length > 16384 || /[\r\n\0]/.test(body.key)) throw new Error("Invalid model API key.");
    return serialized(target, async () => {
      if (!body.key) {
        await unlink(target).catch(error => { if (error.code !== "ENOENT") throw error; });
        return { stored: false };
      }
      const encrypted = await dpapi(Buffer.from(JSON.stringify({ owner: body.owner, ...connection, key: body.key })), true, signal);
      signal.throwIfAborted();
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      const temp = target + "." + randomUUID() + ".tmp";
      try {
        const handle = await open(temp, "wx", 0o600);
        try { await handle.writeFile(encrypted); await handle.sync(); } finally { await handle.close(); }
        signal.throwIfAborted();
        await rename(temp, target);
      } finally { await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; }); }
      return { stored: true };
    });
  }
  if (body.operation !== "load" || !Array.isArray(body.connections) || body.connections.length > 100) throw new Error("Invalid model credential operation.");
  const keys = {}, errors = [];
  // Keep DPAPI processes bounded when a profile has many connections.
  for (const value of body.connections) {
    const connection = binding(value);
    const target = targetPath(body.owner, connection.id);
    await serialized(target, async () => {
      try {
        const encrypted = await readFile(target).catch(error => { if (error.code !== "ENOENT") throw error; });
        if (!encrypted) return;
        if (encrypted.length < 16 || encrypted.length > 75000) throw new Error("Invalid encrypted credential.");
        const stored = JSON.parse((await dpapi(encrypted, false, signal)).toString("utf8"));
        if (stored.owner !== body.owner || stored.id !== connection.id || stored.provider !== connection.provider || stored.url !== connection.url) return;
        if (typeof stored.key !== "string" || !stored.key || stored.key.length > 16384) throw new Error("Invalid encrypted credential.");
        keys[connection.id] = stored.key;
      } catch {
        signal.throwIfAborted();
        errors.push(connection.id);
      }
    });
  }
  return { keys, errors };
}
