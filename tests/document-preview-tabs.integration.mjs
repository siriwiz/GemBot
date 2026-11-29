import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const origin = process.env.PRISM_TEST_URL || "http://127.0.0.1:3213";

test("file previews share a tab strip and keep each document draft", { skip: process.platform !== "win32", timeout: 90000 }, async t => {
  const room = { id: randomUUID(), title: "Preview test room", kind: "room", agentId: "prism", mode: "local", projectFolder: "F:\\Preview fixture" };
  const first = { id: randomUUID(), title: "runtime-gate.py", language: "code", content: "def check_page(title):\n    assert title == 'GemBot'\n    return True\n", updatedAt: Date.now(), chatId: room.id };
  const second = { id: randomUUID(), title: "verification.md", language: "markdown", content: "## Verification\n\nAll preview checks passed.", updatedAt: Date.now() + 1, chatId: room.id };
  const messages = [
    { id: randomUUID(), role: "user", at: Date.now(), content: "Check the dashboard and send the verification files." },
    { id: randomUUID(), role: "assistant", at: Date.now() + 1, agentId: "prism", content: "The runtime check and verification report are ready.", events: [{ documentId: first.id, name: "Open code" }, { documentId: second.id, name: "Open report" }] },
  ];
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(12000);

  await page.addInitScript(fixture => {
    if (!sessionStorage.getItem("preview-fixture-seeded")) {
      localStorage.setItem("prism.workspace.v1", JSON.stringify(fixture));
      sessionStorage.setItem("preview-fixture-seeded", "true");
    }
  }, { version: 2, theme: "black", config: { provider: "demo" }, chats: [{ ...room, messages }], active: room.id, agents: [], connectors: [], documents: [first, second] });
  await page.route("**/api/agent", route => {
    const req = route.request().postDataJSON();
    if (req?.action === "run_center") return route.fulfill({ json: { runs: [], approval: { configured: true, mode: "auto" } } });
    if (req?.operation === "skills_scan") return route.fulfill({ json: { folder: { id: "fixture-skills", isDefault: true }, skills: [] } });
    if (req?.action === "local_work") {
      if (req.operation === "open") return route.fulfill({ json: { grant: "preview-grant" } });
      if (req.tool === "list_files") return route.fulfill({ json: { items: [{ path: "data.csv", type: "file", size: 16 }] } });
      if (req.tool === "publish_artifact") return route.fulfill({ json: { content: "name,total\nBKK,2" } });
      return route.fulfill({ json: {} });
    }
    return route.continue();
  });
  await page.goto(origin, { waitUntil: "domcontentloaded" });

  const dock = page.getByRole("complementary", { name: "Document preview" });
  const strip = page.getByRole("tablist", { name: "Open previews" });
  const pane = page.getByRole("tabpanel");
  const open = title => page.getByRole("button", { name: "Open " + title + " in Canvas" }).click();
  const fileTab = title => strip.getByRole("tab", { name: title, exact: true });

  await open(first.title);
  await fileTab(first.title).waitFor();
  assert.equal(await dock.getByRole("combobox", { name: "Document", exact: true }).count(), 0);
  assert.equal(await dock.getByText("Ask an agent to edit the selection").count(), 0);
  assert.equal(await page.locator(".main > .document-preview-dock").count(), 1);
  const header = await page.locator(".workspace-topbar").boundingBox();
  const preview = await dock.boundingBox();
  assert.ok(header && preview);
  assert.ok(Math.abs(header.y - preview.y) <= 2, "Preview must start alongside the chat header.");
  assert.ok(Math.abs(header.x + header.width - preview.x) <= 2, "Chat header must stop at the preview column.");
  const previewHeader = await dock.locator(".dock-top").boundingBox();
  assert.ok(Math.abs(header.height - previewHeader.height) <= 2, "The two header rows should align.");
  await dock.getByRole("button", { name: "Expand preview" }).click();
  assert.ok((await dock.boundingBox()).width > preview.width);
  await dock.getByRole("button", { name: "Restore width" }).click();
  assert.ok(await pane.getByText("check_page", { exact: false }).count() > 0);

  await pane.getByRole("button", { name: "Editor", exact: true }).click();
  const changed = first.content + "# Keep this draft\n";
  await pane.getByRole("textbox", { name: "Canvas editor" }).fill(changed);
  await open(second.title);
  assert.equal(await strip.getByRole("tab").count(), 2);
  assert.equal(await fileTab(second.title).getAttribute("aria-selected"), "true");
  await pane.getByText("All preview checks passed.").waitFor();
  await open(second.title);
  assert.equal(await strip.getByRole("tab").count(), 2);
  await fileTab(second.title).focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await fileTab(first.title).getAttribute("aria-selected"), "true");
  assert.equal(await pane.getByRole("textbox", { name: "Canvas editor" }).inputValue(), changed);

  page.once("dialog", dialog => dialog.dismiss());
  await strip.getByRole("button", { name: "Close " + first.title }).click();
  assert.equal(await strip.getByRole("tab").count(), 2);
  await dock.getByRole("button", { name: "Close preview", exact: true }).click();
  await dock.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Show preview tabs" }).click();
  assert.equal(await pane.getByRole("textbox", { name: "Canvas editor" }).inputValue(), changed);
  await pane.getByRole("button", { name: "Save version" }).click();
  await pane.getByRole("button", { name: "Versions", exact: true }).click();
  await pane.getByRole("button", { name: "Restore to editor" }).waitFor();
  await pane.getByRole("button", { name: "Preview", exact: true }).click();
  if (process.env.PRISM_PREVIEW_SCREENSHOT) await page.screenshot({ path: process.env.PRISM_PREVIEW_SCREENSHOT });

  await page.setViewportSize({ width: 430, height: 900 });
  const narrowHeader = await page.locator(".workspace-topbar").boundingBox();
  const narrowDock = await dock.boundingBox();
  assert.ok(narrowHeader && narrowDock && narrowDock.y >= narrowHeader.y + narrowHeader.height);
  assert.ok(Math.abs(narrowDock.width - narrowHeader.width) <= 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.setViewportSize({ width: 1440, height: 900 });
  await strip.getByRole("button", { name: "Close " + first.title }).click();
  assert.equal(await fileTab(second.title).getAttribute("aria-selected"), "true");

  await page.getByRole("button", { name: "Drive", exact: true }).click();
  await page.getByRole("navigation", { name: "Linked workspaces" }).getByRole("button", { name: room.title }).click();
  await page.getByRole("button", { name: /data\.csv/ }).click();
  await fileTab("data.csv").waitFor();
  assert.equal(await strip.getByRole("tab").count(), 2);
  await pane.getByText("BKK", { exact: true }).waitFor();
  await pane.getByRole("button", { name: "Save document" }).click();
  await pane.getByRole("button", { name: "Versions", exact: true }).waitFor();
  assert.equal(await strip.getByRole("tab").count(), 2, "The saved Canvas document replaces its file preview tab.");
  assert.deepEqual(errors, []);
});
