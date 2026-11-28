const { clipboard, ipcMain } = require("electron");
const path = require("node:path");

const titlebarHeight = 40;

function titlebarOptions() {
  return {
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#f3f3f3", symbolColor: "#202020", height: titlebarHeight },
  };
}

function attachTitlebar(window, origin) {
  const trusted = event => event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame &&
    event.senderFrame.url.startsWith(origin + "/");
  const update = (event, colors) => {
    if (!trusted(event)) return;
    if (!/^#[0-9a-f]{6}$/i.test(colors?.background) || !/^#[0-9a-f]{6}$/i.test(colors?.foreground)) return;
    window.setTitleBarOverlay({ color: colors.background, symbolColor: colors.foreground, height: titlebarHeight });
    window.setBackgroundColor(colors.background);
  };
  ipcMain.on("prism:titlebar-colors", update);
  ipcMain.handle("gembot:copy-text", (event, text) => {
    if (!trusted(event) || typeof text !== "string" || text.length > 2_000_000) {
      throw new Error("Clipboard request is not available.");
    }
    clipboard.writeText(text);
  });
  window.once("closed", () => {
    ipcMain.removeListener("prism:titlebar-colors", update);
    ipcMain.removeHandler("gembot:copy-text");
  });
}

module.exports = { titlebarOptions, attachTitlebar, preload: path.join(__dirname, "titlebar-preload.cjs") };
