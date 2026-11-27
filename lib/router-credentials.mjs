import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const connectionId = id => typeof id === "string" && (id === "workspace-default" || uuid.test(id));
const prefix = "prism-router:";
const noKey = () => new Error("Reconnect OpenRouter in Models.");
const directory = () => process.env.PRISM_ROUTER_CREDENTIALS || path.join(process.env.LOCALAPPDATA || homedir(), "Prism Agent Studio", "openrouter-credentials");
export const supportsSavedRouterAuth = process.platform === "win32";
export const isRouterReference = key => typeof key === "string" && key.startsWith(prefix);

function credentialPath(owner, id) {
  if (typeof owner !== "string" || !uuid.test(owner) || !connectionId(id)) throw new Error("Open OpenRouter from this Prism workspace.");
  return path.join(directory(), owner, id + ".dpapi");
}

function dpapi(input, protect, signal) {
  const executable = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const operation = protect ? "Protect" : "Unprotect";
  const script = "$ErrorActionPreference = 'Stop'\nAdd-Type -AssemblyName System.Security\n" +
    "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())\n" +
    "$result = [Security.Cryptography.ProtectedData]::" + operation + "($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)\n" +
    "[Console]::Write([Convert]::ToBase64String($result))";
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal: deadline });
    let output = "";
    const failure = () => reject(new Error("Windows could not " + (protect ? "save" : "restore") + " the OpenRouter credential."));
    child.once("error", failure);
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("ascii");
    child.stdout.on("data", data => {
      output += data;
      if (output.length > 24000) { child.kill(); failure(); }
    });
    child.once("close", code => {
      if (code !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(output)) failure();
      else resolve(Buffer.from(output, "base64"));
    });
    child.stdin.end(input.toString("base64"));
  });
}

export async function saveRouterCredential(owner, id, key, signal = new AbortController().signal) {
  if (!supportsSavedRouterAuth || typeof key !== "string" || !/^sk-or-[\w-]{5,1018}$/.test(key)) throw new Error("OpenRouter did not provide a valid credential.");
  const target = credentialPath(owner, id);
  const encrypted = await dpapi(Buffer.from(JSON.stringify({ owner, id, key }), "utf8"), true, signal);
  signal.throwIfAborted();
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const temp = target + "." + randomUUID() + ".tmp";
  try {
    const handle = await open(temp, "wx", 0o600);
    try { await handle.writeFile(encrypted); await handle.sync(); }
    finally { await handle.close(); }
    signal.throwIfAborted();
    await rename(temp, target);
  } finally { await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; }); }
  return prefix + owner + ":" + id;
}

export async function routerCredentialAction(body) {
  if (!supportsSavedRouterAuth) return { keys: {} };
  if (body.operation === "remove") {
    await unlink(credentialPath(body.owner, body.id)).catch(error => { if (error.code !== "ENOENT") throw error; });
    return {};
  }
  if (body.operation !== "load" || !Array.isArray(body.ids)) throw new Error("Choose a saved OpenRouter action.");
  const ids = [...new Set(body.ids.filter(connectionId))].slice(0, 100);
  const entries = await Promise.all(ids.map(async id => {
    const target = credentialPath(body.owner, id);
    const file = await stat(target).catch(error => { if (error.code !== "ENOENT") throw error; });
    return file?.isFile() ? [id, prefix + body.owner + ":" + id] : null;
  }));
  return { keys: Object.fromEntries(entries.filter(Boolean)) };
}

export async function resolveRouterReference(reference, local, signal) {
  if (!isRouterReference(reference)) return reference;
  if (!local || !supportsSavedRouterAuth) throw noKey();
  const [owner, id, extra] = reference.slice(prefix.length).split(":");
  if (extra !== undefined) throw noKey();
  try {
    const target = credentialPath(owner, id);
    const encrypted = await readFile(target);
    if (encrypted.length <= 16 || encrypted.length > 8192) throw noKey();
    const value = JSON.parse((await dpapi(encrypted, false, signal)).toString("utf8"));
    if (value.owner !== owner || value.id !== id || typeof value.key !== "string" || !/^sk-or-[\w-]{5,1018}$/.test(value.key)) throw noKey();
    return value.key;
  } catch {
    signal.throwIfAborted();
    throw noKey();
  }
}

