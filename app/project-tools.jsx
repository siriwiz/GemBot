import { useState } from "react";
import { ArrowRight, Bookmark, Braces, Check, Clock3, FileDiff, FolderPlus, MessageSquare, ShieldCheck, Terminal, X } from "lucide-react";
import { AgentAvatar } from "./agent-profile";
import { Button } from "./visuals";
import { PatchPreview } from "./change-review";
import { delegationLabel } from "./approval-rules";
import { parseDelimited } from "../lib/studio-data";

function ApprovalInputs({ tool, args }) {
  const diff = tool.projectTool && typeof args.diff === "string";
  const nodeCheck = tool.name === "run_node_check";
  const command = tool.projectTool && typeof args.command === "string";
  const Icon = diff ? FileDiff : command ? Terminal : tool.name === "propose_memory" ? Bookmark : tool.name === "make_directory" ? FolderPlus : Braces;
  const label = diff ? "Proposed changes" : nodeCheck ? "Node check" : command ? "PowerShell" : tool.name === "propose_memory" ? "Memory to save" :
    tool.name === "make_directory" ? "Folder to create" : args.destination ? "Paths" : "Tool inputs";
  const fields = (tool.name === "make_directory" || args.destination) && args.path;
  return <div className="approval-evidence">
    <header><Icon size={15} aria-hidden="true" /><strong>{label}</strong>
      {diff && <span className="change-counts">
        <span title="Lines added">+{[...args.diff.matchAll(/^\+(?!\+\+\s)/gm)].length}</span>
        <span title="Lines removed">−{[...args.diff.matchAll(/^-(?!--\s)/gm)].length}</span>
      </span>}
    </header>
    {diff ? <PatchPreview text={args.diff} /> : command ?
      <><pre className="inline-approval-payload" tabIndex={0} aria-label="Command to run">{args.command}</pre>
      {nodeCheck && <details className="approval-check-source"><summary>View check source</summary>
        <pre className="inline-approval-payload" tabIndex={0}>{args.scriptSource}</pre></details>}</> :
      tool.name === "propose_memory" ? <div className="approval-memory"><strong>{args.title}</strong><p>{args.content}</p></div> :
      fields ? <div className="approval-paths"><code>{args.path}</code>{args.destination && <><ArrowRight size={13} aria-hidden="true" /><code>{args.destination}</code></>}</div> :
      <pre className="inline-approval-payload" tabIndex={0} aria-label="Exact tool inputs">{JSON.stringify(args, null, 2)}</pre>}
  </div>;
}

