export const fullNumber = value => Number.isFinite(value) ? new Intl.NumberFormat().format(value) : "—";
export const compactNumber = value => Number.isFinite(value) ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value) : "—";
export const money = value => Number.isFinite(value) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(value) : "—";

export function tokenTotal(row) {
  return Number.isFinite(row.totalTokens) ? row.totalTokens : Number.isFinite(row.promptTokens) && Number.isFinite(row.completionTokens) ? row.promptTokens + row.completionTokens : undefined;
}

export function totals(rows) {
  const counts = rows.map(tokenTotal).filter(Number.isFinite);
  return { tokens: counts.length ? counts.reduce((total, value) => total + value, 0) : undefined, known: counts.length, requests: rows.length };
}

export function dayKey(at) {
  const date = new Date(at);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function reportRange(days, now = new Date()) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - days + 1);
  const dates = Array.from({ length: days }, (_, index) => {
    const day = new Date(start);
    day.setDate(day.getDate() + index);
    return dayKey(day);
  });
  return { dates, start: start.getTime() };
}
