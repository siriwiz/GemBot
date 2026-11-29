import assert from "node:assert/strict";
import test from "node:test";
import os from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { DuckDBInstance } from "@duckdb/node-api";
import initSqlite from "sql.js/dist/sql-wasm-inline.js";
import { localProjectAction } from "../lib/local-project.js";
import { inspectPreview } from "../lib/browser-work.js";
import { stdioRequest } from "../lib/stdio-mcp.mjs";

test("project tools use scoped files, diagnostics and reviewed deletion", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gem-plugins-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  const signal = AbortSignal.timeout(60000);
  const {grant} = await localProjectAction({operation:"open",folder:root,access:"write"},signal);
  const action = (operation,tool,args={},extra={}) => localProjectAction({operation,grant,tool,args,...extra},signal);
  t.after(() => action("close"));
  await writeFile(path.join(root,"a.js"),"export class A { run(){} }");
  assert.deepEqual((await action("read","search_files",{path:"a.js",query:"export class"})).matches.map(hit => [hit.path, hit.line]), [["a.js", 1]]);
  await writeFile(path.join(root,"evidence.json"),JSON.stringify({ count: 42, padding: "x".repeat(35000) }));
  const ptc = await action("read","run_tool_script",{code:"return (await tools.readJson('evidence.json')).count;"});
  assert.equal(ptc.result,42);
  assert.deepEqual((await action("read","code_outline",{path:"a.js"})).symbols.map(s=>s.name),["A","A.run"]);
  assert.deepEqual((await action("read","check_diagnostics",{paths:["a.js"]})).diagnostics,[]);
  await writeFile(path.join(root,"sample.ts"),"export const x: number = 'text';");
  const wrapped = await action("read", "run_tool_script", { code:
    "const outline = await tools.codeOutline({path:'sample.ts'}); const report = await tools.checkDiagnostics({paths:['sample.ts']}); return {symbols:outline.symbols, diagnostics:report.diagnostics};" });
  assert.deepEqual(wrapped.result.symbols.map(symbol => symbol.name), ["x"]);
  assert.match(wrapped.result.diagnostics[0].message, /not assignable/);
  await assert.rejects(action("read", "run_tool_script", {code:"return tools.checkDiagnostics({path:'sample.ts'});"}), /array of relative file paths/);
  const create = await action("prepare","create_file",{path:"bad.ts",content:"export const x:number = 'text';"});
  await action("apply","create_file",{},{ticket:create.ticket});
  assert.equal((await action("read","check_diagnostics")).diagnostics[0].file,"bad.ts");
  const del = await action("prepare","delete_file",{path:"bad.ts"},{checkpoint:true});
  assert.match(del.review.diff,/-export const/);
  await writeFile(path.join(root,"bad.ts"),"export const x=0;");
  await assert.rejects(action("apply","delete_file",{},{ticket:del.ticket}),/changed/);
  const retry = await action("prepare","delete_file",{path:"bad.ts"});
  assert.ok((await action("apply","delete_file",{},{ticket:retry.ticket})).deleted);

  await writeFile(path.join(root,"a.csv"),"x\n2\n");
  await writeFile(path.join(root,"a.json"),'[{"x":3}]');
  const sqlite = new (await initSqlite()).Database();
  sqlite.run("create table nums(x integer); insert into nums values(4)");
  await writeFile(path.join(root,"a.sqlite"),sqlite.export());
  sqlite.close();
  const instance = await DuckDBInstance.create(":memory:");
  const db = await instance.connect();
  try { await db.run("copy (select 5 as x) to '" + path.join(root,"a.parquet").replaceAll("'","''") + "' (format parquet)"); }
  finally {db.closeSync();instance.closeSync();}
  assert.equal(Number((await action("read","query_project_data",{sql:"select sum(x) as x from 'a.csv'"})).rows[0].x),2);
  const paths = ["a.csv","a.json","a.sqlite","a.parquet"];
  const result = await action("read","query_project_data",{paths,sql:"select a.x+b.x+c.x+d.x as x from table_1 a, table_2 b, table_3_nums c, table_4 d"});
  assert.equal(Number(result.rows[0].x),14);
  const unlisted = path.join(root,"a.csv").replaceAll("'","''");
  await assert.rejects(action("read","query_project_data",{paths:["a.json"],sql:"select * from read_csv('" + unlisted + "')"}),/disabled|permission|access/i);
  await assert.rejects(action("read","query_project_data",{paths:["a.csv","a.sqlite"],sql:"select missing_col from table_1"}),/Loaded tables & columns:.*table_1\(x:.*table_2_nums\(x:/i);
  for (const col of ["disabled", "permission", "external", '"external access"', '"disabled by configuration"']) {
    await assert.rejects(action("read","query_project_data",{paths:["a.csv","a.sqlite"],sql:"select " + col + " from table_1"}),/Loaded tables & columns:.*table_1\(x:.*table_2_nums\(x:/i);
  }
});

test("local stdio discovery and invocation use the registered server", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(),"gem-mcp-"));
  const old = process.env.GEMBOT_MCP_CONFIG;
  t.after(async()=>{if(old) process.env.GEMBOT_MCP_CONFIG=old; else delete process.env.GEMBOT_MCP_CONFIG; await rm(root,{recursive:true,force:true});});
  const script = path.join(root,"fixture.cjs");
  await writeFile(script,`require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
    const r=JSON.parse(line); if(!r.id && r.id!==0)return;
    const result=r.method==="initialize"?{protocolVersion:r.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"fixture",version:"1"}}:r.method==="tools/list"?{tools:[{name:"hello",inputSchema:{type:"object"}}]}:{content:[{type:"text",text:"hello"}]};
    console.log(JSON.stringify({jsonrpc:"2.0",id:r.id,result}));
  });`);
  process.env.GEMBOT_MCP_CONFIG=path.join(root,"config.json");
  await writeFile(process.env.GEMBOT_MCP_CONFIG,JSON.stringify({mcpServers:{fixture:{command:process.execPath,args:[script]}}}));
  const signal=AbortSignal.timeout(10000);
  assert.equal((await stdioRequest("fixture","tools/list",{},signal)).tools[0].name,"hello");
  assert.equal((await stdioRequest("fixture","tools/call",{name:"hello",arguments:{}},signal)).content[0].text,"hello");
});

