const phases = new Set(["waiting", "thinking", "tools", "answering", "finalizing", "approval", "question", "learning"]);
export function activityPhase(value) {
  if (phases.has(value)) return value;
  const tail = String(value || "").split(" · ").at(-1)?.trim();
  return phases.has(tail) ? tail : "tools";
}
export const activityLabel = value => ({waiting:"Preparing",thinking:"Thinking",tools:"Using tools",answering:"Responding",finalizing:"Finishing",approval:"Awaiting approval",question:"Waiting for you",learning:"Saving memory"})[activityPhase(value)];
