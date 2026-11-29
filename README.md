<p align="center"><img src="public/gembot-icon.png" width="96" height="96" alt="GemBot icon"></p>

<h1 align="center">GemBot</h1>

<p align="center">A Windows workspace and execution harness for AI agents.</p>

<p align="center"><a href="https://github.com/siriwiz/GemBot/releases/latest">Download for Windows x64</a> · <a href="LICENSE">MIT License</a></p>

## Core architecture

```mermaid
flowchart LR
    Request["Chat or Room request"] --> Context["Scoped context"]
    Context --> Model["Model turn"]
    Model --> Tools["Tool routing and execution"]
    Tools --> Evidence["Recorded results"]
    Evidence --> Model
    Evidence --> Delivery["Verified delivery"]
    Model --> Team["Room agents or isolated workers"]
    Team --> Evidence
```

### Model runtime and context

GemBot assembles a request from the active conversation, agent instructions, applicable skills, attachments and scoped memory. It budgets the context window and compacts older turns into checkpoints that retain file references, errors, tool results and worker findings. Individual agents can use different model connections. The runtime supports streamed responses through compatible endpoints and native model adapters. [Generation loop](lib/generate.js) · [Context budgeting](lib/context-budget.mjs) · [Compatible streaming](lib/compatible-stream.mjs) · [Native adapters](lib/native-models.mjs)

### Tool discovery and execution

The initial tool menu reflects the request and workspace. Attachment tools require attachment data. Git, pull request and background job capabilities appear when relevant or through tool discovery. The scheduler groups independent reads into bounded waves and returns their results in call order. Writes and approval-gated actions run in order. Programmatic Tool Calling runs bounded JavaScript in a separate process and exposes workspace operations through a restricted SDK. [Tool exposure](lib/tool-exposure.mjs) · [Parallel waves](lib/parallel-wave.mjs) · [Project operations](lib/local-project.js) · [PTC sandbox](lib/ptc-sandbox.mjs)

### Team coordination and recovery

Rooms support explicit assignments, model-driven handoffs and plans with dependency-aware scheduling. A lead agent can also delegate read-only investigations to ephemeral workers with separate context windows. Completed handoffs can return recorded results. The run journal records tool outcomes and checkpoints for eligible interrupted work, and the loop guard detects repeated failures and redundant operations. [Room dispatch](lib/room-dispatch.mjs) · [Team runtime](lib/team-runtime.js) · [Ephemeral workers](lib/subagent-runner.mjs) · [Run journal](lib/run-journal.js) · [Loop guard](lib/loop-guard.mjs)

### Verification and artifacts

GemBot records actual writes, command results and browser checks. Verification can require a passing check after the last edit. Browser Work tests local HTML and records inspection results and screenshots. Chat can open saved files, charts and document previews as artifacts. Project data tools provide SQL analysis through DuckDB, and diagnostics expose source-level checks for JavaScript and TypeScript. [Verification](lib/verification-outcome.mjs) · [Browser Work](lib/browser-work.js) · [Code intelligence](lib/code-intelligence.mjs) · [Project data](lib/project-data.mjs) · [Run Center](lib/run-center.js)

### Memory, skills and integrations

Agents can retrieve scoped workspace and Room memory. Project skills live at `skills/<name>/SKILL.md` and load on demand. The runtime supports MCP over HTTP and stdio and connected apps including Gmail, Drive, Calendar, GitHub, Notion, Linear, Slack and Todoist. App actions use each connection’s granted capabilities and approval settings. Desktop credential storage uses Windows encryption. [Run-linked memory](lib/persisted-run-memory.mjs) · [Skill discovery](lib/skill-folder.mjs) · [MCP stdio](lib/stdio-mcp.mjs) · [App capabilities](lib/app-services.mjs) · [Credential storage](lib/app-credential-store.mjs)

## Build and test

The desktop shell uses Electron. The workspace and local API use React and Next.js. Building the Windows x64 installer requires Git and Node.js 22 or later. [Desktop entry point](desktop/main.cjs) · [Workspace](app/studio.jsx)

```powershell
npm ci
npm run desktop:build
```

```powershell
node --test tests/gembot-harness.test.mjs tests/agentic-loop-upgrades.test.mjs
```

For browser development, run `npm run dev` and open `http://127.0.0.1:3210`.

## License

[MIT](LICENSE). Third-party assets retain their own notices, including [model logos](public/model-logos/LICENSE.txt).
