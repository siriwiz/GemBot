"use client";
import {useEffect,useId,useRef} from "react";
import {PRISM_SHAPES,adjustHex,normalizePrismAvatar,fittedPrismViewBox} from "../lib/prism-avatar.mjs";
const paints=new Set();let frame=0,last=0;
function tick(now){if(now-last>1000/30){for(const paint of paints)paint(now);last=now;}frame=paints.size?requestAnimationFrame(tick):0;}
function subscribe(paint){paints.add(paint);if(!frame)frame=requestAnimationFrame(tick);}
function unsubscribe(paint){paints.delete(paint);if(!paints.size){cancelAnimationFrame(frame);frame=0;}}
function Eyes({shape,mood,color}){
 const {x,y}=shape.eyeCenter;
 return <g fill={color} stroke={color} strokeLinecap="round" strokeLinejoin="round">{[-12,12].map((offset,i)=>{
  const cx=x+offset;
  return mood==="happy"?<path key={i} d={`M${cx-6.5} ${y+3}Q${cx} ${y-7.5} ${cx+6.5} ${y+3}`} strokeWidth="6.4" fill="none"/>:mood==="excited"?<path key={i} stroke="none" d={`M${cx} ${y-10}l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z`}/>:mood==="focus"?<path key={i} stroke="none" d={`M${cx-7} ${y-4}l14 ${i?-3:3}v6h-14Z`}/>:<rect key={i} stroke="none" x={cx-3.4} y={y-8-(mood==="thinking"&&i?3:0)} width="6.8" height={mood==="thinking"&&i?11:16} rx="3.4"/>;
 })}</g>;
}
export function PrismAvatar({value,className="",interactive=true,fitted=false}){
 const config=normalizePrismAvatar(value),root=useRef(null),body=useRef(null),eyes=useRef(null),blink=useRef(null),id=useId().replaceAll(":","");
 const signature=JSON.stringify(config);
 useEffect(()=>{
  const host=root.current;if(!host||!interactive||!config)return;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");let visible=false;const cursor={x:0,y:0},current={x:0,y:0};
  function paint(now){current.x+=(cursor.x-current.x)*.14;current.y+=(cursor.y-current.y)*.14;
   body.current?.setAttribute("transform",`translate(${current.x*6*config.depth} ${current.y*4*config.depth}) rotate(${current.x*5*config.depth} 70 70)`);
   eyes.current?.setAttribute("transform",`translate(${current.x*8} ${current.y*6})`);
   const open=config.mood==="happy"||config.mood==="excited"||now%3900>130;
   blink.current?.setAttribute("transform",`translate(0 ${shape.eyeCenter.y}) scale(1 ${open?1:.12}) translate(0 ${-shape.eyeCenter.y})`);
   host.dataset.frame=String(now);
  }
  function sync(){unsubscribe(paint);const active=visible&&!document.hidden&&!reduced.matches;host.dataset.motion=active?"running":"static";if(active)subscribe(paint);else{cursor.x=cursor.y=current.x=current.y=0;paint(1000);}}
  function move(e){if(!visible||reduced.matches||document.hidden||!config.tracking)return;const r=host.getBoundingClientRect();cursor.x=Math.max(-1,Math.min(1,(e.clientX-r.left-r.width/2)/Math.max(r.width,160)));cursor.y=Math.max(-1,Math.min(1,(e.clientY-r.top-r.height/2)/Math.max(r.height,160)));}
  const io=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting;sync();});io.observe(host);
  window.addEventListener("pointermove",move,{passive:true});document.addEventListener("visibilitychange",sync);reduced.addEventListener("change",sync);
  return()=>{unsubscribe(paint);io.disconnect();window.removeEventListener("pointermove",move);document.removeEventListener("visibilitychange",sync);reduced.removeEventListener("change",sync);};
 },[signature,interactive]);
 if(!config)return null;
 const shape=PRISM_SHAPES.find(shape=>shape.id===config.shape)||PRISM_SHAPES[0];
 return <span ref={root} className={"prism-avatar-art "+className} data-motion="static" data-preset={config.motion} style={{"--gem-speed":config.speed,"--gem-color":config.primary}} aria-hidden="true">
  <svg viewBox={fitted?fittedPrismViewBox(shape):"0 0 140 140"} fill="none"><defs><clipPath id={id+"clip"}><path d={shape.silhouette}/></clipPath><linearGradient id={id+"shine"}><stop stopColor="white" stopOpacity="0"/><stop offset=".5" stopColor="white" stopOpacity=".6"/><stop offset="1" stopColor="white" stopOpacity="0"/></linearGradient></defs>
   <g className={interactive?"gem-motion":""}><g ref={body}><g clipPath={`url(#${id}clip)`}>{config.style==="flat"?<path d={shape.silhouette} fill={config.primary}/>:shape.facets.map((facet,i)=><path key={i} d={facet.d} fill={adjustHex(config.primary,facet.tone)}/>)}{config.style==="prism"&&<path d={shape.ridges} stroke={adjustHex(config.primary,34)} strokeWidth=".9" strokeOpacity=".55"/>}{config.shimmer&&<rect className="gem-shimmer" x="-140" y="0" width="140" height="140" fill={`url(#${id}shine)`}/>}</g><g ref={eyes}><g ref={blink}><Eyes shape={shape} mood={config.mood} color={config.eyes}/></g></g></g></g>
   {config.particles&&[0,1,2,3].map(i=><rect className="gem-particle" key={i} x={10+i*36} y={12+i%2*104} width="3" height="3" fill={config.primary} style={{animationDelay:`${i*.4}s`}}/>)}
  </svg>
 </span>;
}
