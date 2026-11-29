import { codeOutline, checkDiagnostics } from "./code-intelligence.mjs";
import { queryProjectData } from "./project-data.mjs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chooseProjectFolder } from "./folder-picker.mjs";
import { readDefaultSkillFolder, readProjectSkillFolder, readSkillFolder } from "./skill-folder.mjs";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, opendir, realpath, rename, rmdir, stat, unlink } from "node:fs/promises";
import { createTwoFilesPatch } from "diff";
import { createDraftPr, prDetails, pullRequestChecks } from "./project-github.js";
import { inspectPreview, previewSteps, previewUrl } from "./browser-work.js";
import { projectJobs, startProjectJob } from "./project-jobs.js";
import { canUseProjectTool, projectTools } from "./local-tool-catalog.js";
import { executeNodeCheck, executeProjectCommand, projectGitDiff, projectGitInfo } from "./local-terminal.js";
import { createReadWriteLock } from "./parallel-wave.mjs";
import { executePtcScript } from "./ptc-sandbox.mjs";

const execFileAsync = promisify(execFile);
const sessions = new Map();
const editing = new Set();
const rootCheckCache = new Map();
let ripgrepBinaryPromise;
const textLimit = 180_000;
const ignored = new Set([".git", ".next", "node_modules", ".venv", "__pycache__"]);
const protectedName = /^(?:\.env(?:\.|$)|\.npmrc$|\.netrc$|\.ssh$|\.aws$|id_(?:rsa|ed25519)(?:\.|$)|.*\.(?:pem|pfx|p12|key|kdbx)$)/i;
const deniedName = name => ignored.has(name.toLowerCase()) || protectedName.test(name) || /^\.prism-.*\.tmp$/i.test(name);
const reservedName = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const missing = error => error.code === "ENOENT";

async function hasGitMarker(folder) {
  for (let current = folder; ; current = path.dirname(current)) {
    const marker = await lstat(path.join(current, ".git")).catch(() => null);
    if (marker?.isFile() || marker?.isDirectory()) return true;
    if (path.dirname(current) === current) return false;
  }
}

async function directory(folder) {
  if (typeof folder !== "string" || !path.isAbsolute(folder) || (process.platform === "win32" && !/^[A-Za-z]:[/\\]/.test(folder))) {
    throw new Error("Enter the full path of a local project folder.");
  }
  const root = await realpath(folder);
  if (!(await lstat(root)).isDirectory()) throw new Error("Choose a project folder.");
  return root;
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

function projectParts(input) {
  if (typeof input !== "string" || !input || input.length > 1024) throw new Error("Enter a relative project path.");
  const parts = input === "." ? [] : input.split(/[/\\]/);
  if (parts.some(part => !part || part === "." || part === ".." || deniedName(part) || reservedName.test(part) ||
    /[<>:"|?*\x00-\x1f~]|[. ]$/.test(part))) {
    throw new Error("Path must stay inside the project and refer to an accessible file.");
  }
  return parts;
}

async function verifyRootFast(root) {
  const now = Date.now();
  const cached = rootCheckCache.get(root);
  if (cached && cached > now) return;
  if ((await lstat(root)).isSymbolicLink() || path.relative(root, await realpath(root))) {
    rootCheckCache.delete(root);
    throw new Error("The project folder changed. Open the room settings and choose it again.");
  }
  rootCheckCache.set(root, now + 500);
  if (rootCheckCache.size > 64) rootCheckCache.delete(rootCheckCache.keys().next().value);
}

async function resolveProjectPath(root, input, allowMissing = false) {
  const parts = projectParts(input);
  await verifyRootFast(root);
  let file = root;
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part);
    const info = await lstat(file).catch(error => {
      if (allowMissing && index === parts.length - 1 && missing(error)) return null;
      throw error;
    });
    if (!info) return { file, relative: parts.join("/"), exists: false };
    const resolved = await realpath(file);
    if (info.isSymbolicLink() || !isWithin(root, resolved) || deniedName(path.basename(resolved))) throw new Error("Linked paths are outside project tool access.");
    if (index < parts.length - 1 && !info.isDirectory()) throw new Error("The parent must be an existing project folder.");
  }
  return { file, relative: parts.join("/") || ".", exists: true };
}

async function readText(target) {
  const before = await lstat(target.file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()) throw new Error("Choose an ordinary text file.");
  const handle = await open(target.file, "r");
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile() || (before.dev !== 0n && info.dev !== before.dev) || info.ino !== before.ino || info.nlink > 1n || info.size > textLimit) throw new Error("Choose an ordinary text file up to 180 KB.");
    const size = Number(info.size);
    const bytes = Buffer.alloc(size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > size) throw new Error("The file grew during the read. Try again.");
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
    if (content.includes("\0")) throw new Error("This file contains binary data.");
    return { content, hash: digest(bytes.subarray(0, length)), mode: Number(info.mode & 0o777n) };
  } finally {
    await handle.close();
  }
}

async function* walk(root, input, recursive, signal) {
  const start = await resolveProjectPath(root, input);
  const folders = [start];
  while (folders.length) {
    const folder = await resolveProjectPath(root, folders.pop().relative);
    const handle = await opendir(folder.file);
    for await (const entry of handle) {
      signal.throwIfAborted();
      if (deniedName(entry.name) || entry.isSymbolicLink() || !entry.isFile() && !entry.isDirectory()) continue;
      const relative = folder.relative === "." ? entry.name : folder.relative + "/" + entry.name;
      yield { path: relative, type: entry.isDirectory() ? "directory" : "file" };
      if (recursive && entry.isDirectory()) {
        folders.push(await resolveProjectPath(root, relative));
      }
    }
  }
}

