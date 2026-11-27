import { spawn } from "node:child_process";
import path from "node:path";

let active = false;

// Called only by the local, same-origin UI endpoint after a Choose folder click.
export async function chooseProjectFolder(initialPath, signal) {
  if (process.platform !== "win32") throw new Error("Enter a folder path on this computer instead.");
  if (active) throw new Error("A folder picker is already open.");
  if (initialPath !== undefined && (typeof initialPath !== "string" || initialPath.length > 1024)) throw new Error("Invalid initial folder.");
  active = true;
  try {
    const script = "$ErrorActionPreference='Stop'\n[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false)\n[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)\nAdd-Type -AssemblyName System.Windows.Forms\n" +
      "$settings=[Console]::In.ReadToEnd()|ConvertFrom-Json\n[System.Windows.Forms.Application]::EnableVisualStyles()\n" +
      "$owner=New-Object System.Windows.Forms.Form\n$owner.TopMost=$true\n$owner.ShowInTaskbar=$false\n" +
      "$picker=New-Object System.Windows.Forms.FolderBrowserDialog\n$picker.Description='Choose a workspace folder'\n" +
      "$picker.ShowNewFolderButton=$true\n$picker.SelectedPath=$settings.initialPath\n" +
      "try{if($picker.ShowDialog($owner)-eq [System.Windows.Forms.DialogResult]::OK){@{folder=$picker.SelectedPath}|ConvertTo-Json -Compress}else{@{canceled=$true}|ConvertTo-Json -Compress}}finally{$picker.Dispose();$owner.Dispose()}";
    return await new Promise((resolve, reject) => {
      const child = spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-Sta", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
        { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]) });
      let output = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", chunk => { output += chunk; if (output.length > 16000) child.kill(); });
      child.stdin.on("error", () => {});
      child.once("error", () => reject(new Error("The folder picker was closed. Try again or enter a path.")));
      child.once("close", code => {
        try { if (code !== 0) throw new Error(); resolve(JSON.parse(output)); }
        catch { reject(new Error("Could not open the folder picker. Enter a path instead.")); }
      });
      child.stdin.end(JSON.stringify({ initialPath: initialPath || "" }));
    });
  } finally { active = false; }
}
