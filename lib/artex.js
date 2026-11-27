import { readLimit, serviceFetch } from "./server-tools";

const taskId = value => {
  const id = String(value || "");
  if (!/^[1-9]\d{0,14}$/.test(id)) throw new Error("Choose a valid ARTEX task ID.");
  return id;
};

function targets(input) {
  const values = Array.isArray(input) ? input : [input];
  return [...new Set(values.map(value => {
    const host = String(value || "").trim().toLowerCase();
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) throw new Error("Enter an exact host name or IPv4 address.");
    return host;
  }))].slice(0, 25);
}

export async function artexAction(body, signal) {
  const origin = new URL(process.env.PRISM_ARTEX_ORIGIN || "http://127.0.0.1:8787");
  const headers = { Accept: "application/json", "Content-Type": "application/json" };
  if (typeof body.session === "string" && body.session) headers.Authorization = "Bearer " + body.session;
  async function request(path, data) {
    let response;
    try {
      response = await serviceFetch(new URL("/api" + path, origin), {
        method: data ? "POST" : "GET", body: data ? JSON.stringify(data) : undefined, signal, headers,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new Error("ARTEX is unavailable. Start the local ARTEX server and retry.");
    }
    const text = await readLimit(response, 8_000_000);
    let result;
    try { result = JSON.parse(text); } catch { throw new Error("ARTEX returned a non-JSON response (" + response.status + ")."); }
    if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "ARTEX returned HTTP " + response.status + ".");
    return result;
  }
  switch (body.operation) {
    case "health": return request("/health");
    case "login":
      return request("/auth/login", { username: String(body.username || "").slice(0, 128), password: String(body.password || "").slice(0, 1024) });
    case "tasks": return request("/tasks");
    case "detail": {
      const id = taskId(body.id);
      const endpoints = { task: "/tasks/" + id, scope: "/tasks/" + id + "/scope", graph: "/exploration/graph?task=" + id, activity: "/exploration/activity?limit=35&task=" + id, findings: "/exploration/findings?task=" + id, assets: "/tasks/" + id + "/asset-refs" };
      const results = await Promise.allSettled(Object.entries(endpoints).map(async ([key, path]) => [key, await request(path)]));
      if (results[0].status === "rejected") throw results[0].reason;
      return { ...Object.fromEntries(results.filter(result => result.status === "fulfilled").map(result => result.value)), unavailable: Object.keys(endpoints).filter((_, index) => results[index].status === "rejected") };
    }
    case "traffic": {
      const [host] = targets(body.host);
      return request("/traffic?page=1&size=30&host=" + encodeURIComponent(host));
    }
    case "exchange": {
      const id = String(body.id || "");
      if (!/^[\w.-]{1,128}$/.test(id)) throw new Error("Choose a traffic exchange.");
      return request("/traffic/exchange?id=" + encodeURIComponent(id));
    }
    case "worker": {
      const id = taskId(body.id);
      const intent = String(body.intent || "");
      if (!/^[\w.:-]{1,128}$/.test(intent)) throw new Error("Choose a worker intent.");
      return request("/exploration/activity/history?task=" + id + "&limit=40&session=" + encodeURIComponent("intent:" + intent));
    }
    default: throw new Error("Unknown ARTEX action.");
  }
}