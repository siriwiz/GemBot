const path = { type: "string", description: "Path relative to the room’s project folder. Use forward slashes." };
const text = { type: "string" };
const integer = { type: "integer", minimum: 1 };

function tool(name, label, description, properties, required = [], approval = false, extra = {}) {
  return {
    name,
    label,
    description,
    parameters: { type: "object", properties, required, additionalProperties: false },
    approval,
    projectTool: true,
    ...(!approval ? { readOnly: true, parallelizable: name !== "publish_artifact" } : {}),
    ...extra,
  };
}

export const projectTools = [
  tool("code_outline", "Outline code", "List declarations, methods and exports with line numbers for JS, JSX, TS and TSX.", { path }, ["path"]),
  tool("check_diagnostics", "Check file diagnostics", "Check JavaScript syntax and lint or TypeScript types. Omit paths to check files edited in this session.", { paths: { type: "array", items: path, maxItems: 12 } }),
  tool("query_project_data", "Query project data", "Run a SELECT over project CSV, JSON, SQLite or Parquet files. Use FROM 'relative/file.csv' or supply paths and refer to table_1, table_2, etc. For SQLite use table_1_<table>.", { sql: text, paths: { type: "array", items: path, minItems: 1, maxItems: 4 } }, ["sql"]),
  tool("delete_file", "Delete project file", "Review the deletion diff for one text file before removing it.", { path }, ["path"], true),
  tool("list_files", "List project files", "List files and folders. Use '.' for the project root. Set recursive to discover nested files.", { path, recursive: { type: "boolean" }, offset: { type: "integer", minimum: 0 } }),
  tool("glob_files", "Match files by glob", "Fast glob file discovery across the linked project (e.g. '**/*.jsx', 'lib/*.mjs', '{app,lib}/**/*run*'). Returns matching paths in `items` and `{ path, size }` byte sizes in `files` in one call.", { pattern: text, path, limit: { type: "integer", minimum: 1, maximum: 300 } }, ["pattern"]),
  tool("search_files", "Search project files", "Find literal text in project files using fast parallel/ripgrep search, with file paths and line numbers. Set path to a file or directory.", { query: text, path }, ["query"]),
  tool("read_file", "Read project file", "Read a UTF-8 file and its line numbers. Use start and count (up to 800 lines) to page through long files.", { path, start: integer, count: integer }, ["path"]),
  tool("read_files", "Batch read project files", "Read up to 12 UTF-8 project files concurrently in one roundtrip. Prefer this over separate read_file turns when inspecting multiple known files.", {
    files: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: { type: "object", properties: { path, start: integer, count: integer }, required: ["path"], additionalProperties: false },
    },
  }, ["files"]),
  tool("run_tool_script", "Run PTC analysis script", "Programmatic Tool Calling (Code Mode): execute a fast isolated JavaScript async function body with `tools` (`glob`, `listFiles`, `readFile`, `readFiles`, `grep`, `findSymbol`, `gitStatus`, `gitDiff`, `codeOutline`, `checkDiagnostics`, `queryData`) to chain multi-file search, code intelligence, SQL queries, parsing, and filtering in a single LLM turn without raw-file context bloat. Use tools.readJson(path) for a complete JSON file, or tools.readFile(path).text for source text. Return a JSON-serializable summary.", {
    code: { type: "string", description: "JavaScript async function body using `await tools.glob(...)`, `await tools.grep(...)`, `await tools.readFile(...)`, `await tools.readFiles(...)`, `await tools.codeOutline(...)`, `await tools.checkDiagnostics(...)`, `await tools.queryData(...)`, and ending with `return ...;`." },
    timeoutMs: { type: "integer", minimum: 500, maximum: 10000 },
  }, ["code"], false, { ptcTool: true }),
  tool("git_diff", "Read Git diff", "Compare project files on disk against Git HEAD, including files added to the Git index.", { path }),
  tool("apply_patch", "Apply file patch", "Replace exact text in one existing UTF-8 file. Read the file first and use exact indentation. Supply several replacements in one call if needed. Prism shows a diff and asks before saving.", { path, edits: { type: "array", items: { type: "object", properties: { before: text, after: text }, required: ["before", "after"], additionalProperties: false } } }, ["path", "edits"], true),
  tool("create_file", "Create project file", "Create a UTF-8 file inside an existing project folder. Prism shows the content as a diff before saving.", { path, content: text }, ["path", "content"], true),
  tool("create_project_files", "Create folder and files", "Create one new project folder and 1–8 files directly in it. Use this action instead of make_directory followed by separate writes for a new folder with several files. Pass files as an array of objects with bare names and raw text content. Shows one combined diff for approval.",
    { path, files: { type: "array", items: { type: "object", properties: { name: text, content: text }, required: ["name", "content"], additionalProperties: false } } }, ["path", "files"], true),
  { ...tool("run_node_check", "Run Node check", "Run one project JavaScript check file with the Node runtime and return the actual exit code and output. Use this when asked to run a .cjs, .mjs or .js check. After a reviewed repair, run it again with the same path.", { path }, ["path"], true), terminal: true },
  tool("run_command", "Run PowerShell", "Run an approved foreground PowerShell command that exits. Returns output and the real exit code. Optional timeoutMs defaults to 120000. Use start_project_job for a local preview server or other long-running background process.", { command: text, timeoutMs: { type: "integer", minimum: 1000, maximum: 600000 } }, ["command"], true),
  tool("publish_artifact", "Publish project file", "Open a real project file in Canvas and add a card to the chat. Supports HTML and SVG previews, CSV/TSV tables, Markdown, diffs and source code.", { path }, ["path"], false, { parallelizable: false }),
];

