const { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } = require("node:fs");
const path = require("node:path");

const desktopName = "GemBot Desktop";
const skipped = new Set([
  "Cache", "Code Cache", "GPUCache", "GPUPersistentCache", "DawnGraphiteCache", "DawnWebGPUCache",
  "GrShaderCache", "ShaderCache", "Shared Dictionary", "SingletonCookie", "SingletonLock", "SingletonSocket", "LOCK",
]);
const runtimePaths = {
  PRISM_RUN_DATA: "runs-desktop",
  PRISM_APP_CREDENTIALS: "app-connections",
  PRISM_MODEL_CREDENTIALS: "model-credentials",
  PRISM_ROUTER_CREDENTIALS: "openrouter-credentials",
};

function migrateDirectory(source, target) {
  if (source === target || existsSync(target) || !existsSync(source)) return;
  const parent = path.resolve(path.dirname(target));
  mkdirSync(parent, { recursive: true });
  const staging = mkdtempSync(path.join(parent, ".gembot-migration-"));
  try {
    const stagedData = path.join(staging, "data");
    cpSync(source, stagedData, {
      recursive: true,
      filter: file => !skipped.has(path.basename(file)) && !lstatSync(file).isSymbolicLink(),
    });
    try { renameSync(stagedData, target); }
    catch (error) { if (!existsSync(target)) throw error; }
  } finally {
    if (path.dirname(staging) === parent && path.basename(staging).startsWith(".gembot-migration-")) {
      rmSync(staging, { recursive: true, force: true });
    }
  }
}

function prepareDesktopStorage({ roamingRoot, localRoot, legacyProfile, isolatedRoot, env = {} }) {
  const profile = isolatedRoot ? path.join(isolatedRoot, "smoke-profile") : path.join(roamingRoot, desktopName);
  const local = isolatedRoot ? path.join(isolatedRoot, "smoke-storage") : path.join(localRoot, desktopName);
  const legacy = path.join(roamingRoot, "prism-agent-studio");
  if (!isolatedRoot) migrateDirectory(existsSync(legacy) ? legacy : legacyProfile || legacy, profile);
  mkdirSync(profile, { recursive: true });
  const runtimeEnv = {};
  for (const [key, folder] of Object.entries(runtimePaths)) {
    runtimeEnv[key] = env[key] || path.join(local, folder);
    if (!env[key] && !isolatedRoot) {
      migrateDirectory(path.join(localRoot, "Prism Agent Studio", folder), runtimeEnv[key]);
    }
  }
  return { profile, runtimeEnv };
}

module.exports = { prepareDesktopStorage };
