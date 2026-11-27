import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createGoogleAuthWorker } from "../cloudflare/google-auth-worker.mjs";
import { createAppConnections } from "../lib/app-connections.mjs";
import { appConnector, appToolDefinitions } from "../lib/app-services.mjs";
import { validateToolArguments } from "../lib/tool-arguments.mjs";

test("a fresh GemBot workspace uses the Worker to connect and refresh without a packaged Google secret", async () => {
  const origin = "https://auth.gembot.test";
  const serverOnly = "simulated-web-client-secret";
  const clientId = "fixture.apps.googleusercontent.com";
  const env = { GEMBOT_BROKER_ORIGIN: origin, GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: " " + serverOnly + "\n", GEMBOT_BROKER_KEY: randomBytes(32).toString("base64url") };
  let now = 1_800_000_000_000;
  const googleCalls = [];
  let tokenReply = "accepted";
  const scope = (name) => "https://www.googleapis.com/auth/" + name;
  const allScopes = ["gmail.readonly", "gmail.compose", "drive.readonly", "drive.file",
    "spreadsheets.readonly", "documents.readonly", "calendar.readonly", "calendar.events"].map(scope);
  let scopes = [scope("gmail.readonly"), scope("calendar.readonly")].join(" ");
  const worker = createGoogleAuthWorker(async (url, options) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(options.redirect, "manual");
    assert.equal(options.body.get("client_secret"), serverOnly);
    assert.equal(options.body.get("client_id"), clientId);
    const grant = options.body.get("grant_type");
    googleCalls.push(grant);
    if (grant === "authorization_code") {
      assert.equal(options.body.get("code"), "simulated-code");
      assert.equal(options.body.get("redirect_uri"), origin + "/oauth/google/callback");
      assert.ok(options.body.get("code_verifier"));
      if (tokenReply === "redirect") return Response.redirect("https://unexpected.example.test/token", 307);
      if (tokenReply === "invalid_client") {
        return Response.json({ error: "invalid_client", error_description: "simulated upstream private detail" }, { status: 401 });
      }
      return Response.json({ access_token: "simulated-access-token", refresh_token: "simulated-refresh", expires_in: 3600, scope: scopes });
    }
    assert.equal(options.body.get("refresh_token"), "simulated-refresh");
    return Response.json({ access_token: "fresh-access-token", expires_in: 3600 });
  }, () => now);
  const request = (url, method, data) => worker.fetch(new Request(url, { method, ...(data ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {}) }), env);
  const badStart = await request(origin + "/oauth/google/start", "POST", {
    state: randomBytes(32).toString("base64url"), challenge: randomBytes(32).toString("base64url"),
    redirectUri: "https://other.example/", services: ["gmail"],
  });
  assert.equal(badStart.status, 400);

  let current = { clients: { google: { clientId: "old", clientSecret: "old-desktop-key" } }, accounts: [] };
  const requests = [];
  const store = {
    async read() { return structuredClone(current); },
    async update(_owner, transaction) { const value = await this.read(); const result = await transaction(value); current = value; return result; },
  };
  const apps = createAppConnections({
    store, flows: new Map(), clock: () => now,
    loadGoogleClient: async () => ({ brokerUrl: origin, desktop: true }),
    fetcher: async (url, options) => {
      requests.push(url);
      if (url.startsWith(origin + "/")) {
        assert.ok(!options.body.includes(serverOnly));
        return worker.fetch(new Request(url, options), env);
      }
      if (url.includes("userinfo")) return Response.json({ email: "fixture@example.test" });
      const target = new URL(url);
      if (target.pathname === "/drive/v3/files" && options.method === "POST") {
        const meta = JSON.parse(options.body);
        if (meta.mimeType === "application/vnd.google-apps.folder") {
          assert.equal(meta.name, "GemBot test folder");
          return Response.json({ id: "test-folder", ...meta });
        }
        assert.deepEqual(meta, { name: "Blank notes", mimeType: "application/vnd.google-apps.document", parents: ["test-folder"] });
        return Response.json({ id: "blank-notes", ...meta });
      }
      if (target.pathname === "/upload/drive/v3/files") {
        assert.equal(options.method, "POST");
        assert.equal(target.searchParams.get("uploadType"), "multipart");
        assert.match(options.headers["Content-Type"], /^multipart\/related; boundary=gembot_/);
        const boundary = options.headers["Content-Type"].split("boundary=")[1];
        const [metadata, media] = options.body.split("--" + boundary).slice(1, 3);
        const meta = JSON.parse(metadata.split("\r\n\r\n")[1]);
        if (meta.mimeType === "application/vnd.google-apps.document") {
          assert.deepEqual(meta, { name: "Status update", mimeType: "application/vnd.google-apps.document", parents: ["test-folder"] });
          assert.match(media, /^(\r\n)Content-Type: text\/plain; charset=UTF-8\r\n\r\n/);
          assert.ok(media.endsWith("สรุปรายงาน\nบรรทัดที่สอง\r\n"));
          return Response.json({ id: "native-doc", ...meta });
        }
        assert.match(options.body, /"name":"notes.txt"/);
        assert.match(options.body, /first version/);
        return Response.json({ id: "sample", webViewLink: "https://drive.google.com/open?id=sample" });
      }
      if (target.pathname.startsWith("/drive/v3/files/")) {
        return Response.json({ id: "sample", mimeType: "text/plain", isAppAuthorized: !target.pathname.endsWith("/unselected") });
      }
      if (target.pathname === "/upload/drive/v3/files/sample") {
        assert.equal(options.method, "PATCH");
        assert.equal(target.searchParams.get("uploadType"), "media");
        assert.equal(options.body, "second version");
        return Response.json({ id: "sample" });
      }
      if (target.hostname === "docs.googleapis.com") {
        assert.equal(target.searchParams.get("includeTabsContent"), "true");
        return Response.json({ tabs: [{ documentTab: { body: { content: [{ paragraph: { elements: [{ textRun: { content: "Example text" } }] } }] } } }] });
      }
      if (target.hostname === "sheets.googleapis.com") {
        assert.match(decodeURIComponent(target.pathname), /Work Items!A1:B2/);
        return Response.json({ range: "Work Items!A1:B2", values: [["Project", 2]] });
      }
      if (target.pathname.startsWith("/calendar/v3/calendars/primary/events")) {
        assert.ok(["POST", "PATCH"].includes(options.method));
        const data = JSON.parse(options.body);
        assert.equal(data.start.dateTime, "2026-12-01T09:00:00+07:00");
        return Response.json({ id: "event-1" });
      }
      assert.equal(options.headers.Authorization, "Bearer fresh-access-token");
      return Response.json({ items: [] });
    },
  });
  const owner = randomUUID();
  const execute = (operation, fields = {}) => apps.action({ owner, operation, ...fields }, "http://127.0.0.1:3213");
  assert.deepEqual((await execute("list")).clients.google, { configured: true, managed: true });
  const start = await execute("connect_google", { services: ["gmail", "drive", "calendar"] });
  const authorize = new URL(start.url);
  assert.equal(authorize.hostname, "accounts.google.com");
  assert.equal(authorize.searchParams.get("client_secret"), null);
  assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
  assert.deepEqual(new Set(authorize.searchParams.get("scope").split(" ")), new Set(["openid", "email", ...allScopes]));
  const callback = new URL(authorize.searchParams.get("redirect_uri"));
  callback.search = new URLSearchParams({ code: "simulated-code", state: authorize.searchParams.get("state") });
  const redirect = await request(callback, "GET");
  assert.equal(redirect.status, 303);
  const local = new URL(redirect.headers.get("location"));
  assert.equal(local.origin, start.redirectUri);
  assert.equal(local.searchParams.get("state"), start.flow);
  assert.equal(local.searchParams.get("code"), null);
  const ticket = local.searchParams.get("ticket");
  const mismatch = await request(origin + "/oauth/google/redeem", "POST", { ticket, verifier: randomBytes(32).toString("base64url") });
  assert.equal(mismatch.status, 403);
  assert.equal(googleCalls.length, 0);
  tokenReply = "redirect";
  assert.equal((await fetch(local)).status, 400);
  assert.equal((await execute("status", { flow: start.flow })).status, "failed");
  assert.deepEqual(current.accounts, []);

  async function tryAgain() {
    const fresh = await execute("connect_google", { services: ["gmail", "drive", "calendar"] });
    const authorize = new URL(fresh.url);
    const callback = new URL(authorize.searchParams.get("redirect_uri"));
    callback.search = new URLSearchParams({ code: "simulated-code", state: authorize.searchParams.get("state") });
    const redirect = await request(callback, "GET");
    return { flow: fresh.flow, page: await fetch(redirect.headers.get("location")) };
  }

  tokenReply = "invalid_client";
  const declined = await tryAgain();
  assert.equal(declined.page.status, 400);
  const failurePage = await declined.page.text();
  assert.match(failurePage, /Google rejected the Web OAuth client/);
  assert.doesNotMatch(failurePage, /simulated upstream private detail/);

  tokenReply = "accepted";
  const accepted = await tryAgain();
  assert.equal(accepted.page.status, 200);
  const successPage = await accepted.page.text();
  assert.match(successPage, /<title>Google connected . GemBot<\/title>/u);
  assert.match(successPage, /rel="icon" type="image\/svg\+xml"/);
  assert.match(successPage, /<img src="data:image\/svg\+xml;base64,/);
  assert.match(accepted.page.headers.get("content-security-policy"), /style-src .sha256-/);
  assert.equal((await execute("status", { flow: accepted.flow })).status, "connected");
  const connected = await execute("list");
  assert.deepEqual(connected.accounts.map(account => account.service), ["gmail", "calendar"]);
  assert.ok(current.accounts.every(account => account.refreshToken !== "simulated-refresh"));
  now += 3_601_000;
  const calendar = connected.accounts.find(account => account.service === "calendar");
  await apps.invoke(appConnector(calendar, owner), "list_calendars", {});
  assert.deepEqual(googleCalls, ["authorization_code", "authorization_code", "authorization_code", "refresh_token"]);
  assert.ok(requests.includes(origin + "/oauth/google/refresh"));
  assert.equal(appConnector(calendar, owner).tools.some(tool => tool.name === "create_event"), false);

  // Additional scopes may be declined individually without losing the base service.
  scopes = [...scopes.split(" "), scope("drive.readonly")].join(" ");
  assert.equal((await tryAgain()).page.status, 200);
  const readonly = (await execute("list")).accounts;
  const previousDrive = readonly.find(account => account.service === "drive");
  const before = requests.length;
  await assert.rejects(apps.invoke(appConnector(previousDrive, owner), "create_file", { name: "notes.txt", content: "first version" }), /not enabled/);
  await assert.rejects(apps.invoke(appConnector(previousDrive, owner), "create_folder", { name: "test" }), /not enabled/);
  await assert.rejects(apps.invoke(appConnector(previousDrive, owner), "create_google_doc", { name: "test", content: "" }), /not enabled/);
  assert.equal(requests.length, before);

  scopes = allScopes.join(" ");
  assert.equal((await tryAgain()).page.status, 200);
  const upgraded = (await execute("list")).accounts;
  assert.deepEqual(upgraded.map(account => account.id), readonly.map(account => account.id));
  assert.equal(upgraded.find(account => account.service === "gmail").draftAccess, true);
  const drive = appConnector(upgraded.find(account => account.service === "drive"), owner);
  for (const name of ["create_folder", "create_google_doc"]) {
    assert.equal(appToolDefinitions(drive, 0).find(tool => tool.externalName === name)?.approval, true);
  }
  const folder = await apps.invoke(drive, "create_folder", { name: "GemBot test folder" });
  assert.equal(folder.mimeType, "application/vnd.google-apps.folder");
  assert.equal(folder.webViewLink, "https://drive.google.com/drive/folders/test-folder");
  const doc = await apps.invoke(drive, "create_google_doc", { name: "Status update", content: "สรุปรายงาน\nบรรทัดที่สอง", folderId: folder.id });
  assert.equal(doc.mimeType, "application/vnd.google-apps.document");
  assert.deepEqual(doc.parents, [folder.id]);
  assert.equal(doc.webViewLink, "https://docs.google.com/document/d/native-doc/edit");
  const blank = await apps.invoke(drive, "create_google_doc", { name: "Blank notes", content: "", folderId: folder.id });
  assert.equal(blank.id, "blank-notes");
  assert.equal((await apps.invoke(drive, "create_file", { name: "notes.txt", content: "first version" })).id, "sample");
  assert.equal((await apps.invoke(drive, "update_file", { fileId: "sample", content: "second version" })).id, "sample");
  await assert.rejects(apps.invoke(drive, "update_file", { fileId: "unselected", content: "third version" }), /authorized/);
  assert.equal((await apps.invoke(drive, "read_google_doc", { fileId: "doc-id" })).text, "Example text");
  assert.deepEqual((await apps.invoke(drive, "read_sheet_range", { fileId: "sheet-id", range: "Work Items!A1:B2" })).values, [["Project", 2]]);
  const writableCalendar = appConnector(upgraded.find(account => account.service === "calendar"), owner);
  const times = { start: "2026-12-01T09:00:00+07:00", end: "2026-12-01T10:00:00+07:00" };
  assert.equal((await apps.invoke(writableCalendar, "create_event", { title: "Example", ...times })).id, "event-1");
  assert.equal((await apps.invoke(writableCalendar, "reschedule_event", { eventId: "event-1", ...times })).id, "event-1");
});


