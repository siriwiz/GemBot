import { readFile } from "node:fs/promises";
import { parse } from "acorn";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const source = await readFile(new URL("../lib/folder-picker.mjs", import.meta.url), "utf8");
const ast = parse(source, { ecmaVersion: "latest", sourceType: "module" });
let script;
function literal(node) {
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  assert.equal(node.type, "BinaryExpression"); assert.equal(node.operator, "+");
  return literal(node.left) + literal(node.right);
}
function walk(node) {
  if (!node || typeof node !== "object") return;
  if (node.type === "VariableDeclarator" && node.id.name === "script") script = literal(node.init);
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === "object") walk(value);
}
walk(ast);
assert.ok(script);
// Parse only: this check never opens a native dialog.
const check = "$tokens=$null;$errors=$null;[void][System.Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(),[ref]$tokens,[ref]$errors);if($errors.Count){exit 1}";
const child = spawn("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(check, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
child.stdin.end(script);
assert.equal(await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); }), 0);
const endpoint = "http://127.0.0.1:3213/api/agent";
const body = JSON.stringify({ action: "local_work", operation: "choose_folder", folder: "x".repeat(1025) });
const invalid = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3213", "Sec-Fetch-Site": "same-origin" }, body });
assert.equal(invalid.status, 400);
assert.match((await invalid.json()).error, /Invalid initial folder/);
const cross = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://other.invalid", "Sec-Fetch-Site": "cross-site" }, body });
assert.equal(cross.status, 403);
console.log("PASS: native picker script parsed; invalid input and cross-site requests rejected without opening a dialog.");
