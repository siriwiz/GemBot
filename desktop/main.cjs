const { titlebarOptions, attachTitlebar, preload } = require("./titlebar.cjs");
const { attachEventBridge } = require("./event-bridge.cjs");
const { prepareDesktopStorage } = require("./storage.cjs");
const { app, BrowserWindow, dialog, Menu, nativeImage, session, shell, Tray } = require("electron");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { writeFileSync } = require("node:fs");
const path = require("node:path");

const port = process.env.PRISM_SMOKE_LOG ? Number(process.env.PRISM_SMOKE_PORT || 3212) : 3211;
const origin = "http://127.0.0.1:" + port;
const secret = randomBytes(32).toString("hex");
const smokeLog = process.env.PRISM_SMOKE_LOG;
let storage;
let storageError;
try {
  storage = prepareDesktopStorage({
    roamingRoot: app.getPath("appData"), localRoot: process.env.LOCALAPPDATA || app.getPath("appData"),
    legacyProfile: app.getPath("userData"), isolatedRoot: smokeLog ? path.dirname(path.resolve(smokeLog)) : undefined,
    env: process.env,
  });
  app.setPath("userData", storage.profile);
  app.setPath("sessionData", storage.profile);
} catch (error) { storageError = error; }
let server;
let window;
let tray;
let quitting = false;
let exitError;
let serverOutput = "";

if (!app.requestSingleInstanceLock()) app.quit();

app.on("second-instance", () => {
  if (window?.isMinimized()) window.restore();
  window?.show();
  window?.focus();
});

app.on("before-quit", () => { quitting = true; server?.kill(); });
app.on("window-all-closed", () => { if (!tray) app.quit(); });

async function startServer() {
  if (storageError) throw new Error("GemBot could not prepare its desktop storage. Your original data is still in its previous folder.", { cause: storageError });
  const directory = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "..", ".next", "standalone");
  const googleClientFile = app.isPackaged ? path.join(directory, "gembot-google-desktop.json") : process.env.GEMBOT_GOOGLE_DESKTOP_OAUTH_FILE;
  server = spawn(process.execPath, [path.join(directory, "server.js")], {
    cwd: directory,
    windowsHide: true,
    env: { ...process.env, ...storage.runtimeEnv, NODE_ENV: "production", ELECTRON_RUN_AS_NODE: "1", HOSTNAME: "127.0.0.1", PORT: String(port), NEXT_TELEMETRY_DISABLED: "1", PRISM_DESKTOP_SECRET: secret, GEMBOT_GOOGLE_DESKTOP_OAUTH_FILE: googleClientFile || "", GEMBOT_GOOGLE_OAUTH_BROKER_URL: app.isPackaged ? "" : process.env.GEMBOT_GOOGLE_OAUTH_BROKER_URL || "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.on("error", error => { exitError = error; });
  server.on("exit", code => { exitError = new Error("Local server exited (" + code + "). " + serverOutput); });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { serverOutput = (serverOutput + chunk.toString()).slice(-2000); });
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (exitError) throw exitError;
    try {
      const response = await fetch(origin + "/api/agent", { headers: { "x-prism-desktop": secret }, signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).app === "prism-agent-studio") return;
    } catch { /* The local server is starting. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("The local server did not become ready. " + serverOutput);
}

async function launch() {
  await startServer();
  const prismSession = session.fromPartition("persist:prism");
  prismSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  prismSession.setPermissionCheckHandler(() => false);
  prismSession.webRequest.onBeforeSendHeaders({ urls: [origin + "/api/agent*"] }, (details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, "x-prism-desktop": secret } });
  });
  window = new BrowserWindow({
    ...titlebarOptions(),
    width: 1380,
    height: 920,
    minWidth: 390,
    minHeight: 620,
    show: false,
    backgroundColor: "#f3f3f3",
    autoHideMenuBar: true,
    title: "GemBot",
    icon: path.join(__dirname, "prism.ico"),
    webPreferences: { preload, session: prismSession, nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  attachTitlebar(window, origin);
  attachEventBridge(window, origin, () => ({ "x-prism-desktop": secret }));
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  if (!smokeLog) {
    window.once("ready-to-show", () => window.show());
    const serverDirectory = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "..", ".next", "standalone");
    const icon = nativeImage.createFromPath(path.join(serverDirectory, "public", "prism.png"));
    if (!icon.isEmpty()) {
      tray = new Tray(icon.resize({ width: 20, height: 20 }));
      tray.setToolTip("GemBot");
      tray.setContextMenu(Menu.buildFromTemplate([{ label: "Open GemBot", click: () => window.show() }, { label: "Quit GemBot", click: () => app.quit() }]));
      tray.on("double-click", () => window.show());
      window.on("close", event => { if (!quitting) { event.preventDefault(); window.hide(); } });
    }
  }
  await window.loadURL(origin);
  if (smokeLog) {
    const result = await window.webContents.executeJavaScript(`(async () => {
      const response = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'chat', config: { provider: 'demo' }, messages: [{ role: 'user', content: 'hello' }] }) });
      const body = await response.text();
      const apps = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'app_connections', operation: 'list', owner: crypto.randomUUID() }) });
      const connections = await apps.json();
      return { title: document.title, response: response.status, streamed: body.includes('"type":"done"') && body.includes('"type":"text"'), googleManaged: connections.clients?.google?.managed === true };
    })()`);
    writeFileSync(smokeLog, JSON.stringify(result), "utf8");
    server.kill();
    app.exit(result.streamed ? 0 : 1);
  }
}

app.whenReady().then(launch).catch(error => {
  if (smokeLog) writeFileSync(smokeLog, JSON.stringify({ error: error.message }), "utf8");
  else dialog.showErrorBox("GemBot could not start", error.message);
  app.quit();
});
