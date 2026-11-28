import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import yaml from "js-yaml";

const skillName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const referenceName = /^[a-z0-9_][a-z0-9_. -]*\.md$/i;
const idFor = value => createHash("sha256").update(value).digest("hex").slice(0, 24);
const missing = error => error.code === "ENOENT";
const windowsKey = value => process.platform === "win32" ? value.toLowerCase() : value;

async function readSkillText(file, maxBytes) {
  const before = await lstat(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.size > BigInt(maxBytes) ||
      path.relative(file, await realpath(file))) return null;
  const handle = await open(file, "r");
  try {
    const info = await handle.stat({ bigint: true });
    if (info.ino !== before.ino || (process.platform !== 'win32' && info.dev !== before.dev) ||
        info.size > BigInt(maxBytes) || path.relative(file, await realpath(file))) return null;
    const bytes = Buffer.alloc(maxBytes + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    return bytesRead <= maxBytes ? new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, bytesRead)) : null;
  } finally { await handle.close(); }
}

async function readReferences(folder, signal) {
  const directory = path.join(folder, "references");
  const info = await lstat(directory).catch(error => { if (!missing(error)) throw error; });
  if (!info?.isDirectory() || info.isSymbolicLink() || path.relative(directory, await realpath(directory))) return [];
  const files = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  const references = [];
  for (const file of files.filter(file => file.isFile() && referenceName.test(file.name)).slice(0, 6)) {
    signal?.throwIfAborted();
    const content = await readSkillText(path.join(directory, file.name), 8000).catch(() => null);
    if (content?.trim()) references.push({ path: "references/" + file.name, content });
  }
  return references;
}

export async function readDefaultSkillFolder(signal) {
  const result = await readProjectSkillFolder(await realpath(process.cwd()), signal);
  result.folder.isDefault = true;
  return result;
}

export async function readProjectSkillFolder(root, signal) {
  const folder = path.join(root, "skills");
  const info = await lstat(folder).catch(error => { if (!missing(error)) throw error; });
  if (!info?.isDirectory() || info.isSymbolicLink() || path.relative(folder, await realpath(folder))) {
    return { folder: { id: idFor(windowsKey(folder)), path: folder }, skills: [], skipped: [], limited: false };
  }
  return readSkillFolder(folder, signal);
}

export async function readSkillFolder(root, signal) {
  const folderId = idFor(windowsKey(root));
  const directories = (await readdir(root, { withFileTypes: true }))
    .filter(item => item.isDirectory() && item.name.length <= 64 && skillName.test(item.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const skills = [], skipped = [];
  for (const item of directories.slice(0, 150)) {
    signal?.throwIfAborted();
    const folder = path.join(root, item.name);
    const file = path.join(folder, "SKILL.md");
    if (path.relative(folder, await realpath(folder).catch(() => root))) continue;
    let content, metadata;
    try {
      content = await readSkillText(file, 24000);
      const header = /^\uFEFF?---[\t ]*\r?\n([\s\S]*?)\r?\n---[\t ]*(?:\r?\n|$)/u.exec(content || "")?.[1];
      metadata = header ? yaml.load(header, { schema: yaml.FAILSAFE_SCHEMA }) : null;
    } catch (error) {
      if (missing(error)) continue;
      skipped.push(item.name);
      continue;
    }
    const description = typeof metadata?.description === "string" ? metadata.description.trim() : "";
    if (!content || metadata?.name !== item.name || !description || description.length > 1024) {
      skipped.push(item.name);
      continue;
    }
    const tags = Array.isArray(metadata.tags) ? metadata.tags.filter(tag => typeof tag === "string").join(", ") : metadata.tags;
    skills.push({ id: "folder-skill-" + idFor(folderId + "/" + item.name), folderId,
      title: item.name, description, content, tags: typeof tags === "string" ? tags.slice(0, 160) : "",
      enabled: true, references: await readReferences(folder, signal).catch(error => {
        signal?.throwIfAborted();
        return [];
      }) });
  }
  return { folder: { id: folderId, path: root }, skills, skipped, limited: directories.length > 150 };
}