async function listFiles(root, args, signal) {
  const offset = Number.isSafeInteger(args.offset) ? Math.max(0, args.offset) : 0;
  const items = [];
  let index = 0;
  for await (const item of walk(root, args.path || ".", args.recursive === true, signal)) {
    if (index++ < offset) continue;
    if (items.length === 100) return { items, nextOffset: index - 1 };
    items.push(item);
  }
  return { items };
}

function compileGlobRegex(pattern) {
  if (typeof pattern !== "string" || !pattern.trim() || pattern.length > 240) {
    throw new Error("Enter a glob pattern of up to 240 characters (e.g. '**/*.js').");
  }
  const normalized = pattern.trim().replaceAll("\\", "/").replace(/^\.\//, "");
  const expandBraces = input => {
    const match = /\{([^{}]+)\}/.exec(input);
    if (!match) return [input];
    const parts = match[1].split(",").slice(0, 12);
    return parts.flatMap(part => expandBraces(input.slice(0, match.index) + part + input.slice(match.index + match[0].length)));
  };
  const variants = expandBraces(normalized).slice(0, 24);
  const regexes = variants.map(variant => {
    let expr = "^";
    for (let i = 0; i < variant.length; i++) {
      const ch = variant[i];
      if (ch === "*") {
        if (variant[i + 1] === "*") {
          if (variant[i + 2] === "/") {
            expr += "(?:.+/)?";
            i += 2;
          } else {
            expr += ".*";
            i += 1;
          }
        } else {
          expr += "[^/]*";
        }
      } else if (ch === "?") {
        expr += "[^/]";
      } else if (".+^$()|[]\\".includes(ch)) {
        expr += "\\" + ch;
      } else {
        expr += ch;
      }
    }
    expr += "$";
    return new RegExp(expr, process.platform === "win32" ? "iu" : "u");
  });
  return candidate => regexes.some(rx => rx.test(candidate));
}

async function globFiles(root, args, signal) {
  const matchesPattern = compileGlobRegex(args.pattern);
  const basePath = args.path || ".";
  const limit = Number.isSafeInteger(args.limit) ? Math.max(1, Math.min(300, args.limit)) : 120;
  const items = [];
  const files = [];
  let scanned = 0;
  let truncated = false;
  for await (const entry of walk(root, basePath, true, signal)) {
    if (entry.type !== "file") continue;
    if (scanned++ >= 8000) {
      truncated = true;
      break;
    }
    const candidate = basePath !== "." && entry.path.startsWith(basePath + "/")
      ? entry.path.slice(basePath.length + 1)
      : entry.path;
    if (!matchesPattern(entry.path) && !matchesPattern(candidate)) continue;
    items.push(entry.path);
    const info = await lstat(path.join(root, entry.path)).catch(() => null);
    files.push({ path: entry.path, size: info && info.isFile() && !info.isSymbolicLink() ? info.size : null });
    if (items.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { items, files, count: items.length, ...(truncated ? { partial: true } : {}) };
}

async function findRipgrep() {
  if (ripgrepBinaryPromise) return ripgrepBinaryPromise;
  ripgrepBinaryPromise = (async () => {
    const exe = process.platform === "win32" ? "rg.exe" : "rg";
    const candidates = [
      ...(process.env.PATH || "").split(path.delimiter).filter(dir => path.isAbsolute(dir)).map(dir => path.join(dir, exe)),
      ...(process.platform === "win32" && process.env.LOCALAPPDATA ? [
        path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "resources", "app", "node_modules.asar.unpacked", "@vscode", "ripgrep", "bin", "rg.exe"),
        path.join(process.env.LOCALAPPDATA, "Programs", "Antigravity", "resources", "app", "node_modules.asar.unpacked", "@vscode", "ripgrep", "bin", "rg.exe"),
      ] : []),
    ];
    for (const candidate of candidates) {
      if ((await stat(candidate).catch(() => null))?.isFile()) return candidate;
    }
    return null;
  })();
  return ripgrepBinaryPromise;
}

async function searchFilesWithRipgrep(rg, root, baseTarget, query, signal) {
  const args = [
    "--json",
    "--fixed-strings",
    "--ignore-case",
    "--no-follow",
    "--max-filesize", "180K",
    "--glob", "!.git/**",
    "--glob", "!.next/**",
    "--glob", "!node_modules/**",
    "--glob", "!.venv/**",
    "--glob", "!__pycache__/**",
    "--glob", "!.env*",
    "--",
    query,
    baseTarget.relative === "." ? "." : baseTarget.relative,
  ];
  let stdout = "";
  try {
    const res = await execFileAsync(rg, args, { cwd: root, windowsHide: true, signal, maxBuffer: 4 * 1024 * 1024, timeout: 6000 });
    stdout = res.stdout;
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 1 && typeof error.stdout === "string") stdout = error.stdout;
    else return null;
  }
  const matches = [];
  let partial = false;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line) continue;
    let packet;
    try { packet = JSON.parse(line); } catch { continue; }
    if (packet.type !== "match") continue;
    const rawPath = packet.data?.path?.text;
    const lineText = packet.data?.lines?.text?.replace(/\r?\n$/, "");
    const lineNumber = packet.data?.line_number;
    if (typeof rawPath !== "string" || typeof lineText !== "string" || !Number.isInteger(lineNumber)) continue;
    const normalizedPath = rawPath.replaceAll("\\", "/").replace(/^\.\//, "");
    let safeParts;
    try { safeParts = projectParts(normalizedPath); } catch { continue; }
    const target = await resolveProjectPath(root, safeParts.join("/")).catch(() => null);
    if (!target) continue;
    const found = lineText.toLowerCase().indexOf(query);
    const startOffset = found >= 0 ? Math.max(0, found - 60) : 0;
    const endOffset = found >= 0 ? found + 200 : 260;
    matches.push({ path: target.relative, line: lineNumber, text: lineText.slice(startOffset, endOffset) });
    if (matches.length >= 60) {
      partial = true;
      break;
    }
  }
  return { matches, ...(partial ? { partial: true } : {}) };
}

