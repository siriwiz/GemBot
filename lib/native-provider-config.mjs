export const nativeSetup = {
  zcode: { name: "ZCode", runtime: "ZCode Desktop", install: "https://zcode.z.ai/" },
  opencode: { name: "OpenCode Desktop", runtime: "OpenCode Desktop 2.x", install: "https://opencode.ai/download" },
  "claude-code": { name: "Claude Code", runtime: "Claude Code CLI", install: "https://code.claude.com/docs/en/setup" },
  chatgpt: { name: "ChatGPT", runtime: "Codex CLI", install: "https://learn.chatgpt.com/docs/codex/cli" },
  antigravity: { name: "Google AI", runtime: "Antigravity CLI", install: "https://antigravity.google/docs/install/" },
  "grok-build": { name: "Grok", runtime: "Grok Build CLI", install: "https://docs.x.ai/build/overview", loginCommand: "grok login" },
  copilot: { name: "GitHub Copilot", runtime: "Copilot CLI", install: "https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli", loginCommand: "copilot login" },
};

export const nativeProvider = id => Object.hasOwn(nativeSetup, id);
