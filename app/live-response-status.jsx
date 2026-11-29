import { memo, useLayoutEffect, useRef } from 'react';
import {activityPhase} from '../lib/activity-phase.mjs';
import { MessageCircleQuestion } from "lucide-react";

// The run or task owns the start time. Frames only control when it is painted.
export const LiveElapsed = memo(function LiveElapsed({ startedAt }) {
  const element = useRef(null);
  useLayoutEffect(() => {
    let frame;
    let previous = -1;

    function tick() {
      const hundredths = Math.max(0, Math.floor((Date.now() - startedAt) / 10));
      if (hundredths !== previous && element.current) {
        const minutes = Math.floor(hundredths / 6000);
        const seconds = ((hundredths % 6000) / 100).toFixed(2) + 's';
        element.current.textContent = minutes ? minutes + 'm ' + seconds : seconds;
        previous = hundredths;
      }
      frame = requestAnimationFrame(tick);
    }

    function syncVisibility() {
      cancelAnimationFrame(frame);
      if (!document.hidden) tick();
    }

    document.addEventListener('visibilitychange', syncVisibility);
    syncVisibility();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, [startedAt]);
  return <span ref={element} className="running-time" aria-label="Elapsed time" aria-live="off" />;
});
export function GemWorkMotion() {
 return <svg className="gem-work-motion" viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><g className="gem-work-facets"><path d="M4 8 9 3h7l5 5-9 13Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/><path d="M4 8h17M9 3l-1 5 4 13 5-13-1-5M8 8h9" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/><path className="gem-work-shine" d="m9 3 3 5H4Z" fill="currentColor"/></g></svg>;
}
export function ResponseStatus({phase,startedAt}) {
 const normalized=activityPhase(phase);
 if(normalized==="question")return <div className="response-status gem-work-status" role="status"><MessageCircleQuestion size={16}/>Waiting for you</div>;
 const label=normalized==='approval'?'Awaiting approval':normalized==='learning'?'Saving memory':'Mining ideas';
 return <div className={"response-status gem-work-status" + (label === 'Mining ideas' ? ' gem-shimmer-row' : '')}><GemWorkMotion/><span className={label === 'Mining ideas' ? 'gem-work-label' : undefined} role="status" aria-live="polite">{label}</span>{Number.isFinite(startedAt) && <><span className="gem-work-separator" aria-hidden="true">·</span><LiveElapsed startedAt={startedAt}/></>}</div>;
}
