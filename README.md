<p align="center">
  <img src="public/gembot-icon.png" width="108" height="108" alt="GemBot app icon">
</p>

<h1 align="center">GemBot</h1>

<p align="center"><strong>A Windows workspace and execution harness for AI agents.</strong></p>
<p align="center">Bring your models. Give agents a shared room, tools, and a way to verify what they deliver.</p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7847d8" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-30343b" alt="Windows x64">
  <img src="https://img.shields.io/badge/runtime-Electron%20%2B%20Next.js-30343b" alt="Electron and Next.js">
</p>

[Download for Windows](https://github.com/siriwiz/GemBot/releases/latest) · [Demo](#gembot-in-action) · [Agents & mascots](#agents-and-mascots) · [Chat cards](#chat-cards-and-rich-output) · [Quick start](#quick-start) · [GemBot harness](#gembot-harness) · [Technical map](#technical-map) · [Build](#build-and-test)

## What’s new in v3.9.52

- Single-page HTML tasks in Rooms can run directly in Gem or hand off once to a Builder and then to QA. Completed handoffs reuse recorded results.
- Browser Work reads SVG text and checks the same saved file on desktop and mobile.
- Document Preview opens files in tabs and keeps editor drafts with each file.
- Mining Ideas keeps its elapsed time when switching chats or tabs.
- Workspace recovery keeps missing writes visible and records failed checks before delivery.

## What’s new in v3.9.48

- **Ephemeral subagents** give independent project investigations fresh context windows and send compact findings back to the main agent.
- **Long-run recovery** folds older tool turns into a structured checkpoint, preserves worker status and evidence, and interrupts repeated tool failures.
- **PTC** runs in a restricted child Node process with deadline enforcement and adds code outline, diagnostics, and project SQL to its SDK.
- **Provider compatibility** retries requests when a gateway rejects required tool choice or streaming usage options.

## What’s new in v3.9.47

- **Built-in plugins** bring Local Work, PTC, Code Intelligence, Visual QA, Local Data & SQL, and MCP Bridge into one settings section.
- **Code Intelligence** outlines JavaScript and TypeScript with line numbers and checks recently edited files for diagnostics.
- **Visual QA** adds hover, computed CSS inspection, pixel comparison, and Before/After screenshots in Canvas. Artifact metadata survives long tool responses.
- **Project data** supports DuckDB queries across workspace CSV, JSON, SQLite, and Parquet files. Query errors include the loaded table schema. Text file deletion requires review of the diff.
- **PTC** returns exact file sizes alongside the existing glob path list. Batch reads accept either representation.
- **MCP** supports Streamable HTTP and owner-configured stdio servers, with agent-side tool discovery. See [Local MCP servers](docs/local-mcp.md).
- **Desktop** adds inline agent questions, provider quota rings that show remaining usage, and cleaner title bar, memory, and theme styling.

## GemBot in action

![GemBot New Chat with an empty composer, agent and model controls, and quick actions](docs/media/new-chat.png)

**New Chat** is the starting screen. Choose an agent and model, attach a file, or connect a workspace before sending a request.

### Live HY4 Flash example

![GemBot Room showing a live HY4 Flash response with a Markdown table and a rendered LaTeX equation](docs/media/hy4-flash-room.png)

A live smoke test through `workbuddy/hy4flash` used three sample values. The model returned the table, the total of **660**, and **20%** growth from January to March. GemBot rendered the Markdown and LaTeX directly in the room.

[Watch the recorded walkthrough (WebM)](https://github.com/siriwiz/GemBot/raw/refs/heads/main/docs/media/gembot-demo.webm)

## Agents and mascots

Create an agent from **Agents → New agent**. Give it a name and handle, set its instructions and personality, then choose its model, workspace permissions, tools, and preferred skills. Each agent keeps its own appearance.

![Creating a custom Insights Analyst agent in GemBot](docs/media/new-agent.png)

**Gem (@gem)** is the default assistant. Its purple **GemBot Facet** mascot uses the Amethyst Violet palette, levitation, pointer tracking, and facet shimmer. The Appearance editor offers **19 shapes** and **9 palette presets**, custom gem and eye colors, faceted or flat shading, and controls for expression, motion, speed, parallax, shimmer, and pixel sparks.

![Gem's Appearance editor with the default purple GemBot Facet and all 19 mascot shapes](docs/media/gem-mascot-shapes.png)

[Watch the agent creation and mascot walkthrough (WebM)](https://github.com/siriwiz/GemBot/raw/refs/heads/main/docs/media/gembot-agent-appearance.webm)

<details>
<summary><strong>Agent instructions, palette, motion and the team</strong></summary>

![System instructions and personality fields in the New Agent editor](docs/media/new-agent-instructions.png)

![Gem's palette presets and custom color controls](docs/media/gem-mascot-palette.png)

![Gem's expression, motion, parallax, pointer tracking, shimmer and pixel sparks controls](docs/media/gem-mascot-motion.png)

![The GemBot Agent directory with seven role profiles and their gem avatars](docs/media/agents.png)

</details>

## Chat cards and rich output

The gallery uses the actual GemBot interface. The HY4 Flash screenshot above is from a live model run. Gallery examples use sample data to exercise the renderers and workflow states.

| In chat | What GemBot renders |
| --- | --- |
| Tables and math | Scrollable Markdown tables and KaTeX for inline and display equations |
| Code and plain text | Syntax-highlighted code with a copy action, plus plain-text blocks |
| Flowcharts | Mermaid diagrams with zoom, source view, and SVG download |
| Chart reports | KPI tiles and chart data tables, plus column, horizontal bar, stacked bar, line, area, pie, doughnut, scatter, radar, and gauge charts |
| Images and file attachments | Image thumbnails and a full preview, plus text previews for text attachments |
| Generated files and exports | Open generated files in the workspace, preview HTML inline or in the preview pane, and download exported artifacts |
| Activity and evidence | Tool output, execution time, exit codes, edited-file diffs, and task handoffs with attached files and checks |
| Approval and context | Approval requests or receipts, memory used or saved, and skills loaded |
| Response metrics | Elapsed time, token count, and generation rate when available |

<details>
<summary><strong>Code, plain text and Mermaid flowcharts</strong></summary>

![A Mermaid flowchart, syntax-highlighted JavaScript and a plain-text block in GemBot](docs/media/code-and-flowcharts.png)

</details>

<details>
<summary><strong>Chart reports · all ten chart types</strong></summary>

**Column, horizontal bar, and stacked bar**

![GemBot comparison chart cards](docs/media/charts-comparison.png)

**Line, area, and scatter**

![GemBot trend and scatter chart cards](docs/media/charts-trends.png)

**Pie, doughnut, radar, and gauge**

![GemBot composition and gauge chart cards](docs/media/charts-distribution.png)

</details>

<details>
<summary><strong>Image attachments, files, exports and HTML preview</strong></summary>

![A GemBot conversation with attachments, generated files, a downloadable export and an HTML preview](docs/media/files-and-html-preview.png)

![The GemBot image attachment viewer](docs/media/image-attachment-preview.png)

![Expanded text preview for an attached CSV](docs/media/text-attachment-preview.png)

![CSV document preview opened beside the conversation](docs/media/document-preview.png)

</details>

<details>
<summary><strong>Activity, approval receipt, diffs, memory and skills</strong></summary>

![GemBot Activity showing tool results, an approval receipt, a file diff, a task link, memory and skills](docs/media/activity-and-evidence.png)

</details>

## What you can do

- Talk to one agent in **Agent Chat** or coordinate a team in **Rooms**. Assign each agent its own role, model, skills, and tool access.
- Run multi-step work with task dependencies and handoffs. Inspect the work in **Activity** and **Run Center**.
- Link a local project folder. Read and search files, review edits, run permitted commands, and open artifacts from the conversation.
- Render Markdown tables, LaTeX, Mermaid diagrams, highlighted code, and charts in chat. Open generated files and previews in the workspace.
- Connect model endpoints and supported services. Inspect **Reports** for recorded usage and **Memory** for retained notes.

## Quick start

To install the desktop app, download and run the Windows x64 setup from [GitHub Releases](https://github.com/siriwiz/GemBot/releases/latest). To develop from source, use Windows x64, Git and Node.js 22 or later.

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

## Project skills

Put a skill at `skills/<skill-name>/SKILL.md` in the folder you select under the chat composer. Use YAML frontmatter with a `name` matching the folder and a `description` that tells agents when to use the skill. Agents with Local Work access discover project skills automatically. A project skill takes priority when its name matches a workspace skill. You can also call one directly with `/skill <skill-name>`.

GemBot includes [Build verification](skills/build-verify/SKILL.md). To reuse skills from another folder, go to **Settings → Skills → Add skills folder**.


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
node --test tests/gembot-harness.test.mjs tests/persisted-run-memory.test.mjs
```

## License

[MIT](LICENSE) for GemBot’s original source. Third-party assets keep their own licenses and notices, including the [model logos](public/model-logos/LICENSE.txt).