const browserStep = { type: "object", properties: { action: { type: "string", enum: ["click", "fill", "expect_visible", "expect_text", "hover", "inspect_style"] }, selector: text, value: text, properties: { type: "array", items: text, maxItems: 24 } }, required: ["action", "selector"], additionalProperties: false };

projectTools.push(
  { ...tool("open_draft_pr", "Open draft pull request", "Open a draft PR from a branch already pushed to GitHub. Requires GitHub CLI sign-in and approval. Never pushes the branch.", { repo: text, head: text, base: text, title: text, body: text }, ["repo", "head", "base", "title", "body"], true), terminal: true },
  { ...tool("read_pr_checks", "Read pull request checks", "Read GitHub CI check statuses and summaries for a pull request.", { repo: text, number: integer }, ["repo", "number"], true), terminal: true },
  tool("git_status", "Git status", "Show tracked and untracked changes in the linked Git worktree.", {}),
  tool("find_symbol", "Find code symbol", "Find symbol references and possible definitions in project files, with line numbers.", { symbol: text, path }, ["symbol"]),
  tool("apply_patch_set", "Apply multi-file patch", "Apply exact text replacements to multiple existing files under one review.", { files: { type: "array", items: { type: "object", properties: { path, edits: projectTools.find(item => item.name === "apply_patch").parameters.properties.edits }, required: ["path", "edits"] } } }, ["files"], true),
  tool("move_file", "Move project file", "Rename or move a text file within the linked project. The destination must not exist.", { path, destination: path }, ["path", "destination"], true),
  tool("git_history", "Git history", "Show recent commits for the project or a relative file.", { path, count: integer }),
  tool("make_directory", "Create project folder", "Create one folder under an existing project folder.", { path }, ["path"], true),
  { ...tool("run_project_check", "Run project check", "Run a named npm script such as test, lint, typecheck or build in the linked project after approval. Returns live output and exit code.", { script: text }, ["script"], true), terminal: true },
  { ...tool("start_project_job", "Start background job", "Start an approved long-running command in the linked project and immediately return a job ID. Pass the server command directly rather than wrapping it in Start-Process. Use job_status to see logs and stop_project_job to stop the job.", { command: text }, ["command"], true), terminal: true },
  tool("list_project_jobs", "List project jobs", "List jobs started by Prism in this project.", {}),
  tool("job_status", "Read job logs", "Read the status, recent output and exit code of a job.", { id: text }, ["id"]),
  { ...tool("stop_project_job", "Stop project job", "Stop a background job previously started by Prism.", { id: text }, ["id"], true), terminal: true },
  { ...tool("inspect_preview", "Test browser preview", "Open a self-contained HTML file using its relative project path, or provide a loopback HTTP url. Runs up to 12 CSS-selector steps and can capture a screenshot. Reports HTTP errors before running steps.", { url: text, path, width: integer, height: integer, compare: { type: "boolean", description: "Compare viewport pixels before and after steps" }, screenshot: { type: "boolean" }, steps: { type: "array", maxItems: 12, items: browserStep } }, [], true), terminal: true },
);
projectTools.find(item => item.name === "run_command").terminal = true;

export const isProjectCommand = name => ["run_command", "run_project_check", "run_node_check"].includes(name);

export function canUseProjectTool(tool, access) {
  if (access === "off") return false;
  return tool.terminal ? access === "terminal" : !tool.approval || access !== "read";
}

export function projectAccess(agent) {
  const configured = agent.localAccess;
  if (["off", "read", "write", "terminal"].includes(configured)) return configured;
  return ({ prism: "write", builder: "write", reviewer: "read", qa: "read" })[agent.id] || "off";
}
