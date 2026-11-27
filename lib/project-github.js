import path from "node:path";
import { stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const repoName = /^[a-z\d_.-]{1,100}\/[a-z\d_.-]{1,100}$/i;
const branchName = /^(?![.-])[a-z\d_./-]{1,160}$/i;

async function cli() {
  const executable = process.platform === "win32" ? "gh.exe" : "gh";
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    if (!path.isAbsolute(directory)) continue;
    const file = path.join(directory, executable);
    if ((await stat(file).catch(() => null))?.isFile()) return file;
  }
  throw new Error("Install GitHub CLI and authenticate it with gh auth login.");
}

export function prDetails(args) {
  if (!repoName.test(args.repo || "") || !branchName.test(args.head || "") || !branchName.test(args.base || "") ||
    args.head.includes("..") || args.base.includes("..") || args.head === args.base ||
    typeof args.title !== "string" || !args.title.trim() || args.title.length > 160 ||
    typeof args.body !== "string" || args.body.length > 8000) throw new Error("Provide the GitHub repository, distinct head and base branches, a title and a description.");
  return { repo: args.repo, head: args.head, base: args.base, title: args.title, body: args.body };
}

async function github(root, command, signal) {
  const options = { cwd: root, signal, windowsHide: true, timeout: 20000, maxBuffer: 750000, env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } };
  try {
    return (await run(await cli(), command, options)).stdout.trim();
  } catch (error) {
    signal.throwIfAborted();
    throw new Error((error.stderr || error.message).trim().slice(0, 1200));
  }
}

export async function createDraftPr(root, args, signal) {
  const result = await github(root, ["pr", "create", "--repo", args.repo, "--head", args.head, "--base", args.base, "--title", args.title, "--body", args.body, "--draft"], signal);
  return { url: result, draft: true };
}

export async function pullRequestChecks(root, args, signal) {
  if (!repoName.test(args.repo || "") || !Number.isSafeInteger(args.number) || args.number < 1) throw new Error("Provide owner/repo and a pull request number.");
  const url = "repos/" + args.repo + "/pulls/" + args.number;
  const fields = JSON.parse(await github(root, ["api", url], signal));
  const sha = fields.head?.sha;
  if (!/^[a-f\d]{40,64}$/i.test(sha || "")) throw new Error("GitHub did not return the PR commit.");
  const checks = JSON.parse(await github(root, ["api", "repos/" + args.repo + "/commits/" + sha + "/check-runs?per_page=30"], signal));
  return { url: fields.html_url, sha, total: checks.total_count, checks: checks.check_runs?.map(run => ({
    name: run.name, status: run.status, conclusion: run.conclusion, url: run.html_url, detailsUrl: run.details_url,
    summary: run.output?.summary?.slice(0, 600),
  })) || [] };
}

