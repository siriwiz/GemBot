// Rebrand product prose without changing code, tool identifiers, URLs or paths.
export function gemInstructionText(text) {
 if(typeof text!=='string')return text;
 return text.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((part,index)=>index%2?part:part.replace(/\bPrism Assistant\b/g,'Gem').replace(/\bYou are Prism\b/g,'You are Gem').replace(/คุณคือ Prism\b/g,'คุณคือ Gem').replace(/(?<![\w/:\\.-])Prism(?![\w/:\\.-])/g,'GemBot')).join('');
}
const bundled=new Set(['prism','builder','research','creative','reviewer','qa','pentest']);
export function migrateAgentInstructionBrand(agent){
 if(!bundled.has(agent.id))return agent;
 return {...agent,prompt:gemInstructionText(agent.prompt),personality:gemInstructionText(agent.personality)};
}
