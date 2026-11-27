export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.PRISM_REMOTE !== "1") {
    const { scheduleMissionRecovery } = await import("./lib/mission-bootstrap.mjs");
    scheduleMissionRecovery();
  }
}

