---
name: build-verify
description: Verify a code change, local build, or preview before delivery. Use when the user asks to test a fix, confirm that a feature works, or check a build.
---

# Build verification

1. Read the project instructions and scripts to find its normal checks and launch commands.
2. Exercise the change through the entry point the user will use. Run focused checks first and broader checks if the change affects shared behavior.
3. Reuse a healthy preview when possible. When starting a temporary preview, use the documented command, verify it is ready, and stop only the process you started.
4. Report which checks ran, what happened, and anything that still needs verification. Include the path if you produced a requested artifact.
