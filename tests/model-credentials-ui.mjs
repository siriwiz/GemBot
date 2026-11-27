import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";

const origin = "http://127.0.0.1:3213";
const owner = randomUUID(), id = randomUUID();
const connection = { id, title: "Credential persistence QA", provider: "custom", url: "https://dummy.invalid/v1", model: "dummy-model" };
const dummy = "dummy-ui-only-" + randomUUID();
const request = async body => {
  const response = await fetch(origin + "/api/agent", { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify({ action: "model_credentials", owner, ...body }) });
  assert.equal(response.ok, true);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response.json();
};
const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext();
const page = await context.newPage();
const errors = [], calls = [];
page.on("pageerror", error => errors.push(error.message));
await context.route("**/api/agent", async route => {
  const body = route.request().postDataJSON();
  calls.push(body.action);
  if (body.action === "model_credentials") return route.continue();
  // Test profile only; no user tasks, native authentication, providers or model quota.
  return route.fulfill({ json: body.action === "app_connections" ? { accounts: [] } : { runs: [], approval: { configured: true, mode: "auto" } } });
});
try {
  await context.addInitScript(({ owner, connection }) => {
    if (!localStorage.getItem("prism.workspace.v1")) localStorage.setItem("prism.workspace.v1", JSON.stringify({ version: 2, config: { provider: "demo", url: "", model: "" }, modelConnections: [connection], defaultModelId: connection.id, chats: [], agents: [], connectors: [] }));
    localStorage.setItem("prism.openrouter.owner", owner);
  }, { owner, connection });
  const keysLoaded = () => page.waitForResponse(response => response.url().endsWith("/api/agent") && response.request().postDataJSON()?.action === "model_credentials" && response.request().postDataJSON()?.operation === "load");
  await Promise.all([keysLoaded(), page.goto(origin, { waitUntil: "domcontentloaded", timeout: 120000 })]);
  const openModels = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Models", exact: true }).click();
    await page.locator(".model-connections").waitFor();
  };
  await openModels();
  const input = page.locator('input[type="password"]').first();
  await input.fill(dummy);
  await page.getByRole("button", { name: "Save connection", exact: true }).click();
  await page.getByText("Connection saved.", { exact: true }).waitFor();
  assert.equal((await request({ operation: "load", connections: [connection] })).keys[id], dummy);
  await Promise.all([keysLoaded(), page.reload({ waitUntil: "domcontentloaded" })]);
  await openModels();
  await page.waitForFunction(expected => document.querySelector('.model-connections input[type="password"]')?.value === expected, dummy);
  const containsSecret = await page.evaluate(async secret => {
    const database = await new Promise(resolve => { const request = indexedDB.open("prism-workspace", 1); request.onsuccess = () => resolve(request.result); });
    const data = await new Promise(resolve => { const request = database.transaction("state").objectStore("state").get("workspace"); request.onsuccess = () => resolve(request.result); });
    database.close();
    return JSON.stringify(data).includes(secret) || Object.values(localStorage).some(value => value.includes(secret));
  }, dummy);
  assert.equal(containsSecret, false);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByText("Base configuration", { exact: true }).last().waitFor();
  assert.deepEqual((await request({ operation: "load", connections: [connection] })).keys, {});
  const forbidden = await fetch(origin + "/api/agent", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://other.invalid", "Sec-Fetch-Site": "cross-site" }, body: JSON.stringify({ action: "model_credentials", operation: "load", owner, connections: [connection] }) });
  assert.equal(forbidden.status, 403);
  assert.equal(calls.includes("chat"), false);
  assert.deepEqual(errors, []);
  const result = { saved: true, restoredAfterReload: true, workspaceContainsKey: false, removed: true, crossSiteDenied: true, modelRequests: 0, pageErrors: errors };
  await writeFile("release/model-credentials-qa.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await request({ operation: "remove", id }).catch(() => {});
  await browser.close();
}
