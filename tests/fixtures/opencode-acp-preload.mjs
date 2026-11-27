import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import path from "node:path";
const command=path.basename(process.argv[1]||"");
if(command === "api") {
  const args=process.argv.slice(2);
  process.stdout.write(JSON.stringify(args[1] === "/api/info" ? {version:"2.3.2",urls:[process.env.OPENCODE_FIXTURE_URL]} : {code:"fixture-pair",expires_in:300}));process.exit(0);
}
if(command === "acp") {
  const sessions=new Map(),replies=new Map();let next=0,nativeId=90000;
  const send=message=>process.stdout.write(JSON.stringify({jsonrpc:"2.0",...message})+"\n");
  const native=(method,params)=>new Promise(resolve=>{const id=++nativeId;replies.set(id,resolve);send({id,method,params});});
  const lines=createInterface({input:process.stdin});
  lines.on("line",async line=>{
    const message=JSON.parse(line);
    if(!message.method){replies.get(message.id)?.(message);replies.delete(message.id);return;}
    const {id,method,params={}}=message;
    try {
      if(method === "initialize") {send({id,result:{protocolVersion:1,agentInfo:{name:"opencode-fixture",version:"2.3.2"},agentCapabilities:{sessionCapabilities:{delete:{}}}}});return;}
      if(method === "session/new") {
        const config=JSON.parse(await readFile(path.join(params.cwd,"opencode.jsonc"),"utf8"));
        if(config.default_agent !== "prism-bridge" || config.agents["prism-bridge"].permissions[0].effect !== "ask" || config.permissions[0].effect !== "ask")throw new Error("Expected host-mediated native permissions");
        const sessionId="ses_acpfixture"+(++next);sessions.set(sessionId,{providerID:"fixture",id:"lead-fixture"});send({id,result:{sessionId}});return;
      }
      if(method === "session/set_mode"){if(params.modeId !== "prism-bridge")throw new Error("Expected Prism bridge agent");send({id,result:{}});return;}
      if(method === "session/set_config_option") {
        if(params.configId === "model"){const index=params.value.indexOf("/");sessions.set(params.sessionId,{providerID:params.value.slice(0,index),id:params.value.slice(index+1)});}
        send({id,result:{configOptions:[]}});return;
      }
      if(method === "session/delete"){sessions.delete(params.sessionId);send({id,result:{}});return;}
      if(method === "session/cancel")return;
      if(method !== "session/prompt")throw new Error("Unexpected ACP method");
      const prompt=params.prompt[0].text;let nativeProof;
      if(prompt.includes("OC_NATIVE_DENIAL_388")) {
        const permission=await native("session/request_permission",{sessionId:params.sessionId,options:[{optionId:"once",kind:"allow_once"},{optionId:"reject",kind:"reject_once"}]});
        const filesystem=await native("fs/read_text_file",{sessionId:params.sessionId,path:"C:/MUST_NOT_READ_388"});
        nativeProof={permission:permission.result,filesystem:filesystem.error};
      }
      const response=await fetch(process.env.OPENCODE_FIXTURE_URL+"/fixture/completion",{method:"POST",headers:{"content-type":"application/json",authorization:"Basic "+Buffer.from("opencode:fixture-client-token-387").toString("base64")},body:JSON.stringify({prompt,model:sessions.get(params.sessionId),nativeProof})});
      const value=await response.json(),text=value.data.text;
      for(const chunk of [text.slice(0,Math.ceil(text.length/2)),text.slice(Math.ceil(text.length/2))])send({method:"session/update",params:{sessionId:params.sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:chunk}}}});
      send({id,result:{stopReason:"end_turn",usage:{inputTokens:20,outputTokens:10,totalTokens:35,cachedReadTokens:5}}});
    }catch(error){send({id,error:{code:-32603,message:error.message}});}
  });
  await new Promise(resolve=>lines.once("close",resolve));
  process.exit(0);
}
