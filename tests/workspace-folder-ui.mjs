import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const results = [];
try {
  for (const [theme, width, kind] of [["white", 1400, "room"], ["black", 1400, "agent"], ["white", 390, "new"]]) {
    const context = await browser.newContext({ viewport: { width, height: 920 } });
    const page = await context.newPage(), errors = [], calls = [];
    const id = randomUUID();
    page.on("pageerror", error => errors.push(error.message));
    await context.addInitScript(({ id, theme, kind }) => {
      if (localStorage.getItem("prism.workspace.v1")) return;
      const chat = { id, title: "Folder picker QA", agentId: "prism", kind: kind === "agent" ? "chat" : "room", direct: kind === "agent", messages: [], mode: "local", projectFolder: "F:\\Bot" };
      localStorage.setItem("prism.workspace.v1", JSON.stringify({ version: 2, theme, config: { provider: "demo", url: "", model: "" }, chats: kind === "new" ? [] : [chat], active: kind === "new" ? null : id, agents: [], connectors: [], modelConnections: [] }));
    }, { id, theme, kind });
    let cancel = true;
    await context.route("**/api/agent", async route => {
      const body = route.request().postDataJSON(); calls.push(body.action + ":" + body.operation);
      if (body.action === "local_work" && body.operation === "choose_folder") return route.fulfill({ json: cancel ? { canceled: true } : { root: "F:\\Bot\\prism-agent-studio" } });
      if (body.action === "local_work" && body.operation === "check") return route.continue();
      return route.fulfill({ json: body.action === "app_connections" ? { accounts: [] } : { runs: [], approval: { configured: true, mode: "auto" } } });
    });
    await Promise.all([page.waitForResponse(response => response.url().endsWith("/api/agent") && response.request().postDataJSON()?.action === "app_connections"), page.goto("http://127.0.0.1:3213", { waitUntil: "domcontentloaded", timeout: 120000 })]);
    const trigger = page.getByRole("button", { name: "Choose workspace folder", exact: true });
    await trigger.click();
    const popup = page.getByRole("dialog", { name: "Workspace folder", exact: true });
    await popup.waitFor({ state: "visible" });
    const bounds = await popup.boundingBox();
    assert.ok(bounds.width <= 314 && bounds.x >= 0 && bounds.x + bounds.width <= width);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 920);
    assert.equal(await page.getByRole("dialog").count(), 1);
    await page.screenshot({ path: `release/folder-popup-${theme}-${width}.png` });
    await popup.getByRole("button", { name: "Choose folder…", exact: true }).click();
    await popup.getByRole("button", { name: "Choose folder…", exact: true }).waitFor();
    assert.equal(await popup.isVisible(), true);
    await page.keyboard.press("Escape");
    await popup.waitFor({ state: "hidden" });
    await trigger.click();
    await popup.getByRole("button", { name: "Enter a path", exact: true }).click();
    await popup.getByRole("textbox", { name: "Folder path" }).fill("F:\\this-folder-does-not-exist-qa-" + id);
    await popup.getByRole("button", { name: "Use folder", exact: true }).click();
    await popup.getByRole("alert").waitFor();
    assert.equal(await popup.isVisible(), true);
    cancel = false;
    await popup.getByRole("button", { name: "Choose folder…", exact: true }).click();
    await popup.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Choose workspace folder", exact: true }).filter({ hasText: "F:\\Bot\\prism-agent-studio" }).waitFor();
    await page.waitForFunction(async () => {
      const database = await new Promise(resolve => { const request = indexedDB.open("prism-workspace", 1); request.onsuccess = () => resolve(request.result); });
      const workspace = await new Promise(resolve => { const request = database.transaction("state").objectStore("state").get("workspace"); request.onsuccess = () => resolve(request.result); });
      database.close();
      return workspace?.chats.some(chat => chat.id === workspace.active && chat.projectFolder === "F:\\Bot\\prism-agent-studio");
    });
    await page.waitForTimeout(250);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Choose workspace folder", exact: true }).filter({ hasText: "F:\\Bot\\prism-agent-studio" }).waitFor();
    assert.deepEqual(errors, []);
    assert.equal(calls.some(value => value.startsWith("chat:")), false);
    results.push({ theme, width, kind, compact: true, canceledWithoutChanges: true, invalidPathStayedOpen: true, selectionPersisted: true, pageErrors: errors, nativeDialog: "mocked; real local path validation exercised" });
    await context.close();
  }
  await writeFile("release/folder-picker-qa.json", JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results));
} finally { await browser.close(); }
