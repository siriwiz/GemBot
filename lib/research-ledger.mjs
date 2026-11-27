// One ledger per user request. No cached data crosses runs, rooms or owners.
export function researchKey(name, args) {
  if (name === "read_web_page") {
    const url = new URL(args.url);
    url.hash = "";
    url.searchParams.sort();
    return name + " " + url.href;
  }
  return name + " " + String(args.query || "").trim().replace(/\s+/g, " ");
}

const permanent = /HTTP (?:400|401|403|404|405|410|415)\b|public internet addresses|standard port|unsupported source|invalid JSON|XML declarations|exceeds|too much data|too many times/i;
function blocked(message) {
  return Object.assign(new Error(message), { code: "PRISM_RESEARCH_REPEAT" });
}

export function researchSummary(entries = []) {
  return entries.slice(-12).map(({ key, state, attempts, error }) => ({ request: key, state, attempts, ...(error ? { error } : {}) }));
}

export async function runResearch(entries, name, args, execute, signal, save = () => {}) {
  signal?.throwIfAborted();
  const key = researchKey(name, args);
  let entry = entries.find(item => item.key === key);
  if (entry?.state === "completed") return structuredClone(entry.result);
  if (entry?.state === "running") throw blocked("This source is already being read by a colleague. Use its recorded task result instead of launching the same request.");
  if (entry?.state === "failed" && (entry.permanent || entry.attempts >= 2)) {
    throw blocked("This exact research request already failed" + (entry.permanent ? " and retrying it will not help" : " twice") + ": " + entry.error + " Use another relevant public source or return the limitation. Do not delegate the same retry to another agent.");
  }
  if (!entry) {
    // Bound persistent run size while retaining the most recent research evidence.
    if (entries.length >= 64) {
      const replace = entries.findIndex(item => item.state !== "running");
      if (replace < 0) throw blocked("Research requests are already in progress. Use their results first.");
      entries.splice(replace, 1);
    }
    entry = { key, state: "pending", attempts: 0 };
    entries.push(entry);
  }
  entry.state = "running";
  entry.attempts++;
  save();
  try {
    const result = await execute();
    signal?.throwIfAborted();
    if (result?.error) throw new Error(result.error);
    entry.result = structuredClone(result);
    entry.state = "completed";
    delete entry.error;
    return result;
  } catch (error) {
    entry.state = signal?.aborted ? "pending" : "failed";
    if (signal?.aborted) entry.attempts--;
    else {
      entry.error = String(error.message).slice(0, 1000);
      entry.permanent = permanent.test(entry.error);
    }
    throw error;
  } finally { save(); }
}