export function ToolApproval({ request, pending, agent }) {
  const [reason, setReason] = useState("");
  const [showReason, setShowReason] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const live = pending?.id === request.id;
  const state = live ? "waiting" : request.state === "waiting" ? "interrupted" : request.state;
  const { title, target, policy } = request;
  const repeatCheck = pending?.delegation?.tool === "run_node_check";
  const tool = live ? pending.tool : null;
  const args = live ? pending.args : null;
  const label = live ? "Waiting for approval" : state === "approved" ? (policy ? "Approved by your rule" : "Approved once") : state === "denied" ? "Denied" : "Cancelled";
  const StatusIcon = live ? Clock3 : state === "approved" ? Check : X;
  const heading = agent?.name ? agent.name + " requests approval" : "Approval request";

  async function decide(approve, delegate) {
    if (submitting || !live) return;
    setSubmitting(true);
    try { await pending.finish(approve, approve ? undefined : reason.trim(), delegate); }
    finally { setSubmitting(false); }
  }

  return <section className="inline-approval" data-state={state} data-approval-id={request.id} aria-busy={submitting}
    aria-label={live ? "Approval required: " + title : title + ": " + label}>
    <header className="inline-approval-head">
      <span className="inline-approval-icon" aria-hidden="true">{live && agent?.icon ? <AgentAvatar agent={agent} size="small" /> : live ? <ShieldCheck size={19} /> : <StatusIcon size={17} />}</span>
      <div className="inline-approval-heading">
        {live && <small>{heading}</small>}
        <strong>{title}</strong>
      </div>
      <span className="inline-approval-badge" role="status"><StatusIcon size={12} aria-hidden="true" />{submitting ? "Saving decision…" : label}</span>
    </header>
    {!live && policy && <details className="delegation-receipt"><summary>View decision · {policy.path}</summary>
      <p>{delegationLabel(policy.scope)} · {policy.scope?.agentName} · {policy.scope?.runId ? "This run" : "Saved rule"}</p>
      <p>Rule {policy.ruleId} · Expires {new Date(policy.expiresAt).toLocaleString()}</p>
    </details>}
    {!live && request.reason && <p className="approval-denial-reason">{request.reason}</p>}
    {live && <div className="inline-approval-body">
      {target && <dl className="inline-approval-targets">
        <div><dt>{tool?.folder ? "Project" : tool?.connector ? "Endpoint" : "Scope"}</dt><dd><code>{target}</code></dd></div>
        {args?.path && args.diff && <div><dt>Files</dt><dd><code>{args.path}</code></dd></div>}
      </dl>}
      {tool && args && <ApprovalInputs tool={tool} args={args} />}
      {tool?.projectTool && typeof args?.command === "string" && <p className="inline-approval-help"><Terminal size={13} aria-hidden="true" />{tool.name === "run_node_check" ? "Runs from the check folder with your local account" : "Runs in the linked project with your Windows account"}</p>}
    </div>}
    {live && <footer className="inline-approval-footer">
      <button type="button" className="approval-reason-toggle" aria-expanded={showReason} disabled={submitting} onClick={() => setShowReason(!showReason)}>
        <MessageSquare size={14} aria-hidden="true" /> {showReason ? "Hide reason" : "Add denial reason"}
      </button>
      <div className="approval-actions">
        <Button disabled={submitting} onClick={() => void decide(false)}>Deny</Button>
        <Button variant={repeatCheck ? "secondary" : "primary"} disabled={submitting} onClick={() => void decide(true)}><Check size={16} aria-hidden="true" /> Approve once</Button>
        {repeatCheck && <Button variant="primary" disabled={submitting} onClick={() => void decide(true, "run")}><ShieldCheck size={16} /> Approve check and rerun</Button>}
      </div>
      {repeatCheck && <p className="approval-repeat-note">Up to two executions of this check in this run. Any file edits still require review.</p>}
      {pending.delegation && !repeatCheck && <details className="delegation-scope">
        <summary>Approve for this run</summary>
        <p>{delegationLabel(pending.delegation)} · {pending.delegation.agentName} · Up to 10 actions within 1 hour</p>
        <Button disabled={submitting} onClick={() => void decide(true, "run")}><ShieldCheck size={15} /> Allow this scope</Button>
      </details>}
      {showReason && <input className="approval-reason-input" aria-label="Reason for denying" placeholder="Optional reason for denying" value={reason} maxLength={400}
        onChange={event => setReason(event.target.value)} disabled={submitting} />}
    </footer>}
  </section>;
}

export function TablePreview({ source, language }) {
  let rows;
  try { rows = parseDelimited(source, language === "tsv" ? "\t" : ","); }
  catch (error) { return <p className="message-error">{error.message}</p>; }
  const [header, ...data] = rows;
  if (!header?.length) return <p className="empty-small">This table is empty.</p>;
  return <div className="canvas-preview markdown project-table"><table><thead><tr>{header.slice(0, 30).map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead>
    <tbody>{data.slice(0, 100).map((row, index) => <tr key={index}>{header.slice(0, 30).map((_, column) => <td key={column}>{row[column] ?? ""}</td>)}</tr>)}</tbody></table>
    {(data.length > 100 || header.length > 30) && <p>Showing {Math.min(data.length, 100)} of {data.length} rows and {Math.min(header.length, 30)} of {header.length} columns.</p>}
  </div>;
}
