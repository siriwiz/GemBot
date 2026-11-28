import path from "node:path";
import os from "node:os";
import { readFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export async function stdioRequest(id, method, params, signal) {
  // Only the local owner's manifest can define an executable and its arguments.
  const manifest = process.env.GEMBOT_MCP_CONFIG || path.join(process.env.APPDATA || os.homedir(), "GemBot Desktop", "mcp-servers.json");
  const { mcpServers } = JSON.parse(await readFile(/* turbopackIgnore: true */ manifest, "utf8").catch(() => { throw new Error("Configure this server in " + manifest); }));
  if (typeof id !== "string" || !mcpServers || !Object.hasOwn(mcpServers, id)) throw new Error("Unknown local MCP server.");
  const config = mcpServers[id];
  if (typeof config.command !== "string" || !config.command || !Array.isArray(config.args ?? []) || config.args?.some(value => typeof value !== "string")) throw new Error("Invalid local MCP server configuration.");
  const transport = new StdioClientTransport({ command:config.command, args:config.args ?? [], env:config.env, cwd:config.cwd, stderr:"ignore" });
  const client = new Client({ name:"GemBot", version:"1.0.0" });
  const cancel = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
  const close = () => { void transport.close().catch(() => {}); };
  cancel.throwIfAborted();
  cancel.addEventListener("abort", close, {once:true});
  try {
    await client.connect(transport, {signal:cancel});
    if (method === "tools/call") return await client.callTool(params, undefined, {signal:cancel});
    const tools = [];
    const cursors = new Set();
    let cursor;
    do {
      const page = await client.listTools(cursor ? {cursor} : {}, {signal:cancel});
      tools.push(...page.tools);
      cursor = page.nextCursor;
      if (cursors.has(cursor)) break;
      cursors.add(cursor);
    } while (cursor && tools.length < 64);
    return { tools:tools.slice(0,64) };
  } finally { cancel.removeEventListener("abort",close); await transport.close(); }
}
