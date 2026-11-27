export const missionRoles = ["builder", "reviewer", "qa"];

export function csvPlan(goal) {
  return validatePlan([
    { id: "build", title: "Build HTML report", role: "builder", dependsOn: [], prompt: goal },
    { id: "baseline", title: "Calculate source totals", role: "qa", dependsOn: [], prompt: "Independently calculate the totals in the CSV." },
    { id: "verify", title: "Verify report against CSV", role: "qa", dependsOn: ["build", "baseline"], prompt: "Check the report values, row count, and source version." },
    { id: "deliver", title: "Publish verified files", role: "builder", dependsOn: ["verify"], prompt: "Save the report and verification record to the mission output folder." },
  ]);
}

export function validatePlan(raw) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 10) throw new Error("A mission needs 2–10 tasks.");
  const tasks = raw.map(task => {
    if (typeof task?.id !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/.test(task.id) ||
        !missionRoles.includes(task.role) || typeof task.title !== "string" || !task.title.trim() ||
        typeof task.prompt !== "string" || !task.prompt.trim() || !Array.isArray(task.dependsOn)) throw new Error("A task has invalid fields.");
    return { id: task.id, role: task.role, title: task.title.trim().slice(0, 100), prompt: task.prompt.trim().slice(0, 4000), dependsOn: [...new Set(task.dependsOn)], status: "pending", attempts: 0 };
  });
  const ids = new Set(tasks.map(task => task.id));
  if (ids.size !== tasks.length || tasks.some(task => task.dependsOn.some(id => !ids.has(id) || id === task.id))) throw new Error("The plan has duplicate tasks or invalid dependencies.");
  const done = new Set();
  while (done.size < tasks.length) {
    const ready = tasks.filter(task => !done.has(task.id) && task.dependsOn.every(id => done.has(id)));
    if (!ready.length) throw new Error("The plan has a dependency cycle.");
    for (const task of ready) done.add(task.id);
  }
  if (!tasks.some(task => task.role === "builder") || !tasks.some(task => task.role === "qa")) throw new Error("Include both Builder and QA in the plan.");
  return tasks;
}

export function modelPlan(text) {
  try {
    return validatePlan(JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, "")).tasks);
  } catch (error) {
    throw new Error("Could not build a valid plan. " + error.message);
  }
}