async function searchFiles(root, args, signal) {
  const query = typeof args.query === "string" && args.query.trim().toLowerCase();
  if (!query || query.length > 1000) throw new Error("Enter a search term of up to 1,000 characters.");
  const baseTarget = await resolveProjectPath(root, args.path || ".");
  const singleFile = (await lstat(baseTarget.file)).isFile();
  const rg = await findRipgrep();
  if (rg) {
    const fast = await searchFilesWithRipgrep(rg, root, baseTarget, query, signal);
    if (fast) return fast;
  }
  const matches = [];
  let scanned = 0;
  let batch = [];
  let partial = false;

  async function flushBatch() {
    if (!batch.length || partial) return;
    const current = batch;
    batch = [];
    const loaded = await Promise.all(current.map(async itemPath => {
      const target = await resolveProjectPath(root, itemPath).catch(() => null);
      const file = target && await readText(target).catch(() => null);
      return file ? { path: itemPath, content: file.content } : null;
    }));
    for (const entry of loaded) {
      if (!entry || partial) continue;
      const lines = entry.content.split(/\r?\n/);
      for (const [index, line] of lines.entries()) {
        const found = line.toLowerCase().indexOf(query);
        if (found < 0) continue;
        matches.push({ path: entry.path, line: index + 1, text: line.slice(Math.max(0, found - 60), found + 200) });
        if (matches.length >= 60) {
          partial = true;
          break;
        }
      }
    }
  }

  const entries = singleFile ? [{ path: baseTarget.relative, type: "file" }] : walk(root, args.path || ".", true, signal);
  for await (const item of entries) {
    if (item.type !== "file") continue;
    if (scanned++ === 4000 || matches.length >= 60) {
      partial = true;
      break;
    }
    batch.push(item.path);
    if (batch.length >= 8) {
      await flushBatch();
      if (partial) break;
    }
  }
  if (!partial && batch.length) await flushBatch();
  return partial ? { matches, partial: true } : { matches };
}

async function readSingleFile(root, args, charLimit = 32000) {
  const target = await resolveProjectPath(root, args.path);
  const { content } = await readText(target);
  const lines = content.split(/\r?\n/);
  const start = Number.isSafeInteger(args.start) ? Math.max(1, args.start) : 1;
  const count = Number.isSafeInteger(args.count) ? Math.max(1, Math.min(800, args.count)) : 120;
  const page = lines.slice(start - 1, start - 1 + count);
  const output = [];
  let characters = 0;
  for (const line of page) {
    const available = charLimit - characters;
    if (available <= 0) break;
    output.push({ line: start + output.length, text: line.slice(0, available), ...(line.length > available ? { truncated: true } : {}) });
    characters += line.length;
  }
  return { path: target.relative, totalLines: lines.length, lines: output, nextLine: start + output.length <= lines.length ? start + output.length : null };
}

async function readFilesBatch(root, args, signal) {
  if (!Array.isArray(args.files) || !args.files.length || args.files.length > 12) {
    throw new Error("Supply 1 to 12 file requests in `files`.");
  }
  const perFileCharBudget = Math.max(6000, Math.floor(48000 / args.files.length));
  const results = await Promise.all(args.files.map(async spec => {
    signal.throwIfAborted();
    try {
      return await readSingleFile(root, spec, perFileCharBudget);
    } catch (error) {
      signal.throwIfAborted();
      return { path: String(spec?.path || ""), error: error.message };
    }
  }));
  return { files: results };
}

async function findSymbolInProject(root, args, signal) {
  if (typeof args.symbol !== "string" || !/^[\p{L}\p{N}_$.-]{1,160}$/u.test(args.symbol)) throw new Error("Enter a code identifier.");
  const result = await searchFiles(root, { ...args, query: args.symbol }, signal);
  const escaped = args.symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const symbol = new RegExp("(^|[^\\p{L}\\p{N}_$])" + escaped + "(?=$|[^\\p{L}\\p{N}_$])", "u");
  return { ...result, matches: result.matches.filter(item => symbol.test(item.text)) };
}

function replaceText(content, edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 50) throw new Error("Supply 1 to 50 exact replacements.");
  const lineEnding = content.includes("\r\n") ? "\r\n" : "\n";
  for (const edit of edits) {
    if (!edit || typeof edit.before !== "string" || !edit.before || typeof edit.after !== "string") {
      throw new Error("Each replacement needs non-empty before text and an after string.");
    }
    const before = edit.before.replace(/\r?\n/g, lineEnding);
    const after = edit.after.replace(/\r?\n/g, lineEnding);
    const index = content.indexOf(before);
    if (index < 0) throw new Error("The original text was not found. Use search_files with this exact file path to find the current line, then retry with a unique verbatim snippet.");
    if (index !== content.lastIndexOf(before)) throw new Error("The original text matches more than once. Include more surrounding text.");
    content = content.slice(0, index) + after + content.slice(index + before.length);
    if (Buffer.byteLength(content) > textLimit || content.includes("\0")) throw new Error("The result must be UTF-8 text up to 180 KB.");
  }
  return content;
}

