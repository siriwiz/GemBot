import "./stage.mjs";

const remote = process.env.PRISM_REMOTE === "1";
if (remote && !process.env.PRISM_ACCESS_TOKEN) throw new Error("Set PRISM_ACCESS_TOKEN before starting a remote workspace.");
process.env.HOSTNAME = remote ? process.env.PRISM_BIND_HOST || "127.0.0.1" : "127.0.0.1";
process.env.PORT ||= "3210";
process.env.NEXT_TELEMETRY_DISABLED ||= "1";
await import("../.next/standalone/server.js");