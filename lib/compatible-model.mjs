export const reasoningModes = [
  {id:"auto",label:"Auto · use a verified check"},
  {id:"default",label:"Provider default"},
  {id:"effort",label:"OpenAI · reasoning_effort"},
  {id:"qwen",label:"Qwen · enable_thinking"},
  {id:"template",label:"vLLM · chat_template_kwargs"},
  {id:"openrouter",label:"OpenRouter · reasoning"},
];
const protocols=new Set(["effort","qwen","template","openrouter"]);
const cleanUrl=value=>String(value||"").trim().replace(/\/+$/,"");
export const validEfforts = ["none","disabled","minimal","low","medium","high","xhigh","max"];
export function capabilityMatches(config,cap=config?.capabilities) {
  return Boolean(cap && cap.model===String(config.model||"").trim() && cleanUrl(cap.url)===cleanUrl(config.url) && (!config.reasoningMode||config.reasoningMode==="auto"||config.reasoningMode===cap.protocol));
}
export function compatibleSettings(value) {
  if(value?.provider!=="custom")return {};
  const settings={};
  if(reasoningModes.some(mode=>mode.id===value.reasoningMode))settings.reasoningMode=value.reasoningMode;
  const cap=value.capabilities;
  if(capabilityMatches(value,cap)&&protocols.has(cap.protocol)&&Number.isFinite(cap.checkedAt)){
    settings.capabilities={model:String(value.model||"").trim(),url:cleanUrl(value.url),protocol:cap.protocol,checkedAt:cap.checkedAt};
    for(const key of ["controlVerified","effortAccepted","thinkingObserved","thinkingText","streaming","usage","timings","streamUsageSupported","offAccepted"])if(typeof cap[key]==="boolean")settings.capabilities[key]=cap[key];
    if(Array.isArray(cap.supportedEfforts))settings.capabilities.supportedEfforts=[...new Set(cap.supportedEfforts.filter(value=>validEfforts.includes(value)))];
    if(settings.capabilities.supportedEfforts?.includes(cap.defaultEffort))settings.capabilities.defaultEffort=cap.defaultEffort;
  }
  return settings;
}
export function reasoningProtocol(config) {
  if(config?.provider==="strata")return "effort";
  if(config?.provider!=="custom")return null;
  if(config.reasoningMode==="default")return null;
  if(protocols.has(config.reasoningMode))return config.reasoningMode;
  if(capabilityMatches(config)&&(config.capabilities.controlVerified||config.capabilities.effortAccepted))return config.capabilities.protocol;
  return null;
}
export function thinkingChoices(config) {
  const protocol=reasoningProtocol(config);
  if(protocol==='effort'&&capabilityMatches(config)&&config.capabilities.supportedEfforts?.length)return config.capabilities.supportedEfforts.map(id=>({id:id==='disabled'?'none':id,label:{none:'Off',disabled:'Off',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max'}[id]}));
  return protocol==="qwen"||protocol==="template" ? [{id:"none",label:"Off"},{id:"high",label:"On"}] : protocol ? [{id:"none",label:"Off"},{id:"low",label:"Low"},{id:"medium",label:"Medium"},{id:"high",label:"High"}] : [];
}
export function thinkingDisplay(config,effort) {
  const options=thinkingChoices(config);
  if(!options.length)return "Auto";
  if(["qwen","template"].includes(reasoningProtocol(config)))return effort==="none"?"Off":"On";
  const defaultEffort=config.capabilities?.defaultEffort==='disabled'?'none':config.capabilities?.defaultEffort;
  return options.find(option=>option.id===effort)?.label||options.find(option=>option.id===defaultEffort)?.label||options[0].label;
}
export function reasoningParameters(config,effort) {
  if(!validEfforts.includes(effort))return {};
  if(effort==='none'&&capabilityMatches(config)&&config.capabilities.supportedEfforts?.includes('disabled'))effort='disabled';
  if(reasoningProtocol(config)==='effort'&&capabilityMatches(config)&&config.capabilities.supportedEfforts?.length&&!config.capabilities.supportedEfforts.includes(effort))effort=config.capabilities.defaultEffort||config.capabilities.supportedEfforts[0];
  switch(reasoningProtocol(config)){
    case "effort":return {reasoning_effort:effort};
    case "qwen":return {enable_thinking:effort!=="none"};
    case "template":return {chat_template_kwargs:{enable_thinking:effort!=="none"}};
    case "openrouter":return {reasoning:effort==="none"?{enabled:false}:{effort,exclude:false}};
    default:return {};
  }
}
export function reasoningCandidates(config) {
  const chosen=reasoningProtocol(config);
  if(chosen)return [chosen];
  let host="";try{host=new URL(config.url).hostname}catch{}
  if(host==="openrouter.ai")return ["openrouter"];
  if(/qwen|qwq/i.test(config.model||"")||/qwencloud|dashscope/i.test(host))return ["qwen","template"];
  return ["effort"];
}
export function preserveReasoning(config) {
  return ["strata","custom","ollama"].includes(config?.provider)&&reasoningProtocol(config)!=="openrouter";
}