async function buildEdit(session, name, args) {
  const create = name === "create_file";
  const target = await resolveProjectPath(session.root, args.path, create);
  if (create && target.exists) throw new Error("This file exists. Use Apply file patch to edit it.");
  const original = create ? null : await readText(target);
  const content = create ? args.content : replaceText(original.content, args.edits);
  return textEdit(target.relative, original, content);
}

function textEdit(relative, original, content) {
  const create = !original;
  if (typeof content !== "string" || Buffer.byteLength(content) > textLimit || content.includes("\0")) {
    throw new Error("Choose UTF-8 text up to 180 KB.");
  }
  if (original?.content === content) throw new Error("The patch makes no changes.");
  const diff = createTwoFilesPatch(create ? "/dev/null" : relative, relative, original?.content || "", content, "", "",
    { context: 3, stripTrailingCr: true, maxEditLength: 2000 });
  if (!diff || (!diff.includes("\n@@ ") && !(create && content === ""))) throw new Error("This edit has no reviewable diff. Split large changes into smaller edits.");
  return { relative, original, content, diff };
}

function fileCheckpoint(edits) {
  return { id: randomUUID(), entries: edits.map(edit => ({
    path: edit.relative, before: edit.original?.content ?? null,
    beforeHash: edit.original?.hash ?? null, afterHash: digest(Buffer.from(edit.content, "utf8")), mode: edit.original?.mode,
  })) };
}

export async function checkpointState(root, checkpoint) {
  const verifiedRoot = await directory(root);
  return Promise.all(checkpoint.entries.map(async entry => {
    try {
      const target = await resolveProjectPath(verifiedRoot, entry.path, true);
      const hash = target.exists ? (await readText(target)).hash : null;
      return { path: entry.path, state: hash === entry.afterHash ? "applied" : hash === entry.beforeHash ? "original" : "changed" };
    } catch { return { path: entry.path, state: "unavailable" }; }
  }));
}

export async function restoreCheckpoint(root, checkpoint, signal) {
  const verifiedRoot = await directory(root);
  const keys = checkpoint.entries.map(entry => path.join(verifiedRoot, entry.path).toLowerCase());
  if (keys.some(key => editing.has(key))) throw new Error("Another operation is using these files.");
  keys.forEach(key => editing.add(key));
  const changed = [];
  try {
    const states = await checkpointState(verifiedRoot, checkpoint);
    if (states.some(entry => !["applied", "original"].includes(entry.state))) throw new Error("A file changed after the checkpoint. Review it before restoring.");
    for (const entry of checkpoint.entries) {
      const state = states.find(item => item.path === entry.path).state;
      if (state === "original") continue;
      signal.throwIfAborted();
      const target = await resolveProjectPath(verifiedRoot, entry.path, true);
      const current = target.exists ? await readText(target) : null;
      if ((current?.hash ?? null) !== entry.afterHash) throw new Error(entry.path + " changed while restoring.");
      if (entry.before === null) await unlink(target.file);
      else await commitEdit({ root: verifiedRoot }, { relative: entry.path, original: current, content: entry.before }, signal);
      changed.push(entry.path);
    }
    return { restored: changed, files: await checkpointState(verifiedRoot, checkpoint) };
  } catch (error) {
    if (changed.length) throw new Error(error.message + " Already restored: " + changed.join(", "));
    throw error;
  } finally { keys.forEach(key => editing.delete(key)); }
}

async function effectIdentity(root, file) {
  const [base, parent] = await Promise.all([lstat(root, { bigint: true }), lstat(path.dirname(file), { bigint: true })]);
  if (!base.isDirectory() || !parent.isDirectory() || !base.ino || !parent.ino) return undefined;
  return [base.dev, base.ino, parent.dev, parent.ino].join(":");
}

export async function nodeCheckSnapshot(root, relative) {
  const verifiedRoot = await directory(root);
  if (verifiedRoot !== root) throw new Error("The linked project folder changed.");
  return (await inspectNodeCheck(verifiedRoot, relative)).effect;
}

async function inspectNodeCheck(root, relative) {
  if (typeof relative !== "string" || !/\.(?:cjs|mjs|js)$/i.test(relative)) throw new Error("Choose a Node check file in the linked project.");
  const target = await resolveProjectPath(root, relative);
  const script = await readText(target);
  const identity = await effectIdentity(root, target.file);
  const effect = { tool: "run_node_check", path: target.relative, hash: script.hash, identity };
  const folder = path.dirname(target.file);
  const parent = path.posix.dirname(target.relative);
  const manifest = [];
  try {
    const handle = await opendir(folder);
    for await (const entry of handle) {
      if (manifest.length >= 8 || !entry.isFile()) return { target, script, effect };
      const relativeFile = parent === "." ? entry.name : parent + "/" + entry.name;
      const entryFile = await resolveProjectPath(root, relativeFile);
      const { hash } = await readText(entryFile);
      manifest.push({ path: entryFile.relative, hash });
    }
  } catch { return { target, script, effect }; }
  effect.manifest = manifest.sort((a, b) => a.path.localeCompare(b.path));
  return { target, script, effect };
}

