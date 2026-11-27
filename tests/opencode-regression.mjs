import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpenCodeClient, localOpenCodeOrigin, openCodeModelRef } from "../lib/opencode-models.mjs";
import { nativeProvider } from "../lib/native-provider-config.mjs";

const origin="http://127.0.0.1:28894",token="fixture-client-session-387";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});
function fixture(overrides={}) {
  const state={cli:[],http:[],pairs:0};
  const client=createOpenCodeClient({
    cli:async(args)=>{
      state.cli.push(args);
      if(args[1]==="/api/info")return{version:"2.3.2",urls:[origin]};
      assert.deepEqual(args,["post","/api/pair"]);state.pairs++;return{code:"one-use-fixture-"+state.pairs,expires_in:300};
    },
    request:async(url,options)=>{
      state.http.push({url,...options});
      if(url.includes("/auth/connect/")) {assert.equal(options.headers.Accept,"application/json");return json({token});}
      assert.equal(options.headers.Authorization,"Basic "+Buffer.from("opencode:"+token).toString("base64"));
      assert.equal(options.redirect,"error");
      if(url.endsWith("/api/model"))return json({data:[
        {id:"free-model",providerID:"opencode",name:"Free model",type:"chat",enabled:true,settings:{apiKey:"MUST_NEVER_LEAK_387"},headers:{authorization:"MUST_NEVER_LEAK_387"},capabilities:{tools:true},limit:{context:64000}},
        {id:"free-model",providerID:"disabled",enabled:false},
        {id:"picture",providerID:"opencode",enabled:true,type:"image"},
        {id:"free-model",providerID:"opencode",enabled:true,type:"chat"},
      ]});
      return json({data:{text:'{"answer":"ตอบจากโมเดล OpenCode"}'}});
    },...overrides,
  });
  return{client,state};
}

test("OpenCode discovery uses supported pairing and returns only safe enabled chat metadata",async()=>{
  const{client,state}=fixture();const result=await client.models();
  assert.deepEqual(result.models,["opencode/free-model"]);
  assert.equal(result.server.url,origin);assert.equal(result.server.version,"2.3.2");
  assert.ok(!JSON.stringify(result).includes("MUST_NEVER_LEAK"));
  assert.ok(!JSON.stringify(result).includes(token));
  assert.deepEqual(state.cli,[["get","/api/info"],["post","/api/pair"]]);
  assert.equal(result.capabilities.streaming,false);assert.equal(result.capabilities.usage,true);
  assert.ok(nativeProvider("opencode"));
});

test("generation preserves full long Unicode conversation via HTTP body, not command-line arguments",async()=>{
  const{client,state}=fixture();const prompt="ข้อความภาษาไทย ".repeat(12000);
  const text=await client.generate(prompt,"opencode/free-model");
  assert.match(text,/OpenCode/);
  const body=JSON.parse(state.http.at(-1).body);
  assert.equal(body.prompt,prompt);assert.deepEqual(body.model,{providerID:"opencode",id:"free-model"});
  assert.ok(JSON.stringify(state.cli).length<100);
  await client.models();assert.equal(state.pairs,1,"One local session is reused across model turns");
});

test("OpenCode default is optional and model identity preserves provider and nested model ID",async()=>{
  assert.deepEqual(openCodeModelRef("vendor/family/model"),{providerID:"vendor",id:"family/model"});
  for(const value of ["bare-model","/missing","vendor/","vendor/a\n"])assert.throws(()=>openCodeModelRef(value),/OpenCode/);
  const{client,state}=fixture();await client.generate("hello","");
  assert.equal(Object.hasOwn(JSON.parse(state.http.at(-1).body),"model"),false);
});

