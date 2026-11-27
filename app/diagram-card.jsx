"use client";
import {useEffect,useRef,useState} from 'react';
import {Code2,Download,GitBranch,Minus,Plus} from 'lucide-react';
let queue=Promise.resolve();
let sequence=0;
export default function DiagramCard({source}) {
 const root=useRef(null),[theme,setTheme]=useState('black'),[result,setResult]=useState(null),[error,setError]=useState(false),[pending,setPending]=useState(true),[zoom,setZoom]=useState(1);
 useEffect(()=>{const studio=root.current?.closest('.studio');if(!studio)return;const update=()=>setTheme(studio.dataset.theme||'white');update();const observer=new MutationObserver(update);observer.observe(studio,{attributes:true,attributeFilter:['data-theme']});return()=>observer.disconnect();},[]);
 useEffect(()=>{let disposed=false;setPending(true);setError(false);const timer=setTimeout(()=>{
  const job=async()=>{try{const {default:mermaid}=await import('mermaid');if(disposed)return;
   await document.fonts.ready;
   const dark=['black','dark'].includes(theme);
   mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,maxTextSize:20000,theme:'base',flowchart:{htmlLabels:false,curve:'basis',padding:20,nodeSpacing:35,rankSpacing:48},themeVariables:{fontFamily:'Inter, Noto Sans Thai, sans-serif',fontSize:'14px',primaryColor:dark?'#202b3d':'#edf3ff',primaryTextColor:dark?'#edf2fc':'#17243b',primaryBorderColor:dark?'#6c8bb7':'#8ca8ce',lineColor:dark?'#8497b4':'#7b8da8',secondaryColor:dark?'#26372f':'#eaf7ef',tertiaryColor:dark?'#302c3e':'#f1ecfa',background:dark?'#161616':'#ffffff'},secure:['securityLevel','startOnLoad','maxTextSize','suppressErrorRendering','maxEdges','htmlLabels']});
   const clean=source.replace(/^---[\s\S]*?---\s*/u,'').replace(/%%\{[\s\S]*?\}%%/gu,'');
   const {svg}=await mermaid.render('gembot-diagram-'+(++sequence),clean);
   if(!disposed){setResult({source,theme,svg});setError(false);}
  }catch{if(!disposed){setResult(null);setError(true);}}finally{if(!disposed)setPending(false);}};
  queue=queue.then(job,job);
 },450);return()=>{disposed=true;clearTimeout(timer);};},[source,theme]);
 const current=result?.source===source&&result?.theme===theme?result:null;
 function download(){if(!current)return;const url=URL.createObjectURL(new Blob([current.svg],{type:'image/svg+xml'})),link=document.createElement('a');link.href=url;link.download='gembot-flowchart.svg';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section ref={root} className="chat-diagram-card" aria-label="Flowchart"><header><span><GitBranch size={15}/><strong>Flowchart</strong></span><div><button type="button" aria-label="Zoom out diagram" onClick={()=>setZoom(v=>Math.max(.5,v-.25))} disabled={zoom<=.5}><Minus size={14}/></button><button type="button" aria-label="Reset diagram zoom" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button><button type="button" aria-label="Zoom in diagram" onClick={()=>setZoom(v=>Math.min(3,v+.25))} disabled={zoom>=3}><Plus size={14}/></button><button type="button" aria-label="Download diagram SVG" onClick={download} disabled={!current}><Download size={14}/></button></div></header>
 {current?<div className="chat-diagram-viewport" tabIndex={0} aria-label="Diagram preview"><img alt="Rendered flowchart" src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(current.svg)} style={{width:zoom*100+'%'}}/></div>:<p className="diagram-loading" role="status">{pending?'Preparing diagram…':'Diagram could not render. Check the source below.'}</p>}
 <details key={error?'error':'source'} open={error||undefined}><summary><Code2 size={13}/> View source</summary><pre tabIndex={0}><code>{source}</code></pre></details></section>;
}