async function commitBatch(session, prepared, signal) {
  const target = await resolveProjectPath(session.root, prepared.folder, true);
  if (target.exists) throw new Error("The folder already exists. Choose a new name.");
  signal.throwIfAborted();
  await mkdir(target.file);
  const created = await lstat(target.file, { bigint: true });
  try {
    for (const edit of prepared.edits) await commitEdit(session, edit, signal);
    return { createdFolder: target.relative, paths: prepared.edits.map(edit => edit.relative), diff: prepared.diff, verified: true };
  } catch (error) {
    try {
      const current = await lstat(target.file, { bigint: true });
      if (!current.isDirectory() || !created.ino || current.ino !== created.ino || current.dev !== created.dev) throw new Error("The new folder changed.");
      await restoreCheckpoint(session.root, prepared.checkpoint, AbortSignal.timeout(5000));
      await rmdir(target.file);
      for (const edit of prepared.edits) session.edited.delete(edit.relative);
    } catch { throw new Error(error.message + " Review the files in " + target.relative + "."); }
    throw error;
  }
}

async function commitEdit(session, prepared, signal, authorize) {
  const { relative, original, content, diff } = prepared;
  const target = await resolveProjectPath(session.root, relative, !original);
  const temp = path.join(path.dirname(target.file), ".prism-" + randomUUID() + ".tmp");
  if (!original) {
    const identity = authorize ? await effectIdentity(session.root, target.file) : undefined;
    signal.throwIfAborted();
    authorize?.({ root: session.root, tool: "create_file", path: target.relative, hash: digest(Buffer.from(content, "utf8")), identity });
    const handle = await open(target.file, "wx");
    try {
      try { await handle.writeFile(content, "utf8"); }
      finally { await handle.close(); }
    } catch (error) {
      await unlink(target.file).catch(() => {});
      throw error;
    }
  } else {
    try {
      const handle = await open(temp, "wx", original.mode);
      try { await handle.writeFile(content, "utf8"); }
      finally { await handle.close(); }
      await resolveProjectPath(session.root, relative);
      if ((await readText(target)).hash !== original.hash) throw new Error("The file changed after review. Ask the agent for a new patch.");
      signal.throwIfAborted();
      await rename(temp, target.file);
    } finally { await unlink(temp).catch(error => { if (!missing(error)) throw error; }); }
  }
  const verified = await readText(await resolveProjectPath(session.root, relative));
  if (verified.content !== content) throw new Error("The file changed before Prism could verify the write.");
  session.edited?.add(relative);
  return { path: relative, verified: true, diff };
}

