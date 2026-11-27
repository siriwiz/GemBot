import hljs from "highlight.js/lib/common";
import powershell from "highlight.js/lib/languages/powershell";
hljs.registerLanguage("powershell",powershell);
const aliases={js:"javascript",cjs:"javascript",mjs:"javascript",jsx:"javascript",ts:"typescript",tsx:"typescript",py:"python",sh:"bash",shell:"bash",ps1:"powershell",pwsh:"powershell",html:"xml",htm:"xml",svg:"xml",yml:"yaml",text:"plaintext",txt:"plaintext",plain:"plaintext",log:"plaintext"};
export function documentSyntax(path, format = "code") {
 if (format !== "code") return format;
 return path?.match(/\.([a-z0-9]+)$/iu)?.[1]?.toLowerCase() || "";
}
export function highlightCode(source,language="") {
 const requested=String(language).toLowerCase(),name=aliases[requested]||requested;
 if(!name||name==="plaintext"||!hljs.getLanguage(name))return null;
 try{return hljs.highlight(source,{language:name,ignoreIllegals:true}).value;}catch{return null;}
}
export function codeLanguageLabel(language="") {
 const key=language.toLowerCase(),name=aliases[key]||key;
 const labels={javascript:"JavaScript",typescript:"TypeScript",python:"Python",bash:"Shell",powershell:"PowerShell",json:"JSON",css:"CSS",xml:key==="svg"?"SVG":key==="html"||key==="htm"?"HTML":"XML",sql:"SQL",yaml:"YAML",markdown:"Markdown",plaintext:"Plain text"};
 return labels[name]||language||"Plain text";
}
