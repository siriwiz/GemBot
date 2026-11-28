import { toolCallAssembler } from "./compatible-tool-calls.mjs";
import {reasoningParameters,capabilityMatches} from './compatible-model.mjs';
import {providerHttpError} from './provider-failure.mjs';

export function reasoningText(delta={}) {
  for(const key of ['reasoning_content','reasoning','thinking'])if(typeof delta[key]==='string'&&delta[key])return delta[key];
  return (Array.isArray(delta.reasoning_details)?delta.reasoning_details:[]).filter(item=>!String(item.type||'').includes('encrypted')).map(item=>typeof item.text==='string'?item.text:typeof item.summary==='string'?item.summary:'').join('');
}
export function reasoningDecoder() {
  let mode='detect',buffer='';
  const open='<think>',close='</think>';
  return {
    push(text,final=false){
      const parts=[];buffer+=text;
      if(mode==='detect'){
        const trimmed=buffer.trimStart();
        if(trimmed.startsWith(open)){mode='thought';buffer=trimmed.slice(open.length);}
        else if(!final&&buffer.length<64&&(!trimmed||open.startsWith(trimmed)))return parts;
        else mode='text';
      }
      if(mode==='thought'){
        const index=buffer.indexOf(close);
        if(index>=0){if(index)parts.push({type:'thought',text:buffer.slice(0,index)});buffer=buffer.slice(index+close.length);mode='text';}
        else {
          let retained=0;
          if(!final)for(let n=1;n<close.length;n++)if(buffer.endsWith(close.slice(0,n)))retained=n;
          const end=buffer.length-retained;if(end)parts.push({type:'thought',text:buffer.slice(0,end)});buffer=buffer.slice(end);return parts;
        }
      }
      if(buffer){parts.push({type:'text',text:buffer});buffer='';}
      return parts;
    }
  };
}
export function streamMeter({now=()=>performance.now(),transport='sse'}={}) {
  const start=now();let first,last,chars=0,lastEmission=-Infinity;
  const known={};
  return {
    output(text){if(!text)return;const at=now();first??=at;last=at;chars+=text.length;},
    update(packet){
      const u=packet.usage,t=packet.timings;
      for(const [key,value] of Object.entries({promptTokens:u?.prompt_tokens,completionTokens:u?.completion_tokens??t?.predicted_n,totalTokens:u?.total_tokens,cachedTokens:u?.prompt_tokens_details?.cached_tokens,reasoningTokens:u?.completion_tokens_details?.reasoning_tokens,decodeMs:t?.predicted_ms,tokensPerSecond:t?.predicted_per_second}))if(Number.isFinite(value)&&value>=0)known[key]=value;
    },
    due(packet){const at=now();if(at-lastEmission>=250||packet.usage||packet.timings){lastEmission=at;return true;}return false;},
    metrics(final=false){
      const out={...known,transport};
      if(out.totalTokens===undefined&&Number.isFinite(out.promptTokens)&&Number.isFinite(out.completionTokens))out.totalTokens=out.promptTokens+out.completionTokens;
      if(out.tokensPerSecond>0){out.rateSource='provider';out.rateMs=out.decodeMs||(out.completionTokens>0?out.completionTokens*1000/out.tokensPerSecond:undefined);}
      else if(out.decodeMs>0&&out.completionTokens>0){out.tokensPerSecond=out.completionTokens*1000/out.decodeMs;out.rateSource='provider';out.rateMs=out.decodeMs||(out.completionTokens>0?out.completionTokens*1000/out.tokensPerSecond:undefined);}
      else if(chars){
        const span=last-first;
        const duration=span>=100?span:final?Math.max(1,last-start):0;
        if(duration>0){const count=out.completionTokens>0?out.completionTokens:Math.max(1,Math.ceil(chars/2.5));out.tokensPerSecond=count*1000/duration;out.rateMs=duration;out.rateSource=out.completionTokens>0?'stream':'estimated';if(out.completionTokens===undefined)out.estimatedCompletionTokens=count;}
      }
      return out;
    },
    override(metrics){Object.assign(known,metrics);}
  };
}
async function readDetail(response) {
  if(!response.body)return '';const reader=response.body.getReader(),decoder=new TextDecoder();let text='',size=0;
  try{while(size<16384){const part=await reader.read();if(part.done)break;const available=16384-size;text+=decoder.decode(part.value.subarray(0,available),{stream:true});size+=part.value.byteLength;}return text+decoder.decode();}catch{return text;}finally{await reader.cancel().catch(()=>{});}
}
export function unsupportedField(detail,name) {
  return detail.includes(name)&&/unknown|unrecognized|unexpected|unsupported|not supported|not permitted|not allowed|extra (?:inputs|fields)/i.test(detail);
}
export async function* compatiblePackets(response,{onTransport}={}) {
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
  function parse(line){if(!line.startsWith('data:'))return null;const data=line.slice(5).trim();if(!data)return null;if(data==='[DONE]')return 'done';const p=JSON.parse(data);if(p.error)throw new Error('The provider interrupted the response. Check the model and account limits.');return p;}
  try{
    while(!buffer.trim()||(!/^[{\[]|^(?:data:|event:|:)/u.test(buffer.trimStart())&&buffer.length<64)){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});}
    const stream=/^(?:data:|event:|:)/u.test(buffer.trimStart());onTransport?.(stream?'sse':'json');
    if(!stream){for(;;){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});if(buffer.length>8000000)throw new Error('The model response exceeded the size limit.');}const p=JSON.parse(buffer+decoder.decode());if(p.error)throw new Error('The provider interrupted the response. Check the model and account limits.');yield p;return;}
    {const lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){const p=parse(line);if(p==='done')return;if(p)yield p;}}
    while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});const lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){const p=parse(line);if(p==='done')return;if(p)yield p;}}
    buffer+=decoder.decode();if(buffer){const p=parse(buffer);if(p&&p!=='done')yield p;}
  }finally{await reader.cancel().catch(()=>{});}
}
export async function* streamCompatible({config,messages,tools=[],reasoningEffort,toolChoice,allowTextOnly=false,maxOutputTokens,requestCompletion,getGeneration,signal,now=()=>performance.now()}) {
  const functions=tools.slice(0,64).map(tool=>({type:'function',function:{name:tool.name,description:tool.description,parameters:tool.parameters}}));
  let payload={model:config.model,messages,stream:true,...reasoningParameters(config,reasoningEffort),...(functions.length?{tools:functions,...(toolChoice==='required'?{tool_choice:'required'}:{})}:{})};
  if(Number.isInteger(maxOutputTokens)&&maxOutputTokens>0&&maxOutputTokens<=1024)payload.max_tokens=maxOutputTokens;
  const includeUsage=['custom','openai','openrouter','groq','ollama','azure'].includes(config.provider)&&!(capabilityMatches(config)&&config.capabilities.streamUsageSupported===false);
  if(includeUsage)payload.stream_options={include_usage:true};
  let usageSupported=includeUsage?true:undefined;
  const meter=streamMeter({now});let response=await requestCompletion(payload),detail='';
  for(let attempt=0;attempt<2&&!response.ok&&[400,422].includes(response.status);attempt++){
    detail ||= await readDetail(response);signal?.throwIfAborted();
    if(payload.stream_options&&(unsupportedField(detail,'stream_options')||unsupportedField(detail,'include_usage'))){const {stream_options,...rest}=payload;payload=rest;usageSupported=false;response=await requestCompletion(payload);detail='';continue;}
    if(payload.tool_choice==='required'&&(unsupportedField(detail,'tool_choice')||(detail.includes('tool_choice')&&/\bonly\b[\s\S]{0,80}\b(?:is|are)\s+supported\b/i.test(detail)))){const {tool_choice:_tc,...rest}=payload;payload=rest;response=await requestCompletion(payload);detail='';continue;}
    break;
  }
  if(!response.ok&&allowTextOnly&&functions.length&&[400,404,422].includes(response.status)){
    detail ||= await readDetail(response);signal?.throwIfAborted();
    if(/(?:does not support|doesn't support|do not support|unsupported)\s+(?:tools?|function calling)|(?:tool use|tool calling|function calling|tools?)\s+(?:is |are )?not supported|no endpoints found that support tool use/i.test(detail)){
      const {tools:_tools,tool_choice:_choice,...rest}=payload;payload=rest;response=await requestCompletion(payload);detail='';
    }
  }
  if(!response.ok){detail ||= await readDetail(response);const thinkingRejected=[400,422].includes(response.status)&&['enable_thinking','chat_template_kwargs','reasoning_effort','reasoning'].some(field=>unsupportedField(detail,field));throw new Error(thinkingRejected?'Model provider returned HTTP '+response.status+'. The endpoint rejected this Thinking parameter. Choose another Thinking API mode in Models.':providerHttpError(response.status,detail));}
  let transport=(response.headers.get('content-type')||'').includes('text/event-stream')?'sse':'json';
  const calls=toolCallAssembler(tools,text=>meter.output(text)),decoder=reasoningDecoder();let hasOutput=false,hasThought=false,generationId;
  const emit=part=>{meter.output(part.text);if(part.type==='text')hasOutput ||= Boolean(part.text.trim());else hasThought ||= Boolean(part.text.trim());return part;};
  for await(const packet of compatiblePackets(response,{onTransport:value=>transport=value})){
    signal?.throwIfAborted();generationId ||= packet.id;
    const delta=packet.choices?.[0]?.delta||packet.choices?.[0]?.message||{};
    const thought=reasoningText(delta);if(thought)yield emit({type:'thought',text:thought});
    if(typeof delta.content==='string')for(const part of decoder.push(delta.content))yield emit(part);
    calls.push(delta.tool_calls||[], {snapshot: !packet.choices?.[0]?.delta && Boolean(packet.choices?.[0]?.message)});
    meter.update(packet);
    if(meter.due(packet))yield {type:'metrics',...meter.metrics(),transport,streamUsageSupported:usageSupported};
  }
  for(const part of decoder.push('',true))yield emit(part);
  let final=meter.metrics(true);
  if(config.provider==='openrouter'&&final.rateSource!=='provider'&&(hasOutput||hasThought||calls.size)&&getGeneration){
    const generation=await getGeneration(generationId);signal?.throwIfAborted();
    const count=generation?.tokens_completion??generation?.native_tokens_completion,input=generation?.tokens_prompt??generation?.native_tokens_prompt;
    if(final.completionTokens===undefined&&Number.isFinite(count))final.completionTokens=count;if(final.promptTokens===undefined&&Number.isFinite(input))final.promptTokens=input;
    const output=generation?.native_tokens_completion??final.completionTokens;
    if(generation?.generation_time>0&&output>0)final={...final,tokensPerSecond:output*1000/generation.generation_time,rateMs:generation.generation_time,rateSource:'openrouter'};
    else if(final.completionTokens>0&&final.rateMs>0)final={...final,tokensPerSecond:final.completionTokens*1000/final.rateMs,rateSource:'stream'};
  }
  if(final.totalTokens===undefined&&Number.isFinite(final.promptTokens)&&Number.isFinite(final.completionTokens))final.totalTokens=final.promptTokens+final.completionTokens;
  yield {type:'metrics',...final,transport,streamUsageSupported:usageSupported};
  if(calls.size)yield {type:'calls',calls:calls.calls()};
  yield {type:'done',...(!hasOutput&&!calls.size?{finish:hasThought?'reasoning_only':'empty'}:{})};
}
