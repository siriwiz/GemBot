const { contextBridge, ipcRenderer } = require("electron");

const listeners = new Map();
let nextSubId = 1;

ipcRenderer.on("gembot:run-event", (_event, packet) => {
  const handler = packet && listeners.get(packet.subId);
  if (handler) handler(packet);
});

contextBridge.exposeInMainWorld("prismTitlebar", {
  setColors: (background, foreground) => ipcRenderer.send("prism:titlebar-colors", { background, foreground }),
});

contextBridge.exposeInMainWorld("gembotBridge", {
  isElectron: true,
  writeClipboardText: text => ipcRenderer.invoke("gembot:copy-text", text),
  watchRun({ owner, runId, sinceSeq = 0, onPacket, onEnd, onError }) {
    const subId = "sub_" + (nextSubId++);
    listeners.set(subId, message => {
      if (message.line) {
        try { onPacket?.(JSON.parse(message.line)); } catch {}
        return;
      }
      if (message.type === "bridge_done" || message.type === "bridge_end") {
        listeners.delete(subId);
        onEnd?.();
      } else if (message.type === "bridge_error") {
        listeners.delete(subId);
        onError?.(new Error(message.error || "Stream ended"));
      }
    });
    ipcRenderer.send("gembot:watch-subscribe", { subId, owner, runId, sinceSeq });
    return () => {
      if (!listeners.has(subId)) return;
      listeners.delete(subId);
      ipcRenderer.send("gembot:watch-unsubscribe", subId);
    };
  },
});
