import { realpathSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { parse } from "acorn";
import ts from "typescript";
import { Linter } from "eslint";

const js = /\.(?:js|mjs|cjs)$/i;
const supported = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

function parseJs(file, source) {
  const options = { ecmaVersion: "latest", locations: true, allowHashBang: true };
  if (/\.cjs$/i.test(file)) return parse(source, { ...options, sourceType: "commonjs" });
  return parse(source, { ...options, sourceType: "module" });
}

export function codeOutline(file, source) {
  if (!supported.test(file)) throw new Error("Choose a JavaScript or TypeScript source file.");
  const symbols = [];
  const add = (name, kind, line, exported) => symbols.push({ name, kind, line, exported });
  if (js.test(file)) {
    for (const stmt of parseJs(file, source).body) {
      const exported = stmt.type.startsWith("Export");
      const node = stmt.declaration ?? stmt;
      const line = node.loc.start.line;
      if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") {
        const name = node.id?.name ?? "default";
        add(name, node.type === "ClassDeclaration" ? "class" : "function", line, exported);
        if (node.type === "ClassDeclaration") for (const method of node.body.body.filter(m => m.type === "MethodDefinition")) {
          add(name + "." + source.slice(method.key.start, method.key.end), "method", method.loc.start.line, false);
        }
      } else if (node.type === "VariableDeclaration") {
        for (const decl of node.declarations) {
          const fn = ["FunctionExpression", "ArrowFunctionExpression"].includes(decl.init?.type);
          if (fn || exported) add(source.slice(decl.id.start, decl.id.end), fn ? "function" : node.kind, decl.loc.start.line, exported);
        }
      } else if (exported) {
        for (const item of stmt.specifiers ?? []) add(item.exported.name ?? item.exported.value, "export", item.loc.start.line, true);
        if (!stmt.specifiers?.length) add(stmt.source?.value ?? "default", "export", line, true);
      }
    }
  } else {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    for (const stmt of ast.statements) {
      const exported = Boolean(stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword));
      const record = (node, name, kind) => add(name, kind, ast.getLineAndCharacterOfPosition(node.getStart()).line + 1, exported);
      if (ts.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) if (exported || d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) record(d, d.name.getText(), "variable");
      } else if (stmt.name || exported || ts.isExportDeclaration(stmt) || ts.isExportAssignment(stmt)) {
        record(stmt, stmt.name?.getText() ?? stmt.exportClause?.getText() ?? "default", ts.SyntaxKind[stmt.kind]);
        if (ts.isClassDeclaration(stmt)) for (const m of stmt.members) if (ts.isMethodDeclaration(m)) record(m, m.name.getText(), "method");
      }
    }
  }
  return { file, symbols: symbols.slice(0, 300), truncated: symbols.length > 300 };
}

async function checkNode(file, root) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  delete env.NODE_OPTIONS;
  const filename = path.resolve(root, file);
  const args = ["--check", filename];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, windowsHide:true, timeout:6000, stdio:["ignore","ignore","pipe"] });
    let error = "";
    child.stderr.on("data", data => { if (error.length < 16000) error += data; });
    child.once("error", reject);
    child.once("close", code => resolve(code === 0 ? null : {file, line:Number(error.match(/:(\d+)\r?\n/)?.[1] ?? 1), message:error.match(/SyntaxError: ([^\r\n]+)/)?.[1] || "Node syntax check failed."}));
  });
}

export async function checkDiagnostics(files, root) {
  const diagnostics = [];
  const typed = [];
  const skipped = [];
  for (const { file, source } of files) {
    if (!supported.test(file)) { skipped.push(file); continue; }
    if (!js.test(file)) { typed.push(file); continue; }
    try {
      const syntaxError = await checkNode(file, root);
      if (syntaxError) { diagnostics.push(syntaxError); continue; }
      const linter = new Linter();
      const messages = linter.verify(source, { languageOptions: { ecmaVersion: "latest", sourceType: file.endsWith(".cjs") ? "commonjs" : "module" }, rules: { "no-unreachable": "error", "no-dupe-keys": "error", "no-constant-binary-expression": "error" } });
      for (const item of messages) diagnostics.push({ file, line: item.line, message: item.message });
    } catch (e) { diagnostics.push({ file, line: e.loc?.line ?? 1, message: e.message }); }
  }
  if (typed.length) {
    const configPath = path.join(root, "tsconfig.json");
    const roots = [root, path.dirname(ts.getDefaultLibFilePath({}))].map(p => realpathSync(p));
    const scopedRead = file => {
      if (!/\.(?:[cm]?[jt]sx?|json)$/i.test(file) || /(?:^|[/\\])(?:\.git|\.ssh|\.aws|\.env(?:\.[^/\\]*)?)(?:[/\\]|$)/i.test(file)) return undefined;
      let actual;
      try { actual = realpathSync(file); } catch { return undefined; }
      if (!roots.some(base => {
        const rel = path.relative(base, actual);
        return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep);
      })) return undefined;
      return ts.sys.readFile(actual);
    };
    let options = { target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve };
    if (ts.sys.fileExists(configPath)) {
      const config = ts.readConfigFile(configPath, scopedRead);
      if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, " "));
      options = ts.parseJsonConfigFileContent(config.config, { ...ts.sys, readFile: scopedRead, readDirectory: () => [] }, root).options;
    }
    options = { ...options, allowJs: true, noEmit: true };
    const host = ts.createCompilerHost(options);
    host.readFile = scopedRead;
    const program = ts.createProgram(typed.map(file => path.resolve(root, file)), options, host);
    for (const file of typed) {
      const unit = program.getSourceFile(path.resolve(root, file));
      for (const item of [...program.getSyntacticDiagnostics(unit), ...program.getSemanticDiagnostics(unit)]) {
        diagnostics.push({ file, line: unit.getLineAndCharacterOfPosition(item.start ?? 0).line + 1, message: ts.flattenDiagnosticMessageText(item.messageText, " ") });
      }
    }
  }
  return { checked: files.map(f => f.file).filter(f => !skipped.includes(f)), skipped, diagnostics: diagnostics.slice(0, 60), truncated: diagnostics.length > 60 };
}