test("Google Workspace tools create and fill native Sheets and run granted service mutations", async () => {
  const owner = randomUUID();
  const account = (service, scopes, options = {}) => ({
    id: randomUUID(), service, label: "fixture@example.test", accessToken: "fixture-only",
    scope: scopes.map(scope => "https://www.googleapis.com/auth/" + scope).join(" "), ...options
  });
  const drive = account("drive", ["drive.readonly", "drive.file", "documents.readonly", "spreadsheets.readonly"]);
  const calendar = account("calendar", ["calendar.readonly", "calendar.events"]);
  const gmail = account("gmail", ["gmail.readonly", "gmail.compose"], { draftAccess: true });
  const readonly = account("drive", ["drive.readonly", "spreadsheets.readonly"]);
  const readonlyMail = account("gmail", ["gmail.readonly"]);
  const calls = [];
  const app = createAppConnections({
    store: { async read() { return { accounts: [drive, calendar, gmail, readonly, readonlyMail] }; } },
    flows: new Map(),
    fetcher: async (url, options) => {
      const target = new URL(url);
      const body = options.body ? JSON.parse(options.body) : undefined;
      calls.push({ target, method: options.method, body });
      assert.equal(options.headers.Authorization, "Bearer fixture-only");

      if (target.pathname === "/drive/v3/files" && options.method === "POST") {
        return Response.json({ id: "new-sheet", ...body });
      }
      if (target.pathname === "/drive/v3/files/item-1") {
        return Response.json({ id: "item-1", parents: options.method === "PATCH" ? ["folder-1"] : ["old-folder"] });
      }
      if (target.pathname === "/v4/spreadsheets/new-sheet:batchUpdate") {
        return Response.json({ replies: [{ addSheet: { properties: { sheetId: 2, title: "Orders" } } }] });
      }
      if (target.pathname === "/v4/spreadsheets/new-sheet") {
        return Response.json({ sheets: [{ properties: { sheetId: 2, title: "Orders" } }] });
      }
      if (target.pathname.includes("/values/")) return Response.json({ updatedRange: "Orders!A1:B2", updatedCells: 4 });
      if (target.pathname === "/v1/documents/doc-1:batchUpdate") return Response.json({ documentId: "doc-1" });
      if (target.pathname === "/gmail/v1/users/me/drafts" && options.method === "GET") {
        return Response.json({ drafts: [{ id: "draft-1" }] });
      }
      if (target.pathname === "/gmail/v1/users/me/drafts/draft-1") {
        if (options.method === "GET") return Response.json({
          id: "draft-1",
          message: { payload: { headers: [{ name: "To", value: "fixture@example.test" }] }, snippet: "Draft" },
        });
        return Response.json({ id: "draft-1" });
      }
      if (target.pathname === "/gmail/v1/users/me/drafts/send") return Response.json({ id: "mock-sent-1" });
      if (target.pathname === "/calendar/v3/calendars/primary/events/event-1") return Response.json({ id: "event-1", ...body });
      assert.fail("Unexpected Google endpoint " + target.pathname);
    },
  });
  const invoke = (binding, name, args) => app.invoke(appConnector(binding, owner), name, args);

  const sheet = await invoke(drive, "create_google_sheet", { name: "Sales", folderId: "folder-1" });
  assert.equal(sheet.mimeType, "application/vnd.google-apps.spreadsheet");
  assert.deepEqual(sheet.parents, ["folder-1"]);
  assert.equal(sheet.webViewLink, "https://docs.google.com/spreadsheets/d/new-sheet/edit");
  const fileId = sheet.id;
  await invoke(drive, "add_sheet_tab", { fileId, name: "Orders" });
  assert.deepEqual(calls.at(-1).body.requests, [{ addSheet: { properties: { title: "Orders" } } }]);
  assert.equal((await invoke(drive, "list_sheet_tabs", { fileId })).sheets[0].properties.title, "Orders");

  const rows = [["Product", "Amount"], ["=text stays raw", 2]];
  const write = { fileId, range: "'Work Items'!A1:B2", values: rows };
  const writeTool = appToolDefinitions(appConnector(drive, owner), 0).find(tool => tool.externalName === "write_sheet_range");
  assert.equal(validateToolArguments(writeTool, write).ok, true);
  assert.equal(validateToolArguments(writeTool, { ...write, values: [[{}]] }).ok, false);
  await invoke(drive, "write_sheet_range", write);
  assert.equal(calls.at(-1).method, "PUT");
  assert.equal(calls.at(-1).target.origin, "https://sheets.googleapis.com");
  assert.match(decodeURIComponent(calls.at(-1).target.pathname), /'Work Items'!A1:B2$/);
  assert.equal(calls.at(-1).target.searchParams.get("valueInputOption"), "RAW");
  assert.deepEqual(calls.at(-1).body, { majorDimension: "ROWS", values: rows });

  await invoke(drive, "append_sheet_rows", { fileId, range: "Orders!A:B", values: [["Total", "=SUM(B2:B4)"]], inputMode: "USER_ENTERED" });
  assert.equal(calls.at(-1).method, "POST");
  assert.match(calls.at(-1).target.pathname, /:append$/);
  assert.equal(calls.at(-1).target.searchParams.get("insertDataOption"), "INSERT_ROWS");
  assert.equal(calls.at(-1).target.searchParams.get("valueInputOption"), "USER_ENTERED");
  const prior = calls.length;
  await assert.rejects(invoke(readonly, "write_sheet_range", write), /not enabled/);
  await assert.rejects(invoke(drive, "write_sheet_range", { ...write, values: [[{}]] }), /text, number, boolean or null/);
  assert.equal(calls.length, prior);

  await invoke(drive, "append_google_doc", { fileId: "doc-1", content: "New paragraph", tabId: "tab-1" });
  assert.deepEqual(calls.at(-1).body.requests, [{ insertText: { text: "New paragraph", endOfSegmentLocation: { tabId: "tab-1" } } }]);
  await invoke(drive, "replace_google_doc_text", { fileId: "doc-1", find: "Old", replacement: "" });
  assert.deepEqual(calls.at(-1).body.requests, [{ replaceAllText: { containsText: { text: "Old", matchCase: true }, replaceText: "" } }]);
  await invoke(drive, "organize_drive_item", { fileId: "item-1", name: "Updated", folderId: "folder-1" });
  assert.equal(calls.at(-1).method, "PATCH");
  assert.equal(calls.at(-1).target.searchParams.get("addParents"), "folder-1");
  assert.equal(calls.at(-1).target.searchParams.get("removeParents"), "old-folder");
  assert.deepEqual(calls.at(-1).body, { name: "Updated" });

  assert.equal((await invoke(gmail, "list_drafts", {})).drafts[0].id, "draft-1");
  assert.equal((await invoke(gmail, "read_draft", { draftId: "draft-1" })).message.headers[0].value, "fixture@example.test");
  await invoke(gmail, "update_draft", { draftId: "draft-1", to: "fixture@example.test", subject: "Test", body: "Revised" });
  assert.equal(calls.at(-1).method, "PUT");
  assert.ok(Buffer.from(calls.at(-1).body.message.raw, "base64url").toString().includes("To: fixture@example.test\r\n"));
  assert.equal(appToolDefinitions(appConnector(gmail, owner), 0).find(tool => tool.externalName === "send_draft")?.approval, true);
  const countBeforeSend = calls.length;
  await assert.rejects(invoke(readonlyMail, "send_draft", { draftId: "draft-1" }), /not enabled/);
  assert.equal(calls.length, countBeforeSend);
  assert.equal((await invoke(gmail, "send_draft", { draftId: "draft-1" })).id, "mock-sent-1");
  assert.deepEqual(calls.at(-1).body, { id: "draft-1" });
  assert.equal((await invoke(calendar, "update_event", { eventId: "event-1", title: "Updated meeting", location: "Room A" })).location, "Room A");
  assert.deepEqual(calls.at(-1).body, { summary: "Updated meeting", location: "Room A" });
});