test("Browser Work can test a standalone HTML file without starting a server", { skip:process.platform!=="win32" }, async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gem-html-preview-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  const signal = AbortSignal.timeout(20000);
  const { grant } = await localProjectAction({operation:"open",folder:root,access:"terminal"},signal);
  t.after(() => localProjectAction({operation:"close",grant},signal));
  await writeFile(path.join(root,"index.html"),'<button id="toggle" onclick="this.textContent=&quot;Paused&quot;">Playing</button>');
  const tool = "inspect_preview";
  const args = { path:"index.html",steps:[{action:"click",selector:"#toggle"},{action:"expect_text",selector:"#toggle",value:"Paused"}] };
  await assert.rejects(localProjectAction({operation:"prepare",grant,tool,args:{...args,steps:Array(14).fill(args.steps[0])}},signal), /at most 12/);
  const {ticket} = await localProjectAction({operation:"prepare",grant,tool,args},signal);
  const result = await localProjectAction({operation:"apply",grant,tool,ticket},signal);
  assert.equal(result.path,"index.html");
  assert.equal(result.steps.length,2);
  assert.deepEqual(result.logs,[]);
});

test("hover reveals tooltip and changes viewport pixels", {skip:process.platform!=="win32"}, async t => {
  const server=createServer((req,res)=>{res.setHeader("Content-Type","text/html");res.end("<style>#tip{display:none}button:hover+#tip{display:block}</style><button>Chart</button><div id=tip>12 units</div>");});
  server.listen(0,"127.0.0.1"); await once(server,"listening"); t.after(()=>server.close());
  const result=await inspectPreview({url:"http://127.0.0.1:"+server.address().port,compare:true,screenshot:true,steps:[{action:"hover",selector:"button"},{action:"inspect_style",selector:"#tip",properties:["display"]}]},AbortSignal.timeout(20000));
  assert.equal(result.steps[1].style.display,"block");
  assert.match(result.beforeImage,/^data:image/);
  assert.match(result.image,/^data:image/);
  assert.ok(result.steps[1].rect.width>0 && result.comparison.changedPixels>0);
});
