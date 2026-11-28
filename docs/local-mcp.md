# Local MCP servers

In Settings → Tools & integrations → Add connector, choose MCP server. For Streamable HTTP, enter the endpoint and optional bearer token, then select Discover tools and Save connector.

For stdio, create `%APPDATA%/GemBot Desktop/mcp-servers.json` under your Windows account. The following example assumes an installed Node MCP server at the specified path. Replace the path with its actual entry point.

```json
{
  "mcpServers": {
    "workspace-service": {
      "command": "node",
      "args": ["C:/Tools/workspace-service/server.mjs"]
    }
  }
}
```

Select Local process (stdio), enter `workspace-service`, discover its tools and save. Each operation opens a fresh MCP session. The manifest also supports `cwd` and `env` for the executable. Set `GEMBOT_MCP_CONFIG` before starting GemBot to use a different manifest. Assign the connector to the agent in its profile. The agent can list assigned MCP servers with `mcp_servers` and discover matching tool schemas with `find_tools`.
