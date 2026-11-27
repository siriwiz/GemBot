"use client";

import { copyText } from "../lib/copy-text";
import dynamic from "next/dynamic";
const DiagramCard=dynamic(()=>import("./diagram-card"),{ssr:false,loading:()=> <div className="diagram-loading">Preparing diagram…</div>});
import {Children,isValidElement,memo,useEffect,useMemo,useRef,useState} from "react";
import {Check,Code2,Copy,FileText} from "lucide-react";
import {highlightCode,codeLanguageLabel} from "../lib/code-highlight.mjs";
export const CodeCard=memo(function CodeCard({source,language=""}) {
 const html=useMemo(()=>highlightCode(source,language),[source,language]);
 const [copied,setCopied]=useState(false),[error,setError]=useState(false),timer=useRef(null);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 async function copy(){try{await copyText(source);setCopied(true);setError(false);clearTimeout(timer.current);timer.current=setTimeout(()=>setCopied(false),1800);}catch{setError(true);}}
 const lines=source.split("\n").length,label=codeLanguageLabel(language),Icon=html===null?FileText:Code2;
 return <section className="code-card" data-language={language||"plaintext"} aria-label={label+" block"}>
  <header className="code-card-header"><span><Icon size={15}/><strong>{label}</strong><small>{lines} {lines===1?"line":"lines"}</small></span><button type="button" aria-label={"Copy "+label} onClick={copy}>{copied?<Check size={14}/>:<Copy size={14}/>}<span>{copied?"Copied":"Copy"}</span></button></header>
  <pre className={"code-card-content"+(html===null?" code-card-plain":"")} tabIndex={0} aria-label={label+" source"}>{html===null?<code>{source}</code>:<code dangerouslySetInnerHTML={{__html:html}}/>}</pre>
  {error&&<small className="code-card-error" role="status">Could not copy. Select the text to copy it.</small>}
 </section>;
});
export function FencedCodeCard({children}) {
 const code=Children.toArray(children).find(isValidElement);
 const language=code?.props.className?.match(/(?:^|\s)language-([^\s]+)/u)?.[1]||"";
 const source=typeof code?.props.children==="string"?code.props.children.replace(/\n$/,""):null;
 if(source!==null&&["mermaid","flowchart"].includes(language.toLowerCase()))return <DiagramCard source={source}/>;
 return source===null?<pre>{children}</pre>:<CodeCard source={source} language={language}/>;
}
