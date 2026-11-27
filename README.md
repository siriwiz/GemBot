<p align="center">
  <img src="public/gembot-mascot.svg" width="108" height="108" alt="GemBot purple gem mascot">
</p>

<h1 align="center">GemBot</h1>

<p align="center"><strong>A Windows workspace and execution harness for AI agents.</strong></p>
<p align="center">Bring your models. Give agents a shared room, tools, and a way to verify what they deliver.</p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7847d8" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-30343b" alt="Windows x64">
  <img src="https://img.shields.io/badge/runtime-Electron%20%2B%20Next.js-30343b" alt="Electron and Next.js">
</p>

[Demo](#gembot-in-action) · [Quick start](#quick-start) · [GemBot harness](#gembot-harness) · [Technical map](#technical-map) · [Build](#build-and-test)

## GemBot in action

![GemBot Room showing a live HY4 Flash response with a Markdown table and a rendered LaTeX equation](docs/media/hy4-flash-room.png)

A live smoke test through `workbuddy/hy4flash` used three sample values. The model returned the table, the total of **660**, and **20%** growth from January to March. GemBot rendered the Markdown and LaTeX directly in the room.

[Watch the recorded walkthrough (WebM)](https://github.com/siriwiz/GemBot/raw/refs/heads/main/docs/media/gembot-demo.webm)

<details>
<summary>See the Agents workspace</summary>

![GemBot Agent directory showing seven role profiles and their gem avatars](docs/media/agents.png)

</details>

## What you can do

- Talk to one agent in **Agent Chat** or coordinate a team in **Rooms**. Assign each agent its own role, model, skills, and tool access.
- Run multi-step work with task dependencies and handoffs. Inspect the work in **Activity** and **Run Center**.
- Link a local project folder. Read and search files, review edits, run permitted commands, and open artifacts from the conversation.
- Render Markdown tables, LaTeX, Mermaid diagrams, highlighted code, and charts in chat. Open generated files and previews in the workspace.
- Connect model endpoints and supported services. Inspect **Reports** for recorded usage and **Memory** for retained notes.

## Quick start

Use Windows x64, Git and Node.js 22 or later.

```powershell
git clone https://github.com/siriwiz/GemBot.git
cd GemBot
npm ci
.\Start-Web.cmd
```

The Electron development preview uses `127.0.0.1:3213`. For browser development, run `npm run dev` and open `http://127.0.0.1:3210`.

Open **Settings → Models**, add a model connection and select it as the workspace default or assign it to one agent. Native account adapters and compatible endpoints require their own authentication and may expose different capabilities. For local or hosted OpenAI-compatible gateways, provide the API base URL and the exact model ID advertised by the gateway.

## GemBot harness

```mermaid
flowchart LR
    Request["Room or Agent Chat"] --> Context["Scoped context"]
    Context --> Plan["Dependencies and assignments"]
    Plan --> Build["Build report"]
    Plan --> Baseline["Independently calculate source totals"]
    Build --> Verify["Verify output against source"]
    Baseline --> Verify
    Verify --> Delivery["Publish artifacts and evidence"]
    Delivery --> Memory["Consider lessons for memory"]
```

The diagram shows GemBot’s CSV-report workflow. A direct chat can use the same model and tool loop without creating a team plan.

### Context and model loop

GemBot assembles the latest request, relevant room history, agent instructions, selected files, and memory allowed for that task. It budgets the request and can compact old tool output. A response can request several tool calls. The harness normalizes them, checks scope, executes eligible calls, and returns their results to the model for the next turn. The same loop supports a direct chat or a delegated task.

### Planning and handoffs

Multi-agent plans attach ownership, dependency IDs, attempts and status to tasks. The runtime selects work whose dependencies are satisfied and carries upstream results into later tasks. In the CSV workflow, the report build and independent baseline calculation can proceed together. The verification task waits for both, then the delivery task publishes the checked output.

### Parallel tools, permissions and recovery

The scheduler groups eligible independent operations into **parallel waves**. State-changing work and calls requiring approval follow the configured permissions and execution order. Programmatic Tool Calling can run bounded scripts over exposed tool primitives. Run events feed the live activity view and checkpoint records help the runtime recover eligible interrupted work.

### Evidence and memory

GemBot records tool outcomes, artifacts and, where available, verification evidence. Run Center distinguishes verified work from completed, interrupted and unverified work. Agent memory and Markdown skills can be retrieved within scope. Optional memory learning applies a gate before retaining a lesson or preference.

## Technical map

| Layer | Implementation |
| --- | --- |
| Desktop and web | [Electron main process](desktop/main.cjs), [isolated title-bar preload](desktop/titlebar-preload.cjs), [Next.js App Router](app) and [React workspace](app/studio.jsx) |
| Model adapters | [Compatible streaming](lib/compatible-stream.mjs), [model connections](lib/model-connections.js), [native runtime adapters](lib/native-models.mjs) and [provider configuration](lib/native-provider-config.mjs) |
| Context and skills | [Room context](lib/room-context.mjs), [budgeting and compaction](lib/context-budget.mjs), [workspace skills](lib/workspace-skills.mjs) and [context snapshots](lib/context-snapshot.mjs) |
| Teams and plans | [Room dispatch](lib/room-dispatch.mjs), [task graph validation](lib/mission-plan.mjs), [mission scheduling](lib/mission-runtime.js) and [handoffs](lib/project-handoff.mjs) |
| Tool runtime | [Generation loop](lib/generate.js), [parallel waves](lib/parallel-wave.mjs), [programmatic tool sandbox](lib/ptc-sandbox.mjs), [project access](lib/local-project.js) and [approval policy](lib/approval-policy.js) |
| Event stream and recovery | [Local event stream](lib/run-event-stream.mjs), [desktop event bridge](desktop/event-bridge.cjs), [run journal](lib/run-journal.js) and [Run Center runtime](lib/run-center.js) |
| Memory and evaluation | [Memory extraction](lib/memory-extraction.mjs), [run-linked memory](lib/persisted-run-memory.mjs) and [harness evaluations](lib/harness-eval.js) |
| Documents and data | [Document tools](lib/document-work.js), [table analysis](lib/table-analysis.js), [chart reports](lib/chart-report.mjs) and [math rendering](lib/remark-backslash-math.mjs) |
| Connected apps | [App adapters](lib/app-services.mjs), [credential storage](lib/app-credential-store.mjs) and [connector setup](docs/connected-apps.md) |

Workspace state is stored locally. Model calls and connected-service actions leave your device when you use those providers. Desktop credentials use Windows-encrypted storage. A Google OAuth Worker is optional and can be configured with your own deployment. The public source includes read-only review of existing external security records.

## Build and test

```powershell
npm run build         # Next.js production build
npm start             # Serve the production web build locally
npm run desktop:build # Build the Windows x64 installer under release/
```

Run representative harness checks with Node’s test runner.

```powershell
node --test tests/deepseek-harness-upgrades.test.mjs tests/persisted-run-memory.test.mjs
```

## License

[MIT](LICENSE) for GemBot’s original source. Third-party assets keep their own licenses and notices, including the [model logos](public/model-logos/LICENSE.txt).
