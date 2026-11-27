const { titlebarOptions, attachTitlebar, preload } = require("./titlebar.cjs");
const { attachEventBridge } = require("./event-bridge.cjs");
const { app, BrowserWindow, dialog, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const path = require("node:path");

const project = path.resolve(__dirname, "..");
const previewPort = Number(process.env.PRISM_PREVIEW_PORT || 3213);
const origin = "http://127.0.0.1:" + previewPort;
let server;
let window;
let startupError;
let output = "";

app.setPath("userData", path.join(app.getPath("appData"), "Prism Dev Preview"));
const ownsInstance = app.requestSingleInstanceLock();
if (!ownsInstance) app.quit();
app.on("second-instance", () => {
  if (window?.isMinimized()) window.restore();
  window?.show();
  window?.focus();
});
app.on("before-quit", () => server?.kill());
app.on("window-all-closed", () => app.quit());

async function launch() {
  // Only this process owns the dev server. Never attach to an unknown listener.
  const net = require("node:net");
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", () => reject(new Error(`Port ${previewPort} is already in use. Close the other dev preview first.`)));
    probe.listen(previewPort, "127.0.0.1", () => probe.close(resolve));
  });
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(previewPort)], {
    cwd: project,
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PRISM_DEV_PREVIEW: "1", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.on("error", error => { startupError = error; });
  server.on("exit", code => { startupError = new Error(`Dev server exited (${code}). ${output}`); });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { output = (output + chunk).slice(-4000); });
  const deadline = Date.now() + 120000;
  let ready = false;
  while (Date.now() < deadline) {
    if (startupError) throw startupError;
    try {
      const response = await fetch(origin, { signal: AbortSignal.timeout(2000) });
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  if (!ready) throw new Error(`Dev preview did not become ready. ${output}`);
  const previewSession = session.fromPartition("persist:prism-dev-preview");
  previewSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  previewSession.setPermissionCheckHandler(() => false);
  window = new BrowserWindow({
    ...titlebarOptions(),
    width: 1380, height: 920, minWidth: 390, minHeight: 620,
    show: false, title: "GemBot · Fast Harness Preview", icon: path.join(__dirname, "prism.ico"), autoHideMenuBar: true,
    webPreferences: { preload, session: previewSession, nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  attachTitlebar(window, origin);
  attachEventBridge(window, origin);
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.once("ready-to-show", () => { if (!process.env.PRISM_PREVIEW_CHECK) window.show(); });
  await window.loadURL(origin);
  if (!process.env.PRISM_PREVIEW_CHECK) window.show();
  if (process.env.PRISM_PREVIEW_CHECK) {
    const result = await window.webContents.executeJavaScript("({title:document.title,url:location.href,root:!!document.querySelector('.studio')})");
    writeFileSync(process.env.PRISM_PREVIEW_CHECK, JSON.stringify(result));
    app.quit();
  }
}
if (ownsInstance) app.whenReady().then(launch).catch(error => {
  if (process.env.PRISM_PREVIEW_CHECK) writeFileSync(process.env.PRISM_PREVIEW_CHECK, JSON.stringify({ error: error.message }));
  else dialog.showErrorBox("GemBot Dev Preview", error.message);
  app.quit();
});
