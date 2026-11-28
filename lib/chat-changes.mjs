import { formatPatch, OMIT_HEADERS, parsePatch } from "diff";

const kinds = { create_file: "Created", create_project_files: "Created", apply_patch: "Edited", apply_patch_set: "Edited", move_file: "Moved", delete_file: "Deleted" };
const legacy = { "Create project file": "create_file", "Apply file patch": "apply_patch", "Apply multi-file patch": "apply_patch_set", "Move project file": "move_file" };

export function verifiedFileChanges(tool, result) {
  const kind = kinds[tool];
  if (typeof kind !== "string" || result?.verified !== true) return [];
  const paths = Array.isArray(result.paths) ? result.paths : [result.path];
  return paths.filter(path => typeof path === "string" && path).map(path => ({
    path, kind, ...(typeof result.movedFrom === "string" ? { from: result.movedFrom } : {}),
  }));
}

function diffByPath(preview) {
  const patches = new Map();
  if (typeof preview !== "string" || !/^(?:Index: |={4,}\r?$|--- )/m.test(preview)) return patches;
  try {
    for (const patch of parsePatch(preview)) {
      if (!patch.newFileName || !patch.oldFileName) continue;
      let added = 0, removed = 0;
      for (const hunk of patch.hunks) {
        for (const line of hunk.lines) {
          if (line.startsWith("+")) added++;
          else if (line.startsWith("-")) removed++;
        }
      }
      patches.set(patch.newFileName === "/dev/null" ? patch.oldFileName : patch.newFileName, { diff: formatPatch(patch, OMIT_HEADERS), added, removed });
    }
  } catch {
    // Older runs can have incomplete diff text.
  }
  return patches;
}

export function messageFileChanges(events) {
  const files = new Map();
  for (const event of events || []) {
    if (event?.status !== "Completed") continue;
    const tool = legacy[event.name];
    let changes = Array.isArray(event.fileChanges) ? event.fileChanges : [];
    if (!changes.length && !(event.checkpointId && tool)) continue;
    const patches = diffByPath(event.preview);
    if (!changes?.length) {
      if (tool === "move_file") {
        try { changes = verifiedFileChanges(tool, JSON.parse(event.preview)); }
        catch { changes = []; }
      } else {
        const paths = patches.size ? [...patches.keys()] : tool === "apply_patch_set" ? [] : [event.detail];
        changes = verifiedFileChanges(tool, { verified: true, paths });
      }
    }
    for (const change of changes) {
      const path = change?.path;
      if (typeof path !== "string" || !path) continue;
      if (!files.has(path)) files.set(path, { path, added: 0, removed: 0, edits: [] });
      const file = files.get(path);
      const patch = patches.get(path);
      if (patch) {
        file.added += patch.added;
        file.removed += patch.removed;
      }
      file.edits.push({ ...change, ...patch });
    }
  }
  return [...files.values()];
}

