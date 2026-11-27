const googleAuthorization = "https://accounts.google.com/o/oauth2/v2/auth";
const googleToken = "https://oauth2.googleapis.com/token";
const callbackPath = "/oauth/google/callback";
const serviceScopes = {
  gmail: ["gmail.readonly"],
  drive: ["drive.readonly", "drive.file", "spreadsheets.readonly", "documents.readonly"],
  calendar: ["calendar.readonly", "calendar.events"],
};
const encode = new TextEncoder();
const decode = new TextDecoder();
const opaque = /^[A-Za-z0-9_-]{43,128}$/;
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

class RequestError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(body, status = 200) {
  return Response.json(body, { status, headers });
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64url(text) {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), character => character.charCodeAt(0));
}

function randomString() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function digest(text) {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encode.encode(text))));
}

async function cipher(env, label, mode, value) {
  const key = await crypto.subtle.importKey("raw", fromBase64url(env.GEMBOT_BROKER_KEY), "AES-GCM", false, [mode]);
  const iv = mode === "encrypt" ? crypto.getRandomValues(new Uint8Array(12)) : value.subarray(0, 12);
  const params = { name: "AES-GCM", iv, additionalData: encode.encode(label + "|" + env.GEMBOT_BROKER_ORIGIN + "|" + env.GOOGLE_CLIENT_ID) };
  if (mode === "decrypt") return crypto.subtle.decrypt(params, key, value.subarray(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(params, key, value));
  const result = new Uint8Array(iv.length + encrypted.length);
  result.set(iv);
  result.set(encrypted, iv.length);
  return result;
}

async function seal(env, label, value) {
  return base64url(await cipher(env, label, "encrypt", encode.encode(JSON.stringify(value))));
}

async function unseal(env, label, text, now) {
  try {
    if (typeof text !== "string" || !/^[A-Za-z0-9_-]{40,8192}$/.test(text)) throw new Error();
    const value = JSON.parse(decode.decode(await cipher(env, label, "decrypt", fromBase64url(text))));
    if (now !== undefined && (!Number.isFinite(value.expiresAt) || value.expiresAt <= now)) throw new Error();
    return value;
  } catch {
    throw new RequestError("Google sign-in expired or could not be verified. Connect again.");
  }
}

function configured(env, origin) {
  return env.GEMBOT_BROKER_ORIGIN === origin && origin.startsWith("https://") &&
    typeof env.GOOGLE_CLIENT_ID === "string" && /^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(env.GOOGLE_CLIENT_ID) &&
    typeof env.GOOGLE_CLIENT_SECRET === "string" && Boolean(env.GOOGLE_CLIENT_SECRET.trim()) &&
    typeof env.GEMBOT_BROKER_KEY === "string" && /^[A-Za-z0-9_-]{43}$/.test(env.GEMBOT_BROKER_KEY);
}

async function readInput(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new RequestError("Expected JSON.", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("Expected JSON.");
  let text = "";
  let size = 0;
  const decoder = new TextDecoder();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 12_000) throw new RequestError("Request is too large.", 413);
      text += decoder.decode(chunk.value, { stream: true });
    }
    const result = JSON.parse(text + decoder.decode());
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError("Expected JSON.");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function loopback(value) {
  if (typeof value !== "string" || !/^http:\/\/127\.0\.0\.1:[0-9]{4,5}\/?$/.test(value)) {
    throw new RequestError("Use the Google connect button in GemBot Desktop.");
  }
  try {
    const url = new URL(value);
    if (Number(url.port) >= 1024) return url;
  } catch {}
  throw new RequestError("Invalid local callback.");
}

function redirect(url) {
  return new Response(null, { status: 303, headers: { ...headers, Location: url.href } });
}

async function begin(request, env, now) {
  const input = await readInput(request);
  if (typeof input.state !== "string" || !opaque.test(input.state) ||
      typeof input.challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.challenge)) {
    throw new RequestError("Invalid GemBot sign-in request.");
  }
  const local = loopback(input.redirectUri);
  const requested = Array.isArray(input.services) ? input.services : [];
  const services = Object.keys(serviceScopes).filter(service => requested.includes(service));
  if (!services.length) throw new RequestError("Choose at least one Google service.");
  const access = services.flatMap(service => serviceScopes[service]);
  if (services.includes("gmail") && input.draftAccess !== false) access.push("gmail.compose");
  const scopes = ["openid", "email", ...access.map(scope => "https://www.googleapis.com/auth/" + scope)];
  const verifier = randomString();
  const state = await seal(env, "state", {
    appState: input.state,
    challenge: input.challenge,
    local: local.href,
    verifier,
    expiresAt: now + 600_000,
  });
  const url = new URL(googleAuthorization);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GEMBOT_BROKER_ORIGIN + callbackPath,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: scopes.join(" "),
    state,
    code_challenge: await digest(verifier),
    code_challenge_method: "S256",
  }).toString();
  return json({ url: url.href });
}