export async function localProjectAction(body, signal, { authorize } = {}) {
  const { operation, grant, tool, args = {}, ticket } = body;
  if (operation === "choose_folder") {
    const selected = await chooseProjectFolder(body.folder, signal);
    return selected.canceled ? { canceled: true } : { root: await directory(selected.folder) };
  }
  if (operation === "skills_scan") {
    return body.useDefault === true ? readDefaultSkillFolder(signal) : readSkillFolder(await directory(body.folder), signal);
  }
  if (operation === "skills_project") {
    const root = await directory(body.folder);
    if (body.expectedRoot && root !== body.expectedRoot) throw new Error("The linked project folder changed.");
    return readProjectSkillFolder(root, signal);
  }
  if (operation === "check") return { root: await directory(body.folder) };
  if (operation === "open") {
    const root = await directory(body.folder);
    if (body.expectedRoot && root !== body.expectedRoot) throw new Error("The linked project folder changed.");
    for (const [id, entry] of sessions) {
      if (!entry.lock.inUse && Date.now() - entry.touched > 3_600_000) sessions.delete(id);
    }
    if (sessions.size >= 32) throw new Error("Too many active Local Work sessions.");
    const id = randomUUID();
    const access = body.access;
    if (!["read", "write", "terminal"].includes(access)) throw new Error("Enable Local Work access for this agent.");
    sessions.set(id, { root, access, edited: new Set(), touched: Date.now(), lock: createReadWriteLock({ maxReaders: 16, waitTimeoutMs: 8000 }) });
    return { grant: id, root, hasGit: await hasGitMarker(root), hasJobs: projectJobs(root).jobs.length > 0 };
  }
  const session = sessions.get(grant);
  if (!session) throw new Error("Local Work session closed. Send the message again.");
  if (operation === "close") { sessions.delete(grant); return {}; }
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Tool arguments must be an object.");
  session.touched = Date.now();
  const spec = projectTools.find(item => item.name === tool);
  if (!spec || !canUseProjectTool(spec, session.access)) {
    throw new Error("This tool is outside the agent’s Local Work access.");
  }
  const isRead = operation === "read" && !spec.approval;
  const releaseLock = isRead ? await session.lock.acquireRead(signal) : await session.lock.acquireWrite(signal);
  let streaming = false;
  try {
    signal.throwIfAborted();
    if (operation === "prepare" && spec.approval) {
      if (tool === "create_project_files") {
        const folder = await resolveProjectPath(session.root, args.path, true);
        if (folder.exists) throw new Error("The folder already exists. Choose a new name.");
        let files = args.files;
        if (typeof files === "string") {
          try { files = JSON.parse(files); } catch { files = undefined; }
        }
        if (!Array.isArray(files) || !files.length || files.length > 8) {
          throw new Error('Pass files as a JSON array of 1–8 objects, each with a name and content: {"path":"new-folder","files":[{"name":"example.txt","content":"text"}]}. Encode file content once. Then retry this tool.');
        }
        const edits = files.map(file => {
          if (projectParts(file?.name).length !== 1) throw new Error("Supply file names directly inside the new folder.");
          return textEdit(folder.relative + "/" + file.name, null, file.content);
        });
        if (new Set(edits.map(edit => edit.relative.toLowerCase())).size !== edits.length) throw new Error("List each file once.");
        const diff = edits.map(edit => edit.diff).join("\n");
        if (diff.length > 120000) throw new Error("Split this file batch into smaller reviews.");
        const id = randomUUID();
        const checkpoint = fileCheckpoint(edits);
        session.pending = { ticket: id, name: tool, folder: folder.relative, edits, diff, checkpoint };
        return { ticket: id, review: { path: folder.relative, diff }, ...(body.checkpoint ? { checkpoint } : {}) };
      }
      if (tool === "run_node_check") {
        const { target, script, effect } = await inspectNodeCheck(session.root, args.path);
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, effect };
        const review = { path: target.relative, command: "node " + JSON.stringify(target.relative), scriptSource: script.content };
        return { ticket: id, review, ...(body.checkpoint ? { effect } : {}) };
      }
      if (["make_directory", "inspect_preview", "stop_project_job"].includes(tool)) {
        let review, effect;
        if (tool === "make_directory") {
          const target = await resolveProjectPath(session.root, args.path, true);
          if (target.exists) throw new Error("This path already exists.");
          review = { path: target.relative };
          if (body.checkpoint) effect = { tool, path: review.path, identity: await effectIdentity(session.root, target.file) };
        } else if (tool === "inspect_preview") {
          if (Boolean(args.path) === Boolean(args.url)) throw new Error("Supply one relative HTML path or one loopback URL.");
          const target = args.path ? await resolveProjectPath(session.root, args.path) : undefined;
          if (target && !/\.html?$/iu.test(target.relative)) throw new Error("Choose a self-contained .html file.");
          review = { ...(target ? { path: target.relative } : { url: previewUrl(args.url).href }), width: args.width, height: args.height, screenshot: args.screenshot, compare: args.compare, steps: previewSteps(args.steps) };
        } else {
          projectJobs(session.root, args.id);
          if (!args.id) throw new Error("Enter the job ID to stop.");
          review = { id: args.id };
        }
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, review };
        return { ticket: id, review, effect };
      }
      if (tool === "open_draft_pr" || tool === "read_pr_checks") {
        const review = tool === "open_draft_pr" ? prDetails(args) : { repo: args.repo, number: args.number };
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, review };
        return { ticket: id, review };
      }
      if (tool === "apply_patch_set") {
        if (!Array.isArray(args.files) || !args.files.length || args.files.length > 10) throw new Error("Supply 1–10 existing files.");
        const edits = await Promise.all(args.files.map(file => buildEdit(session, "apply_patch", file)));
        if (new Set(edits.map(edit => edit.relative.toLowerCase())).size !== edits.length) throw new Error("List each file once.");
        const diff = edits.map(edit => edit.diff).join("\n");
        if (diff.length > 120000) throw new Error("Split this patch set into smaller reviews.");
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, edits, diff };
        return { ticket: id, review: { path: edits.map(edit => edit.relative).join(", "), diff }, ...(body.checkpoint ? { checkpoint: fileCheckpoint(edits) } : {}) };
      }
      if (tool === "delete_file") {
        const target = await resolveProjectPath(session.root, args.path);
        const original = await readText(target);
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, path: target.relative, hash: original.hash };
        const diff = createTwoFilesPatch(target.relative, "/dev/null", original.content, "");
        const entry = { path: target.relative, before: original.content, beforeHash: original.hash, afterHash: null, mode: original.mode };
        return { ticket: id, review: { path: target.relative, diff }, checkpoint: body.checkpoint ? { id: randomUUID(), entries: [entry] } : undefined };
      }
      if (tool === "move_file") {
        const source = await resolveProjectPath(session.root, args.path);
        const original = await readText(source);
        const destination = await resolveProjectPath(session.root, args.destination, true);
        if (destination.exists) throw new Error("The destination already exists.");
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, source: source.relative, destination: destination.relative, original };
        const checkpoint = body.checkpoint ? {
          id: randomUUID(), entries: [
            { path: source.relative, before: original.content, beforeHash: original.hash, afterHash: null, mode: original.mode },
            { path: destination.relative, before: null, beforeHash: null, afterHash: original.hash },
          ],
        } : undefined;
        return { ticket: id, review: { path: source.relative, destination: destination.relative }, checkpoint };
      }
      if (!["run_command", "run_project_check", "start_project_job"].includes(tool)) {
        const edit = await buildEdit(session, tool, args);
        const id = randomUUID();
        session.pending = { ticket: id, name: tool, ...edit };
        const checkpoint = body.checkpoint ? fileCheckpoint([edit]) : undefined;
        return { ticket: id, review: { path: edit.relative, diff: edit.diff }, checkpoint,
          ...(checkpoint && tool === "create_file" ? { effect: { tool, path: edit.relative, hash: checkpoint.entries[0].afterHash,
            identity: await effectIdentity(session.root, path.join(session.root, edit.relative)) } } : {}) };
      }
      if (process.platform !== "win32") throw new Error("PowerShell work is available on Windows.");
      let command = typeof args.command === "string" && args.command.trim();
      if (tool === "run_project_check") {
        if (typeof args.script !== "string" || !/^[a-z][a-z0-9:_-]{0,59}$/i.test(args.script)) throw new Error("Enter the npm script name.");
        const target = await resolveProjectPath(session.root, "package.json");
        const { content } = await readText(target);
        const scripts = JSON.parse(content).scripts || {};
        if (!Object.hasOwn(scripts, args.script)) throw new Error("This project does not define that npm script.");
        command = "npm.cmd run " + args.script;
      }
      if (!command || command.length > 8000 || command.includes("\0")) throw new Error("Enter a PowerShell command up to 8,000 characters.");
      const id = randomUUID();
      const timeoutMs = Number.isInteger(args.timeoutMs) ? Math.min(600000, Math.max(1000, args.timeoutMs)) : undefined;
      session.pending = { ticket: id, name: tool, command, timeoutMs };
      return { ticket: id, review: { command, timeoutMs } };
    }
    if (operation === "apply" && spec.approval) {
      const prepared = session.pending;
      if (!prepared || ticket !== prepared.ticket || tool !== prepared.name) throw new Error("This approval expired or was already used.");
      if (authorize && !["make_directory", "create_file", "run_node_check"].includes(tool)) throw new Error("This action cannot be delegated.");
      delete session.pending;
      if (tool === "delete_file") {
        const target = await resolveProjectPath(session.root, prepared.path);
        const key = target.file.toLowerCase();
        if (editing.has(key)) throw new Error("Another operation is editing this file.");
        editing.add(key);
        try {
          if ((await readText(target)).hash !== prepared.hash) throw new Error("File changed after review.");
          signal.throwIfAborted();
          await unlink(target.file);
        } finally { editing.delete(key); }
        session.edited.delete(target.relative);
        return { path: target.relative, deleted: true, verified: true };
      }
      if (tool === "create_project_files") return await commitBatch(session, prepared, signal);
      if (tool === "run_node_check") {
        const { target, effect } = await inspectNodeCheck(session.root, prepared.effect.path);
        if (effect.hash !== prepared.effect.hash || effect.identity !== prepared.effect.identity) {
          const error = new Error("The Node check changed after review. Ask for approval again.");
          error.code = "PRISM_DELEGATION_CHANGED";
          throw error;
        }
        signal.throwIfAborted();
        authorize?.({ root: session.root, ...effect });
        const response = executeNodeCheck(path.dirname(target.file), target.file, signal, releaseLock);
        streaming = true;
        return response;
      }
      if (tool === "make_directory") {
        const target = await resolveProjectPath(session.root, prepared.review.path, true);
        if (target.exists) throw new Error("This path now exists.");
        const identity = authorize ? await effectIdentity(session.root, target.file) : undefined;
        signal.throwIfAborted();
        authorize?.({ root: session.root, tool, path: target.relative, identity });
        await mkdir(target.file);
        const created = await resolveProjectPath(session.root, target.relative);
        if (!(await lstat(created.file)).isDirectory()) throw new Error("Prism could not verify the new folder.");
        return { path: created.relative, created: true };
      }
      if (tool === "inspect_preview") {
        const { path: relative, ...options } = prepared.review;
        if (!relative) return await inspectPreview(options, signal);
        const { content } = await readText(await resolveProjectPath(session.root, relative));
        return await inspectPreview({ ...options, content, path: relative }, signal);
      }
      if (tool === "open_draft_pr") return await createDraftPr(session.root, prepared.review, signal);
      if (tool === "read_pr_checks") return await pullRequestChecks(session.root, prepared.review, signal);
      if (tool === "stop_project_job") return projectJobs(session.root, prepared.review.id, true);
      if (tool === "start_project_job") {
        await resolveProjectPath(session.root, ".");
        return startProjectJob(session.root, prepared.command);
      }
      if (tool === "run_command" || tool === "run_project_check") {
        await resolveProjectPath(session.root, ".");
        signal.throwIfAborted();
        const response = executeProjectCommand(session.root, prepared.command, signal, releaseLock, tool === "run_command" ? prepared.timeoutMs : null);
        streaming = true;
        return response;
      }
      if (tool === "apply_patch_set") {
        const keys = prepared.edits.map(edit => path.join(session.root, edit.relative).toLowerCase());
        if (keys.some(key => editing.has(key))) throw new Error("Another patch is editing one of these files.");
        keys.forEach(key => editing.add(key));
        const applied = [];
        try {
          for (const edit of prepared.edits) {
            const actual = await readText(await resolveProjectPath(session.root, edit.relative));
            if (actual.hash !== edit.original.hash) throw new Error(edit.relative + " changed after review.");
          }
          for (const edit of prepared.edits) {
            await commitEdit(session, edit, signal);
            applied.push(edit);
          }
          return { paths: applied.map(edit => edit.relative), diff: prepared.diff, verified: true };
        } catch (error) {
          const unrecovered = [];
          for (const edit of applied.reverse()) {
            try {
              const current = await readText(await resolveProjectPath(session.root, edit.relative));
              if (current.content !== edit.content) throw new Error("The file changed during rollback.");
              await commitEdit(session, { ...edit, original: current, content: edit.original.content }, AbortSignal.timeout(5000));
            } catch { unrecovered.push(edit.relative); }
          }
          if (unrecovered.length) throw new Error(error.message + " Review these files after rollback: " + unrecovered.join(", "));
          throw error;
        } finally { keys.forEach(key => editing.delete(key)); }
      }
      if (tool === "move_file") {
        const source = await resolveProjectPath(session.root, prepared.source);
        const destination = await resolveProjectPath(session.root, prepared.destination, true);
        if (destination.exists || (await readText(source)).hash !== prepared.original.hash) throw new Error("A path changed after review.");
        const created = await commitEdit(session, { relative: destination.relative, original: null, content: prepared.original.content }, signal);
        try {
          if ((await readText(await resolveProjectPath(session.root, source.relative))).hash !== prepared.original.hash) throw new Error("The original changed while moving.");
          await unlink(source.file);
        } catch (error) {
          throw new Error(error.message + " The destination copy is available at " + destination.relative + ".");
        }
        session.edited.delete(source.relative);
        return { ...created, movedFrom: source.relative };
      }
      const fileKey = path.join(session.root, prepared.relative).toLowerCase();
      if (editing.has(fileKey)) throw new Error("Another patch is being saved to this file. Ask the agent to prepare the edit again.");
      editing.add(fileKey);
      try { return await commitEdit(session, prepared, signal, authorize); }
      finally { editing.delete(fileKey); }
    }
    if (operation !== "read" || spec.approval) throw new Error("This action needs a preview and approval.");
    switch (tool) {
      case "code_outline": {
        const target = await resolveProjectPath(session.root, args.path);
        return codeOutline(target.relative, (await readText(target)).content);
      }
      case "check_diagnostics": {
        const paths = args.paths ?? [...session.edited].slice(-12);
        if (!Array.isArray(paths) || paths.length > 12) throw new Error("Supply at most 12 paths.");
        const files = await Promise.all(paths.map(async input => {
          const target = await resolveProjectPath(session.root, input);
          return { file: target.relative, source: (await readText(target)).content };
        }));
        return checkDiagnostics(files, session.root);
      }
      case "query_project_data":
        return queryProjectData(args, input => resolveProjectPath(session.root, input), signal);
      case "list_files": return await listFiles(session.root, args, signal);
      case "glob_files": return await globFiles(session.root, args, signal);
      case "search_files": return await searchFiles(session.root, args, signal);
      case "read_files": return await readFilesBatch(session.root, args, signal);
      case "find_symbol": return await findSymbolInProject(session.root, args, signal);
      case "run_tool_script": {
        return await executePtcScript({
          code: args.code,
          timeoutMs: args.timeoutMs,
          signal,
          host: {
            globFiles: (subArgs, subSignal) => globFiles(session.root, subArgs, subSignal),
            listFiles: (subArgs, subSignal) => listFiles(session.root, subArgs, subSignal),
            readFile: (subArgs, subSignal) => { subSignal.throwIfAborted(); return readSingleFile(session.root, subArgs, 28000); },
            readFiles: (subArgs, subSignal) => readFilesBatch(session.root, subArgs, subSignal),
            searchFiles: (subArgs, subSignal) => searchFiles(session.root, subArgs, subSignal),
            findSymbol: (subArgs, subSignal) => findSymbolInProject(session.root, subArgs, subSignal),
            gitStatus: async (subArgs, subSignal) => {
              const target = await resolveProjectPath(session.root, subArgs.path || ".", true);
              return projectGitInfo(session.root, target.relative, subArgs.count, subSignal, false);
            },
            gitDiff: async (subArgs, subSignal) => {
              const target = await resolveProjectPath(session.root, subArgs.path || ".", true);
              return projectGitDiff(session.root, target.relative, async relative => {
                const file = await resolveProjectPath(session.root, relative, true);
                return file.exists ? (await readText(file)).content : null;
              }, subSignal);
            },
            readJson: async (subArgs, subSignal) => {
              subSignal.throwIfAborted();
              const target = await resolveProjectPath(session.root, subArgs.path);
              if (!/\.json$/iu.test(target.relative)) throw new Error("Choose a .json file.");
              const { content } = await readText(target);
              try { return JSON.parse(content.replace(/^\uFEFF/u, "")); }
              catch { throw new Error("Invalid JSON in " + target.relative + ". Read the exact file and correct its JSON syntax."); }
            },
            codeOutline: async (subArgs, subSignal) => {
              subSignal.throwIfAborted();
              const target = await resolveProjectPath(session.root, subArgs.path);
              return codeOutline(target.relative, (await readText(target)).content);
            },
            checkDiagnostics: async (subArgs, subSignal) => {
              subSignal.throwIfAborted();
              const paths = subArgs.paths ?? [...session.edited].slice(-12);
              if (!Array.isArray(paths) || paths.length > 12) throw new Error("Supply at most 12 paths.");
              const files = await Promise.all(paths.map(async input => {
                const target = await resolveProjectPath(session.root, input);
                return { file: target.relative, source: (await readText(target)).content };
              }));
              return checkDiagnostics(files, session.root);
            },
            queryData: (subArgs, subSignal) =>
              queryProjectData(subArgs, input => resolveProjectPath(session.root, input), subSignal),
          },
        });
      }
      case "list_project_jobs": return projectJobs(session.root);
      case "job_status": {
        if (!args.id) throw new Error("Enter a job ID.");
        return projectJobs(session.root, args.id);
      }
      case "git_status":
      case "git_history": {
        const target = await resolveProjectPath(session.root, args.path || ".", true);
        return await projectGitInfo(session.root, target.relative, args.count, signal, tool === "git_history");
      }
      case "git_diff": {
        const target = await resolveProjectPath(session.root, args.path || ".", true);
        return await projectGitDiff(session.root, target.relative, async relative => {
          const file = await resolveProjectPath(session.root, relative, true);
          return file.exists ? (await readText(file)).content : null;
        }, signal);
      }
      default: {
        if (tool === "publish_artifact") {
          const target = await resolveProjectPath(session.root, args.path);
          const { content } = await readText(target);
          return { path: target.relative, content };
        }
        return await readSingleFile(session.root, args, 32000);
      }
    }
  } finally { if (!streaming) releaseLock(); }
}
