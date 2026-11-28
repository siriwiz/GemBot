import {memo, useEffect, useLayoutEffect, useRef} from 'react';
import {activityPhase} from '../lib/activity-phase.mjs';
import { MessageCircleQuestion } from "lucide-react";

// Time is local and monotonic: model packets do not drive or reset this clock.
export const LiveElapsed = memo(function LiveElapsed({startedAt}) {
 const element=useRef(null), start=useRef(startedAt ?? performance.now());
 useLayoutEffect(()=>{if(Number.isFinite(startedAt))start.current=startedAt;},[startedAt]);
 useEffect(()=>{
  let frame,previous=-1;
  const tick=()=>{const elapsed=Math.max(0,performance.now()-start.current),hundredths=Math.floor(elapsed/10);
   if(hundredths!==previous&&element.current){element.current.textContent=elapsed<60000?(hundredths/100).toFixed(2)+'s':Math.floor(elapsed/60000)+'m '+((hundredths/100)%60).toFixed(2)+'s';previous=hundredths;}
   frame=requestAnimationFrame(tick);
  };tick();return()=>cancelAnimationFrame(frame);
 },[]);
 return <span ref={element} className="running-time" aria-label="Elapsed time" aria-live="off"/>;
});
export function GemWorkMotion() {
 return <svg className="gem-work-motion" viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><g className="gem-work-facets"><path d="M4 8 9 3h7l5 5-9 13Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/><path d="M4 8h17M9 3l-1 5 4 13 5-13-1-5M8 8h9" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/><path className="gem-work-shine" d="m9 3 3 5H4Z" fill="currentColor"/></g></svg>;
}
export function ResponseStatus({phase,startedAt}) {
 const normalized=activityPhase(phase);
 if(normalized==="question")return <div className="response-status gem-work-status" role="status"><MessageCircleQuestion size={16}/>Waiting for you</div>;
 const label=normalized==='approval'?'Awaiting approval':normalized==='learning'?'Saving memory':'Mining ideas';
 return <div className={"response-status gem-work-status" + (label === 'Mining ideas' ? ' gem-shimmer-row' : '')}><GemWorkMotion/><span className={label === 'Mining ideas' ? 'gem-work-label' : undefined} role="status" aria-live="polite">{label}</span><span className="gem-work-separator" aria-hidden="true">·</span><LiveElapsed startedAt={startedAt}/></div>;
}
