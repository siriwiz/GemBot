import {memo, useDeferredValue, useEffect, useRef, useState} from 'react';
import {PrismMarkdown} from './markdown';
import {nextStreamText} from '../lib/stream-text.mjs';

// Animate the presentation only; stored text, copies and model timings stay exact.
export const StreamingMarkdown = memo(function StreamingMarkdown({children, streaming, ...props}) {
  const target = useRef(children), shown = useRef(streaming ? '' : children);
  target.current = children;
  const [visible, setVisible] = useState(shown.current);
  const deferredVisible = useDeferredValue(visible);
  useEffect(() => {
    if (!streaming) { shown.current = target.current; setVisible(target.current); return; }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame, last = performance.now();
    function paint(now) {
      if (now - last >= 1000 / 60 - 1) {
        const next = reduced.matches || document.hidden ? target.current : nextStreamText(shown.current, target.current, Math.min(90, now - last));
        if (next !== shown.current) { shown.current = next; setVisible(next); }
        last = now;
      }
      frame = requestAnimationFrame(paint);
    }
    function flushHidden() { if (document.hidden) { shown.current = target.current; setVisible(target.current); } }
    frame = requestAnimationFrame(paint);
    document.addEventListener('visibilitychange', flushHidden);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', flushHidden); };
  }, [streaming]);
  return <PrismMarkdown {...props}>{streaming ? deferredVisible : children}</PrismMarkdown>;
});