test("pairing is bound to literal loopback HTTP origins and never follows redirects",async()=>{
  for(const url of ["https://example.org/","http://10.0.0.1/","http://127.0.0.1.evil.example/","http://user:pass@127.0.0.1/","file:///secret","http://127.0.0.1/path","http://127.0.0.1/?token=x"])assert.throws(()=>localOpenCodeOrigin(url),/local/);
  assert.equal(localOpenCodeOrigin("http://[::1]:28894/"),"http://[::1]:28894");
  let requested=false;
  const client=createOpenCodeClient({cli:async()=>({version:"2.3.2",urls:["https://external.example/"]}),request:async()=>{requested=true;}});
  await assert.rejects(client.models(),/no local HTTP/);assert.equal(requested,false);
});

test("an expired session is paired again once, while failed generation is not replayed",async()=>{
  let pair=0,models=0;
  const client=createOpenCodeClient({cli:async args=>args[1]==="/api/info"?{version:"2.3.2",urls:[origin]}:{code:"code-"+(++pair)},request:async url=>{
    if(url.includes("/auth/connect/"))return json({token});
    if(++models===1)return json({},401);
    return json({data:[]});
  }});
  await client.models();assert.equal(pair,2);assert.equal(models,2);
  let requests=0;
  const failed=fixture({request:async url=>{
    if(url.includes("/auth/connect/"))return json({token});
    requests++;throw new Error("transport lost after send");
  }});
  await assert.rejects(failed.client.generate("task","vendor/model"),/unavailable/);assert.equal(requests,1);
});

test("concurrent discovery shares pairing, disconnect establishes a new client session",async()=>{
  const{client,state}=fixture();await Promise.all([client.models(),client.models()]);assert.equal(state.pairs,1);
  client.disconnect();await client.models();assert.equal(state.pairs,2);
});

test("unsupported CLI versions, HTML fallback, invalid responses and revoked access are explicit",async()=>{
  const old=fixture({cli:async()=>({version:"1.19.4",urls:[origin]})});await assert.rejects(old.client.models(),/2.x/);
  for(const reply of [new Response("<html>app</html>",{headers:{"content-type":"text/html"}}),json({data:{}}),json({},403)]) {
    const{client}=fixture({request:async url=>url.includes("/auth/connect/")?json({token}):reply});
    await assert.rejects(client.models(),/web page|unsupported model list|HTTP 403/);
  }
});

test("cancellation prevents a generation call and does not fabricate tokens or usage",async()=>{
  const abort=new AbortController();abort.abort();let network=false;
  const{client}=fixture({request:async()=>{network=true;}});
  await assert.rejects(client.generate("hello","vendor/model",abort.signal),{name:"AbortError"});assert.equal(network,false);
});


test("isolated model generation denies native tools, retains variant and cleans up only its own session",async()=>{
 const requests=[];
 const {client}=fixture({request:async(url,options)=>{
  requests.push({url,...options});
  if(url.includes("/auth/connect/"))return json({token});
  if(url.endsWith("/api/session")) {const body=JSON.parse(options.body);assert.deepEqual(body.permissions,[{action:"*",resource:"*",effect:"deny"}]);assert.equal(body.model.variant,"low");return json({data:{id:"ses_ownedfixture387"}});}
  if(url.endsWith("/generate"))return json({data:{text:"42",tokens:{input:12,output:2,reasoning:0,cache:{read:0,write:0}},cost:0}});
  assert.equal(options.method,"DELETE");assert.ok(url.endsWith("/ses_ownedfixture387"));return new Response(null,{status:204});
 }});
 const result=await client.sessionGenerate("6*7","opencode/deepseek-fixture",undefined,{variant:"low"});
 assert.equal(result.text,"42");assert.equal(result.tokens.output,2);assert.ok(!requests.some(request=>request.url.endsWith("/prompt")));
 assert.equal(requests.at(-1).method,"DELETE");
});

test("provider errors are not inferred to be owner quota and secrets are never echoed",async()=>{
 const {client}=fixture({request:async url=>url.includes("/auth/connect/")?json({token}):json({message:"authorization Bearer PRIVATE_MARKER_387"},502)});
 await assert.rejects(client.generate("hello","vendor/model"),error=>!error.message.includes("PRIVATE_MARKER_387")&&/HTTP 502/.test(error.message));
});
