// Keep storage intact: repair only copied text and outgoing provider payloads.
export function wellFormedText(value) {
  const text = String(value ?? "");
  if (typeof text.toWellFormed === "function") return text.toWellFormed();
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, pair => pair.length === 2 ? pair : "\uFFFD");
}

export function safeTextSlice(value, start = 0, end) {
  const text = wellFormedText(value), length = text.length;
  const index = (value, fallback) => {
    if (value === undefined) return fallback;
    const n = Math.trunc(Number(value) || 0);
    return n < 0 ? Math.max(length + n, 0) : Math.min(n, length);
  };
  let from = index(start, 0), to = index(end, length);
  const low = n => n >= 0xDC00 && n <= 0xDFFF;
  const high = n => n >= 0xD800 && n <= 0xDBFF;
  if (from > 0 && low(text.charCodeAt(from)) && high(text.charCodeAt(from - 1))) from++;
  if (to > 0 && low(text.charCodeAt(to)) && high(text.charCodeAt(to - 1))) to--;
  return text.slice(from, Math.max(from, to));
}

export function wellFormedPayload(value) {
  if (typeof value === "string") return wellFormedText(value);
  if (Array.isArray(value)) return value.map(wellFormedPayload);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [wellFormedText(key), wellFormedPayload(item)]));
  return value;
}