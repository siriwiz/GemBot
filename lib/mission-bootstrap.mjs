export function scheduleMissionRecovery() {
  const started = Symbol.for("prism.missionRecovery");
  if (globalThis[started]) return;
  globalThis[started] = true;
  let recovering = false;
  async function recover() {
    if (recovering) return;
    recovering = true;
    try {
      const headers = { "Content-Type": "application/json" };
      if (process.env.PRISM_DESKTOP_SECRET) headers["x-prism-desktop"] = process.env.PRISM_DESKTOP_SECRET;
      await fetch("http://127.0.0.1:" + (process.env.PORT || 3210) + "/api/agent", {
        method: "POST", headers, body: JSON.stringify({ action: "run_center", operation: "recover_missions" }),
        signal: AbortSignal.timeout(3000),
      });
    } catch { /* The listener may still be starting. */ }
    finally { recovering = false; }
  }
  setTimeout(recover, 500).unref();
  setInterval(recover, 4000).unref();
}

