import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicSourceReader } from "../lib/public-source-reader.mjs";
import { researchKey, researchSummary, runResearch } from "../lib/research-ledger.mjs";

const source = "https://api.worldbank.org/v2/country/THA;VNM;MYS/indicator/NY.GDP.MKTP.CD?date=2024&format=json";
const payload = [{ page: 1, pages: 1 }, [
  { country: { value: "ไทย" }, date: "2024", indicator: { id: "NY.GDP.MKTP.CD" }, value: 526_000_000_000.25, unit: "current US$" },
  { country: { value: "Missing fixture" }, date: "2024", value: null },
]];
function fixture(reply, overrides = {}) {
  const state = { requests: [], destroyed: 0 };
  const reader = createPublicSourceReader({
    resolve: async () => [{ address: "93.184.216.34", family: 4 }],
    Dispatcher: class {
      constructor(options) { state.lookup = options.connect.lookup; }
      async destroy() { state.destroyed++; }
    },
    request: async (url, options) => { state.requests.push({ url: url.href, ...options }); return typeof reply === "function" ? reply(url, options) : reply; },
    ...overrides,
  });
  return { reader, state };
}
const response = (body, type = "application/json; charset=UTF-8") => new Response(body, { headers: { "Content-Type": type } });

test("World Bank-shaped JSON retains exact fields, numbers, nulls, Unicode and source URL", async () => {
  const { reader, state } = fixture(response(JSON.stringify(payload)));
  const result = await reader(source);
  assert.deepEqual(result.data, payload);
  assert.equal(result.url, source);
  assert.equal(result.format, "json");
  assert.equal(result.truncated, false);
  assert.deepEqual(JSON.parse(result.text), payload);
  assert.match(state.requests[0].headers.Accept, /application\/json/);
  assert.equal(state.destroyed, 1);
  assert.equal(state.requests[0].redirect, "manual");
  const pinned = await new Promise((resolve, reject) => state.lookup("api.worldbank.org", { all: true }, (error, addresses) => error ? reject(error) : resolve(addresses)));
  assert.deepEqual(pinned, [{ address: "93.184.216.34", family: 4 }]);
});

test("JSON variants parse safely; malformed JSON and executable JSONP fail clearly", async () => {
  for (const type of ["application/problem+json", "text/json", "APPLICATION/JSON"]) {
    assert.deepEqual((await fixture(response('\uFEFF{"value":0}', type)).reader(source)).data, { value: 0 });
  }
  await assert.rejects(fixture(response("cb({})")).reader(source), /invalid JSON/);
  const { reader, state } = fixture(response("globalThis.MUST_NOT_RUN = true", "application/javascript"));
  await assert.rejects(reader(source), /JSONP is not supported/);
  assert.equal(globalThis.MUST_NOT_RUN, undefined);
  assert.equal(state.destroyed, 1);
});

test("large valid JSON is explicitly partial and never returns a false complete data object", async () => {
  const result = await fixture(response(JSON.stringify({ values: Array(10_000).fill(12345) }))).reader(source);
  assert.equal(result.truncated, true);
  assert.equal(result.text.length, 24_000);
  assert.equal(Object.hasOwn(result, "data"), false);
  assert.match(result.notice, /smaller page/);
});

test("response byte limit cancels streaming bodies and destroys transport", async () => {
  let cancelled = false;
  const stream = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(1_100_000)); }, cancel() { cancelled = true; } });
  const { reader, state } = fixture(new Response(stream, { headers: { "content-type": "text/plain" } }));
  await assert.rejects(reader(source), /too much data/);
  assert.equal(cancelled, true);
  assert.equal(state.destroyed, 1);
});

test("XML/CSV preserve raw field labels and units; XML never resolves external entities", async () => {
  const xml = '<data><value country="THA" unit="USD" year="2024">123</value></data>';
  assert.equal((await fixture(response(xml, "application/xml")).reader(source)).text, xml);
  const csv = "country,year,USD\nTHA,2024,123\n";
  assert.equal((await fixture(response(csv, "text/csv")).reader(source)).text, csv);
  await assert.rejects(fixture(response('<!DOCTYPE data [<!ENTITY x SYSTEM "file:///secret">]><data>&x;</data>', "text/xml")).reader(source), /XML declarations/);
});

