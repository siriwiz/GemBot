const assert = require("node:assert/strict");
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { test } = require("node:test");
const { prepareDesktopStorage } = require("../desktop/storage.cjs");

test("GemBot Desktop copies the installed workspace and desktop runtime data once", () => {
  const root = mkdtempSync(path.join(tmpdir(), "gembot-storage-test-"));
  const roamingRoot = path.join(root, "Roaming");
  const localRoot = path.join(root, "Local");
  const legacy = path.join(roamingRoot, "prism-agent-studio");
  const oldRuntime = path.join(localRoot, "Prism Agent Studio");
  function seed(folder, name, value) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, name), value);
  }
  seed(path.join(legacy, "Partitions/prism/IndexedDB"), "workspace", "chat history");
  seed(path.join(legacy, "Partitions/prism/Local Storage"), "settings", "workspace identity");
  seed(path.join(legacy, "Partitions/prism/GPUCache"), "cache", "ignore");
  seed(path.join(oldRuntime, "runs-desktop"), "run.json", "desktop run");
  seed(path.join(oldRuntime, "runs-web"), "run.json", "web run");
  seed(path.join(oldRuntime, "app-connections"), "account.dpapi", "encrypted");
  const storage = prepareDesktopStorage({ roamingRoot, localRoot });
  assert.equal(storage.profile, path.join(roamingRoot, "GemBot Desktop"));
  assert.equal(readFileSync(path.join(storage.profile, "Partitions/prism/IndexedDB/workspace"), "utf8"), "chat history");
  assert.equal(readFileSync(path.join(storage.profile, "Partitions/prism/Local Storage/settings"), "utf8"), "workspace identity");
  assert.ok(!existsSync(path.join(storage.profile, "Partitions/prism/GPUCache")));
  assert.equal(readFileSync(path.join(storage.runtimeEnv.PRISM_APP_CREDENTIALS, "account.dpapi"), "utf8"), "encrypted");
  assert.equal(readFileSync(path.join(storage.runtimeEnv.PRISM_RUN_DATA, "run.json"), "utf8"), "desktop run");
  assert.ok(!existsSync(path.join(localRoot, "GemBot Desktop/runs-web")));
  assert.ok(existsSync(path.join(oldRuntime, "runs-web/run.json")));

  writeFileSync(path.join(storage.runtimeEnv.PRISM_RUN_DATA, "run.json"), "new run state");
  assert.deepEqual(prepareDesktopStorage({ roamingRoot, localRoot }), storage);
  assert.equal(readFileSync(path.join(storage.runtimeEnv.PRISM_RUN_DATA, "run.json"), "utf8"), "new run state");
  assert.equal(readFileSync(path.join(oldRuntime, "runs-desktop/run.json"), "utf8"), "desktop run");
  assert.equal(readFileSync(path.join(legacy, "Partitions/prism/IndexedDB/workspace"), "utf8"), "chat history");
});

test("smoke profiles start isolated and do not load old account data", () => {
  const base = mkdtempSync(path.join(tmpdir(), "gembot-storage-smoke-"));
  const storage = prepareDesktopStorage({ roamingRoot: base, localRoot: base, isolatedRoot: base });
  assert.equal(storage.profile, path.join(base, "smoke-profile"));
  assert.equal(storage.runtimeEnv.PRISM_APP_CREDENTIALS, path.join(base, "smoke-storage/app-connections"));
  assert.ok(!existsSync(path.join(base, "GemBot Desktop")));
});

