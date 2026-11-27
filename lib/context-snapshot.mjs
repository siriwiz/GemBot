import {estimatedTokens,estimateMessageTokens} from './context-budget.mjs';
import {contextProfile} from './context-profile.mjs';
const bounded=value=>typeof value==='string'?value.trim().slice(0,240):'';
const unique=(items,key)=>[...new Map(items.map(item=>[item[key],item])).values()].slice(0,24);
export function captureContext({messages=[],tools=[],agent={},config={},memories=[],skills=[],attachments=[],artifacts=[],historyCount=0,compactedHistory=false,now=Date.now()}={}) {
 const text=messages.flatMap(message=>typeof message.content==='string'?[message.content]:Array.isArray(message.content)?message.content.filter(part=>typeof part.text==='string').map(part=>part.text):[]).join('\n');
 const fileRefs=attachments.filter(file=>bounded(file.name)&&text.includes(file.name)).map(file=>({name:bounded(file.name),kind:'attachment'}));
 for(const message of messages){
  if(message.role!=='tool'||typeof message.content!=='string')continue;
  try{const value=JSON.parse(message.content);if(typeof value.path==='string')fileRefs.push({name:bounded(value.path),kind:'tool result'});}catch{}
 }
 const roles=messages.reduce((counts,message)=>({...counts,[message.role]:(counts[message.role]||0)+1}),{});
 const instructions=[];
 const {window:contextWindow,source:contextWindowSource,inputBudget}=contextProfile(config);
 const tokenBreakdown={system:0,tools:tools.length?estimatedTokens(JSON.stringify(tools)):0,messages:0,toolResults:0};
 for(const message of messages){const key=message.role==='system'?'system':message.role==='tool'?'toolResults':'messages';tokenBreakdown[key]+=estimateMessageTokens(message);}
 if(messages.some(message=>message.role==='system'&&message.content))instructions.push('System and tool instructions');
 if(agent.prompt&&text.includes(agent.prompt))instructions.push('Agent instructions');
 if(agent.personality&&text.includes(agent.personality))instructions.push('Personality and voice');
 return {version:1,capturedAt:now,stage:'prepared-request',agentId:bounded(agent.id),agent:bounded(agent.name),model:bounded(config.model),provider:bounded(config.provider),
  estimatedInputTokens:Object.values(tokenBreakdown).reduce((sum,value)=>sum+value,0),reportedInputTokens:null,contextWindow,contextWindowSource,inputBudget,
  messageCount:messages.length,roles,tokenBreakdown,historyCount:Math.max(0,Number(historyCount)||0),
  compacted:compactedHistory||messages.some(message=>typeof message.content==='string'&&message.content.startsWith('Earlier conversation excerpts and recorded tool evidence.')),
  compactedToolResults:messages.filter(message=>message.role==='tool'&&typeof message.content==='string'&&/"compacted"\s*:\s*true/u.test(message.content)).length,
  toolCount:tools.length,instructions,
  memories:unique(memories.filter(note=>bounded(note.id)&&bounded(note.title)).map(({id,title})=>({id:bounded(id),title:bounded(title)})),'id'),
  skills:[...new Set(skills.map(bounded).filter(Boolean))].slice(0,16),
  files:unique(fileRefs.filter(file=>file.name),'name'),
  artifacts:unique(artifacts.filter(item=>bounded(item.id)&&text.includes(item.id)).map(item=>({id:bounded(item.id),title:bounded(item.title)||'Document',language:bounded(item.language)})),'id')
 };
}
export function latestContext(chat, agentId) {
 const message=chat?.messages?.findLast(message=>message.role==='assistant'&&(!agentId||(message.contextSnapshot?.agentId||message.agentId)===agentId)&&(message.contextSnapshot?.version===1||Number.isFinite(message.contextTokens??message.contextEstimate)));
 if(!message)return null;
 const snapshot=message.contextSnapshot?.version===1?message.contextSnapshot:null;
 const reported=snapshot?Number.isFinite(snapshot.reportedInputTokens)?snapshot.reportedInputTokens:null:Number.isFinite(message.contextTokens)?message.contextTokens:null;
 return {messageId:message.id,agent:snapshot?.agent||message.agentName||'Agent',at:snapshot?.capturedAt||message.at,
  tokens:reported??snapshot?.estimatedInputTokens??message.contextEstimate,estimated:reported===null,snapshot};
}
