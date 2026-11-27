import { useEffect, useState } from "react";
import { Activity, ArrowLeft, FlaskConical } from "lucide-react";
import { Button, PageHeading, Status } from "./visuals";

export function HarnessEvals({ api, openRuns }) {
  const [suite, setSuite] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let ignore = false;
    let timer;
    async function poll() {
      try {
        const result = await api({ action: "harness_eval", operation: "status" });
        if (!ignore) setSuite(result.suite);
      } catch (error) {
        if (!ignore) setNotice({ error: true, text: error.message });
      } finally { if (!ignore) timer = setTimeout(poll, 1200); }
    }
    void poll();
    return () => { ignore = true; clearTimeout(timer); };
  }, [api]);

  async function start() {
    setBusy(true);
    setNotice(null);
    try { setSuite((await api({ action: "harness_eval", operation: "start" })).suite); }
    catch (error) { setNotice({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }

  return <section className="management run-center">
    <PageHeading title="Harness Evals" detail="Run Strata against disposable projects and verify the actual files and command results."
      action={<Button onClick={openRuns}><ArrowLeft size={15} /> Run history</Button>} />
    <div className="panel eval-panel">
      <div className="action-row"><Button variant="primary" disabled={busy || suite?.status === "running"} onClick={start}><FlaskConical size={16} /> Run Strata suite</Button>
        {suite && <span className="run-state" data-state={suite.status}>{suite.status}</span>}</div>
      <Status message={notice} />
      {suite?.model && <p className="field-note">{suite.model} · {suite.results.filter(item => item.passed).length}/{suite.cases} passed</p>}
      {suite?.error && <p className="run-error">{suite.error}</p>}
      {suite?.results.map(item => <details className="trace" key={item.name}>
        <summary><Activity size={14} /> {item.name} · {item.passed ? "Pass" : "Fail"} · {(item.ms / 1000).toFixed(1)}s{Number.isFinite(item.tokens) ? " · " + item.tokens + " tokens" : ""}</summary>
        <p>{item.evidence}</p>{item.error && <p className="run-error">{item.error}</p>}
      </details>)}
    </div>
  </section>;
}

