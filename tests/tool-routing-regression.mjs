import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveResearchRequest, webResearchScope } from "../lib/web-research-intent.mjs";
import { directToolMenu } from "../lib/tool-exposure.mjs";
import { parsePublicSearch, searchQueryScope } from "../lib/public-search.mjs";
const msg = (role, content) => ({ role, content });
const directories = [{ name: "find_tools", directoryTool: true }, { name: "use_tool", directoryTool: true }];

test("natural requests for today's news and fresh prices require research without magic words", () => {
 for (const prompt of ["มีข่าวในไทยวันนี้อะไรน่าสนใจมั้ย ขอแบบเร็วๆ", "หาข้อมูล btc ให้หน่อย สรุปสั้นๆ", "ราคาทองล่าสุดเป็นอย่างไร", "What is the latest news?"]) assert.equal(webResearchScope(prompt).search, true, prompt);
 const ordinary = webResearchScope("อาหารไทยมีอะไรน่าสนใจบ้าง");
 assert.equal(ordinary.search, false);
 assert.equal(ordinary.searchAllowed, true, "A capability may be available without requiring its use");
});
test("a short continuation inherits its own user topic and research intent", () => {
 const history=[msg("user","หาข้อมูลต้นไม้ LOTUS_TOPIC_372"),msg("assistant","ไม่มีเครื่องมือ"),msg("user","ใช้ Web Research ดิ"),msg("assistant","ไม่มีเครื่องมือ"),msg("user","เริ่มทำได้เลย ให้เสร็จ")];
 const result=resolveResearchRequest(history.at(-1).content,history);
 assert.equal(result.search,true);assert.match(result.request,/LOTUS_TOPIC_372/);assert.ok(!result.request.includes("ไม่มีเครื่องมือ"));
});
test("new tasks do not inherit an old research topic or old no-search restriction", () => {
 const prompt="งานใหม่ คำนวณ 6 คูณ 7 ไม่ต้องค้นเว็บ";
 const result=resolveResearchRequest(prompt,[msg("user","หาข่าวหุ้นวันนี้"),msg("user",prompt)]);
 assert.equal(result.request,prompt);assert.equal(result.search,false);assert.equal(result.searchAllowed,false);
});
test("current and inherited no-search restrictions survive delegation", () => {
 const current=resolveResearchRequest("ทำต่อเลย แต่ไม่ต้องค้นเว็บ",[],"หาข้อมูลราคาล่าสุด");
 assert.equal(current.searchAllowed,false);
 const child=resolveResearchRequest("search web for the answer",[],"ห้ามใช้ Web Research ใช้ข้อมูลในแชตเท่านั้น");
 assert.equal(child.searchAllowed,false);assert.equal(child.readAllowed,false);
 const freshChild=resolveResearchRequest("งานใหม่ หาข้อมูลออนไลน์",[],"ห้ามใช้ Web Research");assert.equal(freshChild.searchAllowed,false);assert.equal(freshChild.readAllowed,false);
 const none=webResearchScope("Do not browse or open websites");assert.equal(none.searchAllowed,false);assert.equal(none.readAllowed,false);
});
test("link-only reading restricts search and preserves the exact source URL", () => {
 const scope=webResearchScope("อ่าน https://example.com/report แล้วสรุป");
 assert.equal(scope.searchAllowed,false);assert.equal(scope.readAllowed,true);assert.deepEqual([...scope.links],["https://example.com/report"]);
});
test("normal permitted tools are offered directly without discovery wrappers", () => {
 const tools=[...directories,{name:"read_file",projectTool:true},{name:"make_directory",projectTool:true},{name:"search_web"}];
 assert.deepEqual(directToolMenu(tools).map(t=>t.name),["read_file","make_directory","search_web"]);
});
test("overflow discovery promotes actual schemas and cannot loop indefinitely", () => {
 const tools=[...directories,...Array.from({length:90},(_,i)=>({name:"integration_"+i}))];
 assert.equal(directToolMenu(tools).length,64);assert.ok(directToolMenu(tools).some(t=>t.name==="find_tools"));
 const promoted=directToolMenu(tools,["integration_89"],2);
 assert.equal(promoted[0].name,"integration_89");assert.equal(promoted.length,64);assert.ok(!promoted.some(t=>t.directoryTool));
});
test("tool exposure never promotes a tool absent from the permitted catalogue", () => {
 assert.deepEqual(directToolMenu([{name:"read_file"}],["run_command"]),[{name:"read_file"}]);
});
test("public search parses actual result URLs, skips ads, duplicates and executable links", () => {
 const html='<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fsource">Source</a><span class="result__snippet">A source</span></div>'+ '<div class="result"><a class="result__a" href="https://example.com/source#duplicate">Duplicate</a></div>'+ '<div class="result"><a class="result__a" href="javascript:alert(1)">Bad</a></div>'+ '<div class="result"><a class="result__a">Missing</a></div>'+ '<div class="result result--ad"><a class="result__a" href="https://example.com/ad">Ad</a></div>';
 const rows=parsePublicSearch(html,"DuckDuckGo");assert.equal(rows.length,1);assert.equal(rows[0].url,"https://example.com/source");assert.equal(rows[0].engine,"DuckDuckGo");
 const rss='<rss><channel><item><title>Source</title><link>https://example.com/source</link><description>Summary</description></item><item><title>Bad</title><link>file:///secret</link></item></channel></rss>';
 assert.equal(parsePublicSearch(rss,"Bing").length,1);
});

test("site-specific queries do not accept unrelated domains or lookalikes", () => {
 const scope=searchQueryScope("site:developer.mozilla.org/en-US/docs/Web/JavaScript/Promise Promise MDN");
 assert.match(scope.query,/site:developer\.mozilla\.org Promise MDN/);
 assert.equal(scope.accepts("https://developer.mozilla.org/en-US/docs/Web/JavaScript"),true);
 assert.equal(scope.accepts("https://www.promise.co.th/"),false);
 assert.equal(scope.accepts("https://developer.mozilla.org.evil.example/"),false);
});


test("a request to create one or several charts is not mistaken for reviewing an existing chart", async () => {
 const { chatReviewKind } = await import("../lib/chat-review.mjs");
 for (const prompt of ["Read the GDP source and create one bar chart in chat", "Create two line charts in chat", "Create a new chart in chat", "สร้างกราฟแท่งในแชต"]) assert.equal(chatReviewKind(prompt, []), undefined, prompt);
 assert.equal(chatReviewKind("Review the chart in chat", []), "chart");
});
