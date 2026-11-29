import { readStream } from "./pipeline";
import { isProjectCommand } from "./local-tool-catalog";

export async function runProjectTool({ api, grant, tool, args, approval, signal, onOutput, publishArtifact, beforeApply }) {
  const request = (operation, fields) => api({ action: "local_work", operation, grant, tool: tool.name, ...fields }, signal);
  if (!tool.approval) {
    const result = await request("read", { args });
    return tool.name === "publish_artifact" ? publishArtifact(result) : result;
  }
  const prepared = await request("prepare", { args });
  if (!await approval(tool, prepared.review, prepared.effect)) {
    signal.throwIfAborted();
    return { declined: true, error: "The user declined this action." };
  }
  signal.throwIfAborted();
  const authorize = beforeApply?.(prepared.checkpoint);
  const response = await request("apply", { ticket: prepared.ticket, ...(authorize ? { authorize } : {}) });
  if (!isProjectCommand(tool.name)) return response;
  let output = "";
  const exit = await readStream(response, packet => {
    if (packet.type === "stdout" || packet.type === "stderr") {
      output = (output + packet.text).slice(-24000);
      onOutput(output);
    }
  }, "exit");
  return {
    exitCode: exit.code, signal: exit.signal, output, truncated: exit.truncated,
    ...(exit.stopped ? { stopped: true } : {}),
    ...(exit.timedOut ? { timedOut: true, error: "Command timed out after " + (exit.timeoutMs / 1000) + " seconds." } : {}),
  };
}
