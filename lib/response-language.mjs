import { skillRequest } from "./workspace-skills.mjs";

const languages={th:"Thai",en:"English",zh:"Chinese",ja:"Japanese",ko:"Korean"};
export const languageDeliveryWarning = "The model could not return a validated reply in the requested language. The original response is available below.";
export function responseLanguage(text="") {
 text=skillRequest(text)?.prompt || text;
 const explicit=/(?:เป็นภาษา|to |in )\s*(อังกฤษ|ภาษาไทย|ไทย|จีน|ญี่ปุ่น|เกาหลี|English|Thai|Chinese|Japanese|Korean)/iu.exec(text) || /(?:ตอบ|เขียน|ใช้ภาษา|ขอภาษา|อธิบาย|แปลเป็น|reply|respond|answer|write|translate).{0,20}?(อังกฤษ|ภาษาไทย|ไทย|จีน|ญี่ปุ่น|เกาหลี|English|Thai|Chinese|Japanese|Korean)/iu.exec(text);
 if(explicit){const value=explicit[1].toLowerCase();return /อังกฤษ|english/u.test(value)?"en":/ญี่ปุ่น|japanese/u.test(value)?"ja":/เกาหลี|korean/u.test(value)?"ko":/จีน|chinese/u.test(value)?"zh":"th";}
 if(/[\u0e00-\u0e7f]/u.test(text))return "th";
 if(/[\u3040-\u30ff]/u.test(text))return "ja";
 if(/[\uac00-\ud7af]/u.test(text))return "ko";
 if(/[\u4e00-\u9fff]/u.test(text))return "zh";
 return "en";
}
export function languageInstruction(language){return `The user's requested response language is ${languages[language]||language}. Write all user-facing prose and handoff replies in that language. Do not inherit the language of old assistant replies or source documents. Preserve code, paths, quotations and proper names. This does not change the current task or tool permissions.`;}
export function wrongResponseLanguage(language,text,sourceText=""){
 let prose=text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`]*`|https?:\/\/[^\s)]+|[A-Za-z]:[\\/][^\s]+|“[^”]*”|「[^」]*」|"[^"\n]*"|^\s*>.*$/gmu,"");
 for(const term of sourceText.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/gu)||[])prose=prose.replaceAll(term,"");
 const thai=(prose.match(/[\u0e00-\u0e7f]/gu)||[]).length,latin=(prose.match(/[a-z]/giu)||[]).length,cjk=(prose.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/gu)||[]).length;
 if(language==="th")return cjk>=2||thai<6&&latin>100;
 if(language==="en")return thai>12||cjk>6;
 if(language==="zh")return thai>12||cjk<2&&latin>100;
 if(language==="ja")return thai>12||cjk<2&&latin>100;
 if(language==="ko")return thai>12||cjk<2&&latin>100;
 return false;
}
// Protect exact evidence before asking a model to translate prose.
export function protectDelivery(text){
 const values=[];
 const protectedText=text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`]*`|https?:\/\/[^\s)\]]+|[A-Za-z]:[\\/][^\s]+|-?\d+(?:[.,]\d+)*/gu,value=>{const token=`⟦GEM_${values.length}⟧`;values.push(value);return token;});
 return {text:protectedText,restore(candidate){for(let i=0;i<values.length;i++){const marker=`⟦GEM_${i}⟧`;if(candidate.split(marker).length!==2)return null;}if((candidate.match(/⟦GEM_\d+⟧/gu)||[]).length!==values.length)return null;return candidate.replace(/⟦GEM_(\d+)⟧/gu,(_,index)=>values[Number(index)]);}};
}
