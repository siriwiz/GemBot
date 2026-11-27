const { ipcMain } = require("electron");

function attachEventBridge(window, origin, getHeaders = () => ({})) {
  const subscriptions = new Map();

  function validSender(event) {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return false;
    try { return new URL(event.senderFrame.url).origin === origin; }
    catch { return false; }
  }

  function stopSubscription(subId) {
    const active = subscriptions.get(subId);
    if (!active) return;
    subscriptions.delete(subId);
    active.controller.abort();
  }

  const onSubscribe = async (event, payload) => {
    if (!validSender(event)) return;
    const { subId, owner, runId, sinceSeq = 0 } = payload || {};
    if (typeof subId !== "string" || typeof owner !== "string" || typeof runId !== "string") return;
    stopSubscription(subId);
    const controller = new AbortController();
    subscriptions.set(subId, { controller });
    try {
      const response = await fetch(origin + "/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin, ...getHeaders() },
        body: JSON.stringify({ action: "run_center", operation: "watch", owner, id: runId, sinceSeq, delta: true }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        if (!window.isDestroyed()) window.webContents.send("gembot:run-event", { subId, type: "bridge_end", status: response.status });
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop();
          for (const line of lines) {
            if (!line || window.isDestroyed()) continue;
            window.webContents.send("gembot:run-event", { subId, line });
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      if (!controller.signal.aborted && !window.isDestroyed()) {
        window.webContents.send("gembot:run-event", { subId, type: "bridge_done" });
      }
    } catch (error) {
      if (!controller.signal.aborted && !window.isDestroyed()) {
        window.webContents.send("gembot:run-event", { subId, type: "bridge_error", error: error.message });
      }
    } finally {
      subscriptions.delete(subId);
    }
  };

  const onUnsubscribe = (event, subId) => {
    if (!validSender(event) || typeof subId !== "string") return;
    stopSubscription(subId);
  };

  ipcMain.on("gembot:watch-subscribe", onSubscribe);
  ipcMain.on("gembot:watch-unsubscribe", onUnsubscribe);
  window.once("closed", () => {
    ipcMain.removeListener("gembot:watch-subscribe", onSubscribe);
    ipcMain.removeListener("gembot:watch-unsubscribe", onUnsubscribe);
    for (const subId of [...subscriptions.keys()]) stopSubscription(subId);
  });
}

module.exports = { attachEventBridge };
