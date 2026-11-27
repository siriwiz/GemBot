const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
export function nextStreamText(current, target, elapsedMs) {
  if (!target.startsWith(current) || target.length - current.length > 4000) return target;
  if (current === target) return current;
  const pending = target.slice(current.length);
  const budget = Math.max(1, Math.ceil(pending.length * Math.min(1, elapsedMs / 90)));
  let end = 0;
  for (const part of graphemes.segment(pending.slice(0, budget + 96))) {
    if (end && part.index + part.segment.length > budget) break;
    end = part.index + part.segment.length;
  }
  return current + pending.slice(0, end);
}
