import { copyText } from "../lib/copy-text";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, KeyRound, RefreshCw } from "lucide-react";
import { nativeSetup } from "../lib/native-provider-config.mjs";
import { AntigravityUsage } from "./antigravity-usage";
import { Button, Status } from "./visuals";

const quotaResetFormat = new Intl.DateTimeFormat("en", {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  hourCycle: "h23", timeZoneName: "short",
});

export function NativeLogin({ provider, api, disabled }) {
  const [account, setAccount] = useState(null);
  const [job, setJob] = useState(null);
  const jobStorage = "prism.native-sign-in." + provider;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const requestRef = useRef(null);
  const vendor = nativeSetup[provider];
  const google = provider === "antigravity";
  const claudeCode = provider === "claude-code";
  const loginCommand = vendor.loginCommand || (claudeCode ? "claude auth login" : "");

  function updateJob(result) {
    setJob(result);
    if (result.state === "pending" && result.id) sessionStorage.setItem(jobStorage, result.id);
    else sessionStorage.removeItem(jobStorage);
    if (result.state === "connected" || result.state === "missing") setAccount(result);
  }

  async function run(operation, id) {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api({ action: "native_auth", provider, operation, id }, controller.signal);
      if (controller.signal.aborted) return;
      if (operation === "check") setAccount(result);
      else updateJob(result);
    } catch (error) { if (!controller.signal.aborted) setNotice({ error: true, text: error.message }); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  useEffect(() => {
    const id = sessionStorage.getItem(jobStorage);
    if (id) setJob({ id, state: "pending" });
    else void run("check");
    return () => requestRef.current?.abort();
  }, [provider, api]);

  useEffect(() => {
    if (job?.state !== "pending") return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const result = await api({ action: "native_auth", provider, operation: "poll", id: job.id }, controller.signal);
        if (controller.signal.aborted) return;
        updateJob(result);
        if (result.state === "pending") timer = setTimeout(poll, 2400);
        else if (result.state === "connected") run("check");
        else if (result.state === "expired") run("check");
        else if (result.state === "failed") {
          const help = loginCommand ? " or run " + loginCommand + " in a terminal."
            : google ? " or run agy acp --login in a terminal." : ". Check Device code authorization in ChatGPT Security settings.";
          setNotice({ error: true, text: "Sign-in did not finish. Try again" + help });
        }
      } catch (error) {
        if (!controller.signal.aborted) setNotice({ error: true, text: error.message });
      }
    }
    timer = setTimeout(poll, 2400);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job?.id, job?.state, provider, api]);

  const waiting = job?.state === "pending";
  const signedIn = account?.state === "connected" || account?.state === "ready";
  const missing = account?.state === "missing";
  const subtitle = signedIn ? "Connected" + (account?.plan ? " · " + account.plan : claudeCode && account?.billing === "api" ? " · API billing" : "")
    : missing ? "Install " + vendor.runtime + " on this computer."
    : "Use your account through " + vendor.runtime + ".";
  return <div className="model-auth native-auth">
    <div><strong>{signedIn ? <Check size={15} /> : <KeyRound size={15} />} {vendor.name} account</strong><small>{subtitle}</small></div>
    <div className="native-auth-actions">
      <Button onClick={() => run("check")} disabled={disabled || busy || waiting} title="Check account"><RefreshCw size={15} className={busy ? "spin" : ""} /> Check</Button>
      {!claudeCode && !missing && !signedIn && !waiting && <Button onClick={() => run("start")} disabled={disabled || busy}>Sign in with {google ? "Google" : vendor.name}</Button>}
      {waiting && <Button onClick={() => run("cancel", job.id)} disabled={busy}>Cancel</Button>}
    </div>
    {missing && <a className="button secondary" href={vendor.install} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={15} /> Install {vendor.runtime}</a>}
    {loginCommand && !missing && !signedIn && !waiting && <div className="model-auth-code">
      <small>{claudeCode ? "Sign in directly in Claude Code, then click Check." : "You can also sign in from a terminal, then click Check."}</small>
      <div className="native-auth-actions"><code>{loginCommand}</code><Button onClick={() => copyText(loginCommand).then(() => setNotice({ text: "Command copied." }), () => setNotice({ error: true, text: "Select the command to copy it." }))}><Copy size={14} /> Copy command</Button></div>
      {claudeCode && <a href="https://code.claude.com/docs/en/cli-reference" target="_blank" rel="noreferrer">Claude Code sign-in <ArrowUpRight size={12} /></a>}
    </div>}
    {waiting && (job.url ? <div className="model-auth-code">
      <a className="button secondary" href={job.url} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={15} /> Open ChatGPT sign-in</a>
      <div className="native-auth-actions"><code>{job.code}</code><Button onClick={() => copyText(job.code).then(() => setNotice({ text: "Code copied." }), () => setNotice({ text: "Select the code to copy it." }))}><Copy size={14} /> Copy code</Button></div>
      <small>Enter this code on the ChatGPT page. Never share it.</small>
    </div> : <small>{google ? <>Finish Google sign-in in your default browser. If it doesn’t open, run <code>agy acp --login</code> in a terminal.</> : vendor.loginCommand ? "Finish signing in with " + vendor.name + " in your browser." : "Checking the sign-in session…"}</small>)}
    {google && signedIn && <AntigravityUsage api={api} refreshKey={account} />}
    {account?.limits?.length > 0 && <div className="native-limits">
      {account.limits.map((limit, index) => {
        const minutes = limit.windowDurationMins;
        const period = !minutes ? "Usage window" : minutes >= 1440 ? (minutes / 1440) + " day window" : minutes >= 60 ? (minutes / 60) + " hour window" : minutes + " min window";
        const remaining = Math.round(Math.min(100, Math.max(0, 100 - limit.usedPercent)));
        const reset = new Date(limit.resetsAt * 1000);
        const hasReset = limit.resetsAt > 0 && Number.isFinite(reset.getTime());
        return <div key={index}>
          <small>{period}</small>
          <progress value={remaining} max={100} aria-label={period + " remaining"} />
          <small className="native-limit-remaining">{remaining}% left</small>
          {hasReset && <small className="native-limit-reset">Resets <time dateTime={reset.toISOString()}>{quotaResetFormat.format(reset)}</time></small>}
        </div>;
      })}
    </div>}
    <Status message={notice} />
  </div>;
}
