import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button, Status } from "./visuals";

export function ProjectJobsPanel({ project, api }) {
  const folder = project?.projectFolder;
  const [jobs, setJobs] = useState([]);
  const [selected, setSelected] = useState(null);
  const [output, setOutput] = useState(null);
  const [status, setStatus] = useState(null);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    if (!folder) return;
    const controller = new AbortController();
    const request = (operation, values, signal = controller.signal) => api({ action: "local_work", operation, ...values }, signal);
    let timer;
    let grant;
    async function update() {
      try {
        if (!grant) ({ grant } = await request("open", { access: "read", folder }));
        const result = await request("read", { grant, tool: "list_project_jobs" });
        if (controller.signal.aborted) return;
        setJobs(result.jobs);
        if (selected) setOutput(await request("read", { grant, tool: "job_status", args: { id: selected } }));
        setStatus(null);
        timer = setTimeout(update, 2500);
      } catch (error) {
        if (!controller.signal.aborted) setStatus({ error: true, text: error.message });
      }
    }
    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
      if (grant) void request("close", { grant }, AbortSignal.timeout(3000)).catch(() => {});
    };
  }, [api, folder, selected, revision]);

  if (!folder) return null;
  async function stop() {
    const controller = new AbortController();
    const request = (operation, values, signal = controller.signal) => api({ action: "local_work", operation, ...values }, signal);
    let grant;
    try {
      ({ grant } = await request("open", { folder, access: "terminal" }));
      const { ticket } = await request("prepare", { grant, tool: "stop_project_job", args: { id: output.id } });
      setOutput(await request("apply", { grant, tool: "stop_project_job", ticket }));
      refresh(value => value + 1);
    } catch (error) { setStatus({ error: true, text: error.message }); }
    finally { if (grant) void request("close", { grant }, AbortSignal.timeout(3000)).catch(() => {}); }
  }
  return <div className="dock-content">
    <div className="dock-section-head"><h3>Project jobs</h3><button type="button" className="icon-btn" aria-label="Refresh jobs" onClick={() => refresh(value => value + 1)}><RefreshCw size={15} /></button></div>
    <Status message={status} />
    {!jobs.length && !status && <p className="empty-small">No jobs in this project.</p>}
    {jobs.map(job => <button key={job.id} type="button" className="workspace-file-row" onClick={() => { setOutput(null); setSelected(job.id); }}><span>{job.command}</span><small>{job.status}</small></button>)}
    {output && output.id === selected && <section className="dock-event"><p>{output.status}{Number.isFinite(output.exitCode) ? " · exit " + output.exitCode : ""}</p>
      <pre>{output.output || "Waiting for output…"}</pre>
      {output.status === "Running" && <Button onClick={stop}>Stop job</Button>}
    </section>}
  </div>;
}

