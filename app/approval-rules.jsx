import { useEffect, useRef, useState } from "react";
import { Check, ShieldCheck, ShieldOff, X } from "lucide-react";
import { Button } from "./visuals";

export function delegationLabel(scope) {
  if (!scope) return "";
  if (scope.tool === "run_node_check") return "Run Node check " + scope.path;
  const action = scope.tool === "make_directory" ? "Create folders" : "Create new " + scope.extension + " files";
  return action + " directly in " + (scope.path === "." ? "the project root" : scope.path + "/");
}

export function ApprovalRules({ roomId, runId, request, close }) {
  const panel = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => { panel.current?.scrollIntoView({ block: "start" }); }, []);

  useEffect(() => {
    let current = true;
    request("list_approval_rules", { roomId, id: runId }).then(value => {
      if (current) { setData(value); setError(""); }
    }, failure => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [request, roomId, runId, version]);

  async function change(operation, ruleId) {
    setBusy(true);
    setError("");
    try {
      await request(operation, { roomId, id: runId, ruleId });
      setVersion(value => value + 1);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section ref={panel} className="inline-approval delegation-panel" aria-label="Approval rules">
    <header className="inline-approval-head">
      <span className="inline-approval-icon"><ShieldCheck size={19} /></span>
      <div className="inline-approval-heading"><strong>Approve for me</strong><small>Rules for this Local Work conversation</small></div>
      <button type="button" className="icon-btn" aria-label="Close approval rules" onClick={close}><X size={17} /></button>
    </header>
    <div className="inline-approval-body">
      {error && <p className="message-error" role="alert">{error}</p>}
      {!data && !error && <p className="field-note" role="status">Loading approval rules…</p>}
      {data && <>
        <div className="delegation-section"><h3>Active rules</h3><button className="text-btn" type="button" onClick={() => setVersion(value => value + 1)}>Refresh</button></div>
        {!data.rules.length && <p className="field-note">Choose Approve for this run on an eligible request to delegate it.</p>}
        {data.rules.map(rule => <article key={rule.id} className="delegation-entry">
          <strong>{delegationLabel(rule)}</strong>
          <small>{rule.agentName} · {rule.runId ? "This run" : "Saved rule"} · {rule.uses}/{rule.limit} used</small>
          <code>{rule.root}</code>
          <small>Expires {new Date(rule.expiresAt).toLocaleString()}</small>
          <Button disabled={busy} onClick={() => void change("revoke_approval_rule", rule.id)}><ShieldOff size={14} /> Revoke</Button>
        </article>)}
        <div className="delegation-section"><h3>Suggestions from approvals</h3></div>
        {!data.proposals.length && <p className="field-note">Suggestions appear after similar approvals in separate runs.</p>}
        {data.proposals.map(proposal => <article key={proposal.id} className="delegation-entry">
          <strong>{delegationLabel(proposal.scope)}</strong>
          <small>{proposal.scope.agentName} · Up to 30 actions in 7 days</small>
          <code>{proposal.scope.root}</code>
          <details className="trace">
            <summary>Past decisions · {proposal.approved} agreed · {proposal.review} still ask · {proposal.rejected} conflicted</summary>
            <ul>{proposal.examples.map(item => <li key={item.id}><code>{item.target}</code> · You {item.approved ? "approved" : "denied"} · Rule would {item.autoApprove ? "approve" : "ask"}</li>)}</ul>
          </details>
          {Boolean(proposal.rejected) && <small role="status">This rule would also have authorized an action you denied.</small>}
          <Button disabled={busy || Boolean(proposal.rejected)} onClick={() => void change("activate_approval_rule", proposal.id)}><Check size={14} /> Enable for 7 days</Button>
        </article>)}
      </>}
    </div>
  </section>;
}
