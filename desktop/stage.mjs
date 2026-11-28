import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { googleBrokerOrigin } from "../lib/google-broker-url.mjs";

const dist = process.env.PRISM_BUILD_DIR || ".next";
const googleClientTarget = path.join(dist, "standalone", "gembot-google-desktop.json");
const googleClientSource = process.env.GEMBOT_GOOGLE_DESKTOP_OAUTH_FILE;
const brokerUrl = process.env.GEMBOT_GOOGLE_OAUTH_BROKER_URL;
let googleClient;
if (brokerUrl) {
  googleClient = { brokerUrl: googleBrokerOrigin(brokerUrl) };
} else if (googleClientSource) {
  try {
    const { installed } = JSON.parse(await readFile(googleClientSource, "utf8"));
    if (typeof installed?.client_id !== "string" || installed.client_id.length > 500 ||
        !/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(installed.client_id) ||
        typeof installed.client_secret !== "string" || !/^[a-z0-9_-]{1,1000}$/i.test(installed.client_secret)) throw new Error();
    googleClient = { installed: { client_id: installed.client_id, client_secret: installed.client_secret } };
  } catch {
    throw new Error("Set GEMBOT_GOOGLE_DESKTOP_OAUTH_FILE to the Desktop app OAuth JSON from Google Cloud.");
  }
}

await mkdir(path.join(dist, "standalone", dist), { recursive: true });
await cp(path.join(dist, "static"), path.join(dist, "standalone", dist, "static"), { recursive: true, force: true });
if (existsSync("public")) await cp("public", path.join(dist, "standalone/public"), { recursive: true, force: true });
await cp("skills", path.join(dist, "standalone", "skills"), { recursive: true, force: true });
if (googleClient) await writeFile(googleClientTarget, JSON.stringify(googleClient), { mode: 0o600 });
else await rm(googleClientTarget, { force: true });
