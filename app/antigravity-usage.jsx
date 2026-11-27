import { useEffect, useState } from "react";
import { fullNumber } from "../lib/report-data";

const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const resetDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function AntigravityUsage({ api, active = true, refreshKey }) {
  const [groups, setGroups] = useState(null);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const result = await api({ action: "native_auth", provider: "antigravity", operation: "usage" }, controller.signal);
        if (!controller.signal.aborted) setGroups(result.groups || []);
      } catch {
        if (!controller.signal.aborted) setGroups([]);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 60000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [api, active, refreshKey]);

  return <div className="antigravity-usage">
    <strong>Antigravity account quota</strong>
    {!groups?.length && <small role="status">{groups ? "Quota unavailable" : "Checking quota…"}</small>}
    {groups?.map((group, index) => <section key={group.name + index} className="antigravity-quota-group">
      <h4>{group.name}</h4>
      {group.buckets.map((bucket, index) => <div key={bucket.name + index} className="antigravity-quota-bucket">
        <div><small>{bucket.name}</small><b>{bucket.remainingFraction == null ? fullNumber(bucket.remainingAmount) : percent.format(bucket.remainingFraction)}</b></div>
        {bucket.remainingFraction != null && <progress value={bucket.remainingFraction} max={1} aria-label={group.name + " · " + bucket.name} />}
        {bucket.resetsAt != null && <small>Resets <time dateTime={new Date(bucket.resetsAt).toISOString()}>{resetDate.format(bucket.resetsAt)}</time></small>}
      </div>)}
    </section>)}
  </div>;
}