async function callback(url, env, now) {
  const flow = await unseal(env, "state", url.searchParams.get("state"), now);
  const next = loopback(flow.local);
  next.searchParams.set("state", flow.appState);
  const code = url.searchParams.get("code");
  if (url.searchParams.has("error") || !code || code.length > 2048) {
    next.searchParams.set("error", "access_denied");
    return redirect(next);
  }
  next.searchParams.set("ticket", await seal(env, "ticket", {
    code, verifier: flow.verifier, challenge: flow.challenge, expiresAt: now + 120_000,
  }));
  return redirect(next);
}

async function exchange(fetcher, env, fields) {
  const response = await fetcher(googleToken, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...fields, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET.trim() }),
    // Workers support manual redirects. Never resend the OAuth form to a redirect target.
    redirect: "manual",
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    throw new RequestError("Google returned an unexpected token redirect. Try again.", 502, "google_token_exchange_failed");
  }
  if (!response.ok) {
    const rejection = await response.json().catch(() => null);
    if (rejection?.error === "invalid_client" || rejection?.error === "unauthorized_client") {
      throw new RequestError("Google rejected the OAuth client. Check the Web client's credentials in Cloudflare.", 502, "google_client_rejected");
    }
    if (rejection?.error === "redirect_uri_mismatch") {
      throw new RequestError("Google rejected the callback address. Check the Authorized redirect URI.", 502, "google_redirect_mismatch");
    }
    if (rejection?.error === "invalid_grant") {
      throw new RequestError("Google declined the authorization grant. Start a fresh sign-in.", 401, "google_grant_rejected");
    }
    throw new RequestError("Google could not complete the token exchange. Try again.", 502, "google_token_exchange_failed");
  }
  const token = await response.json();
  if (typeof token.access_token !== "string" || !token.access_token || !Number.isFinite(token.expires_in)) {
    throw new RequestError("Google did not return a usable token.", 502);
  }
  const refreshToken = typeof token.refresh_token === "string" && token.refresh_token
    ? await seal(env, "refresh", { value: token.refresh_token }) : undefined;
  return json({
    access_token: token.access_token,
    expires_in: token.expires_in,
    scope: typeof token.scope === "string" ? token.scope : "",
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
  });
}

export function createGoogleAuthWorker(fetcher = globalThis.fetch, clock = Date.now) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const route = request.method + " " + url.pathname;
      if (route === "GET /health") {
        const ready = configured(env, url.origin);
        return json({ ready }, ready ? 200 : 503);
      }
      if (!["POST /oauth/google/start", "GET " + callbackPath, "POST /oauth/google/redeem", "POST /oauth/google/refresh"].includes(route)) {
        return json({ error: "Not found." }, 404);
      }
      if (!configured(env, url.origin)) return json({ error: "Google Connect is not configured." }, 503);
      const now = clock();
      try {
        if (route === "POST /oauth/google/start") return await begin(request, env, now);
        if (route === "GET " + callbackPath) return await callback(url, env, now);
        const input = await readInput(request);
        if (route === "POST /oauth/google/redeem") {
          const ticket = await unseal(env, "ticket", input.ticket, now);
          if (typeof input.verifier !== "string" || !opaque.test(input.verifier) || await digest(input.verifier) !== ticket.challenge) {
            throw new RequestError("This sign-in belongs to another GemBot window.", 403);
          }
          return await exchange(fetcher, env, {
            grant_type: "authorization_code",
            code: ticket.code,
            code_verifier: ticket.verifier,
            redirect_uri: env.GEMBOT_BROKER_ORIGIN + callbackPath,
          });
        }
        const refresh = await unseal(env, "refresh", input.refreshToken);
        return await exchange(fetcher, env, { grant_type: "refresh_token", refresh_token: refresh.value });
      } catch (error) {
        if (error instanceof RequestError) return json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status);
        return json({ error: "Google Connect is temporarily unavailable." }, 502);
      }
    },
  };
}

export default createGoogleAuthWorker();
