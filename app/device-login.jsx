import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, KeyRound } from "lucide-react";
import { Button, Status } from "./visuals";

export function DeviceLogin({ provider, api, onConnected, disabled }) {
  const [clientId, setClientId] = useState("");
  const [tenant, setTenant] = useState("");
  const [flow, setFlow] = useState(null);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState(null);
  const startRequest = useRef(null);

  useEffect(() => () => startRequest.current?.abort(), []);

  useEffect(() => {
    if (!flow) return;
    const controller = new AbortController();
    let timer;
    const schedule = interval => { timer = setTimeout(poll, interval * 1000); };
    async function poll() {
      try {
        const result = await api({ action: "device_oauth", operation: "poll", id: flow.id }, controller.signal);
        if (controller.signal.aborted) return;
        if (result.status === "pending" && Date.now() < flow.expiresAt) { schedule(result.interval); return; }
        setFlow(null);
        if (result.status === "connected") {
          onConnected(result);
          setStatus({ text: "Authorized. Save this connection to use it in chat." });
        } else setStatus({ error: true, text: result.status === "declined" ? "Authorization was declined." : "Sign-in expired. Start a new sign-in." });
      } catch (error) {
        if (!controller.signal.aborted) { setFlow(null); setStatus({ error: true, text: error.message }); }
      }
    }
    schedule(flow.interval);
    return () => {
      controller.abort();
      clearTimeout(timer);
      void api({ action: "device_oauth", operation: "cancel", id: flow.id }, AbortSignal.timeout(3000)).catch(() => {});
    };
  }, [flow, api, onConnected]);

  async function start() {
    const controller = new AbortController();
    startRequest.current = controller;
    setStarting(true);
    setStatus(null);
    try { setFlow(await api({ action: "device_oauth", operation: "start", provider, clientId, tenant }, controller.signal)); }
    catch (error) { if (!controller.signal.aborted) setStatus({ error: true, text: error.message }); }
    finally { if (!controller.signal.aborted) setStarting(false); }
  }

  const azure = provider === "azure";
  return <div className="model-auth">
    <div className="model-auth-code">
      <strong><KeyRound size={15} /> {azure ? "Microsoft Entra ID" : "Hugging Face"} OAuth</strong>
      <label>OAuth Client ID<input value={clientId} maxLength={128} disabled={disabled || starting || Boolean(flow)} onChange={event => setClientId(event.target.value)} /></label>
      {azure && <label>Tenant ID or domain<input value={tenant} maxLength={130} disabled={disabled || starting || Boolean(flow)} onChange={event => setTenant(event.target.value)} /></label>}
      <small>{azure ? "Use an Entra public client with access to this Foundry resource." : "Use a public OAuth app with inference-api permission."}</small>
      {flow ? <div className="action-row"><code>{flow.code}</code><a className="button secondary" href={flow.url} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={15} /> Authorize device</a><Button onClick={() => setFlow(null)}>Cancel</Button></div>
        : <Button onClick={start} disabled={disabled || starting || !clientId.trim() || (azure && !tenant.trim())}>{starting ? "Starting…" : "Sign in with device code"}</Button>}
      <Status message={status} />
    </div>
  </div>;
}

