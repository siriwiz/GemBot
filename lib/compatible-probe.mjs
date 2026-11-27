import {readStream} from './pipeline.js';
import {reasoningCandidates,validEfforts} from './compatible-model.mjs';
import {providerReplyFailure} from './provider-failure.mjs';
export async function checkCompatibleModel({config,send,signal,onProgress,onUsage}) {
  config={...config,model:String(config.model||'').trim(),url:String(config.url||'').trim()};
  let declared=[];let declaredDefault;
  try{const catalog=await send({action:'models',config},signal);const model=catalog.modelDetails?.find(item=>item.id===config.model);declared=Array.isArray(model?.reasoning?.efforts)?[...new Set(model.reasoning.efforts.filter(value=>validEfforts.includes(value)))]:[];declaredDefault=model?.reasoning?.default;}catch(error){if(signal?.aborted)throw error;}
  const offEffort=declared.find(value=>['none','disabled'].includes(value));
  const onEffort=declared.find(value=>!['none','disabled'].includes(value))||'medium';
  const ask=async(protocol,effort)=>{
    signal?.throwIfAborted();let thought=false,text='',metrics={};
    const started=performance.now();
    const response=await send({action:'chat',config:{...config,reasoningMode:protocol,capabilities:undefined},reasoningEffort:effort,maxOutputTokens:1024,messages:[{role:'system',content:'You are a helpful assistant. Answer the following capability-check question accurately and briefly. No tools are needed.'},{role:'user',content:'Calculate (17 × 19) + (23 × 11). Give the result in one brief sentence.'}]},signal);
    const done=await readStream(response,packet=>{if(packet.type==='thought'&&packet.text?.trim())thought=true;if(packet.type==='text'&&text!==null){text+=packet.text||'';if(text.length>1024)text=null;}if(packet.type==='metrics')metrics={...metrics,...packet};});
    const {type,...usage}=metrics;onUsage?.({...usage,elapsedMs:performance.now()-started});
    const failure=providerReplyFailure(text,config.provider);if(failure)throw new Error(failure.message);
    return {thought:thought||(metrics.reasoningTokens>0),thinkingText:thought,visible:text===null||Boolean(text?.trim()),metrics,finish:done.finish};
  };
  let on,protocol,lastError;
  for(const candidate of reasoningCandidates(config)){
    onProgress?.('Checking Thinking on…');
    try{on=await ask(candidate,declared.length?onEffort:'medium');protocol=candidate;break;}catch(error){lastError=error;if(!/endpoint rejected this Thinking parameter/.test(error.message))throw error;}
  }
  if(!on)throw lastError||new Error('This endpoint did not accept the tested Thinking settings.');
  if(!declared.length||offEffort)onProgress?.('Checking Thinking off…');let off;
  if(!declared.length||offEffort)try{off=await ask(protocol,offEffort||'none');}catch(error){if(signal?.aborted)throw error;if(!/HTTP 400|HTTP 422/.test(error.message))throw error;}
  return {model:config.model,url:String(config.url||'').trim().replace(/\/+$/,''),protocol,checkedAt:Date.now(),...(declared.length?{supportedEfforts:declared,defaultEffort:declared.includes(declaredDefault)?declaredDefault:onEffort,effortAccepted:Boolean(on.visible&&!on.finish)}:{}),thinkingObserved:on.thought||Boolean(off?.thought),thinkingText:on.thinkingText||Boolean(off?.thinkingText),controlVerified:Boolean(on.thought&&off&&!off.thought&&off.visible&&!off.finish),offAccepted:Boolean(off&&!off.finish&&off.visible),streaming:on.metrics.transport==='sse',usage:Number.isFinite(on.metrics.completionTokens)||Number.isFinite(off?.metrics.completionTokens),timings:on.metrics.rateSource==='provider'||off?.metrics.rateSource==='provider',...(typeof on.metrics.streamUsageSupported==='boolean'?{streamUsageSupported:on.metrics.streamUsageSupported}:{})};
}