test("existing HTML and PDF extraction remain available", async () => {
  const html = await fixture(response('<title>GDP</title><nav>IGNORE</nav><main>GDP 123<script>IGNORE</script></main>', "text/html")).reader(source);
  assert.equal(html.title, "GDP");assert.equal(html.text, "GDP 123");
  let extracted = false;
  const pdf = await fixture(response("fake bytes", "application/pdf"), { pdfText: async (name, bytes) => {
    assert.equal(name, "source.pdf");assert.equal(bytes.toString(), "fake bytes");extracted = true;
    return JSON.stringify({ pageCount: 1, pages: [{ text: "PDF fixture" }] });
  } }).reader(source);
  assert.ok(extracted);assert.equal(pdf.pages[0].text, "PDF fixture");
});

test("private addresses, mixed DNS and redirect pivots remain blocked before network access", async () => {
  for (const url of ["http://127.0.0.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/", "https://user:pass@example.org/", "http://example.org:8080/"]) {
    const { reader, state } = fixture(response("{}"));
    await assert.rejects(reader(url), /public internet|standard port/);assert.equal(state.requests.length, 0);
  }
  const mixed = fixture(response("{}"), { resolve: async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }] });
  await assert.rejects(mixed.reader(source), /public internet/);assert.equal(mixed.state.requests.length, 0);
  const redirected = fixture(new Response(null, { status: 302, headers: { location: "http://127.0.0.1/private" } }));
  await assert.rejects(redirected.reader(source), /public internet/);assert.equal(redirected.state.requests.length, 1);
  assert.equal(redirected.state.destroyed, 1);
});

test("HTTP failures, redirect bounds and caller cancellation retain real failure evidence", async () => {
  await assert.rejects(fixture(new Response(null, { status: 403 })).reader(source), /HTTP 403/);
  const loop = fixture(() => new Response(null, { status: 302, headers: { location: source } }));
  await assert.rejects(loop.reader(source), /too many times/);assert.equal(loop.state.requests.length, 4);
  const abort = new AbortController();abort.abort();
  const cancelled = fixture(response("{}"));
  await assert.rejects(cancelled.reader(source, abort.signal), { name: "AbortError" });assert.equal(cancelled.state.requests.length, 0);
});

test("colleagues reuse successful research within a run and retain case-sensitive source identity", async () => {
  const entries = [];let calls = 0;
  const args = { url: source };
  const read = () => { calls++;return { data: payload, url: source }; };
  const first = await runResearch(entries, "read_web_page", args, read);
  first.data[0].page = 99;
  const reused = await runResearch(entries, "read_web_page", { url: source + "#part" }, read);
  assert.equal(calls, 1);assert.equal(reused.data[0].page, 1);
  assert.equal(researchKey("read_web_page", {url:"https://example.org/?b=2&a=1"}), researchKey("read_web_page", {url:"https://example.org/?a=1&b=2"}));
  assert.notEqual(researchKey("search_web", {query:"Code A"}), researchKey("search_web", {query:"Code a"}));
  await runResearch([], "read_web_page", args, read);assert.equal(calls, 2, "A new user request must fetch fresh data");
});

test("permanent failures cannot be retried by a delegate; another relevant source is allowed", async () => {
  const entries = [];let calls = 0;
  const fail = () => { calls++;throw new Error("The source returned HTTP 403."); };
  await assert.rejects(runResearch(entries, "read_web_page", {url:source}, fail), /403/);
  await assert.rejects(runResearch(entries, "read_web_page", {url:source}, fail), error => error.code === "PRISM_RESEARCH_REPEAT");
  assert.equal(calls, 1);
  const result = await runResearch(entries, "read_web_page", {url:"https://example.org/alternative.json"}, () => ({value:42}));
  assert.equal(result.value, 42);
  assert.equal(researchSummary(entries)[0].attempts, 1);
});

test("transient failures allow one retry, concurrent requests share a lease, aborts remain resumable", async () => {
  const entries = [];let calls = 0;
  const fail = () => { calls++;throw new Error("fetch failed"); };
  for (let i=0;i<3;i++) await assert.rejects(runResearch(entries,"search_web",{query:"source"},fail));
  assert.equal(calls, 2);
  let release;
  const pending = runResearch(entries,"read_web_page",{url:source},()=>new Promise(resolve=>{release=resolve;}));
  await assert.rejects(runResearch(entries,"read_web_page",{url:source},()=>assert.fail("duplicate fetch")), {code:"PRISM_RESEARCH_REPEAT"});
  release({url:source});await pending;
  const abort = new AbortController();
  const cancelled = runResearch(entries,"search_web",{query:"cancel"},async()=>{abort.abort();abort.signal.throwIfAborted();},abort.signal);
  await assert.rejects(cancelled);assert.equal(entries.at(-1).state,"pending");
  const resumed = await runResearch(entries,"search_web",{query:"cancel"},()=>["fresh"]);
  assert.deepEqual(resumed,["fresh"]);
});
