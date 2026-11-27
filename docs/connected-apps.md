# Connected apps

Open **Settings → Tools & integrations → Connected apps**.

| App | Actions |
| --- | --- |
| Gmail | Search and read messages; optionally create drafts |
| Google Drive | Search files and read text or export Docs/Sheets/Slides |
| Google Calendar | List calendars and read date-bounded events |
| Notion | Search shared pages; read page properties and blocks |
| GitHub | List repositories, read files, list issues and pull requests |

Use Agent profile → Connectors to assign accounts. Reads use connected access without repeated approvals. Draft creation follows the existing workspace approval policy. Access to each action depends on the account scope and the workspace approval policy.

## Account setup

Choose an app and register the exact Redirect URI shown in its connection dialog. Preview uses http://127.0.0.1:3213/api/apps/callback; web uses its own port. Sign-in flows expire after ten minutes and are consumed once.

Google Desktop: enable the Gmail, Drive, and Calendar APIs and add your Google account under Test users while the consent screen is in Testing. In GemBot, choose **Connect Google → OAuth setup → Google OAuth JSON** and import the Desktop app client JSON once. Choose services, then select **Continue with Google** to authorize them together in your browser. Gmail draft access is optional. Desktop sign-in uses an automatically allocated local callback port. Existing Web application clients can use the callback URI displayed in each service's connection dialog.

Notion: create an OAuth integration and select shared pages during authorization. Alternatively, supply an internal connection/personal token and share pages with that connection.

GitHub: use an OAuth app or fine-grained personal access token. OAuth requests read:user for public resources. Use a token with repository selection and Contents/Issues/Pull requests read access for private repositories.

Test connection checks the current stored account. Disconnect removes it from GemBot; revoke authorization in the provider settings if you want to invalidate the provider grant too.

## Desktop release with a Cloudflare Google OAuth Worker

GemBot can bundle the Worker origin instead of a desktop OAuth credential. The Worker performs the Google token exchange over HTTPS. The desktop receives tokens after it proves it started the sign-in, then stores them in Windows DPAPI. Gmail, Drive and Calendar API requests are made by GemBot after connection.

1. In Cloudflare, open **Workers & Pages → gembot-auth → Edit code**. Replace the Hello World source with `cloudflare/google-auth-worker.mjs` and deploy.
2. In the Google Cloud project, create a **Web application** OAuth client for GemBot's agent features. Leave JavaScript origins empty. Register exactly `https://your-worker.example/oauth/google/callback`. Keep Google OAuth in Testing with your account as a test user while validating the connection.
3. In **gembot-auth → Settings → Variables and Secrets**, add `GEMBOT_BROKER_ORIGIN` (Text, `https://your-worker.example`), `GOOGLE_CLIENT_ID` (Text), `GOOGLE_CLIENT_SECRET` (Secret), and `GEMBOT_BROKER_KEY` (Secret). Generate the key once with `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`. Keep both secret values out of source files and chat.
4. Deploy the saved revision. Open `/health` on the Worker URL and check for `{"ready":true}`. In a fresh GemBot profile, use **Connect Google** with the test account and try a read from each approved service.
5. For the Windows build, set `GEMBOT_GOOGLE_OAUTH_BROKER_URL` to the Worker origin without a path, then run `npm run desktop:build`. The broker URL takes priority over any legacy Desktop OAuth build input. Confirm the packaged resource contains only `brokerUrl`.

`workers.dev` is the test endpoint. Set up the verified public domain and Google OAuth scope review before general distribution.

## Desktop release with built-in Google sign-in

Set `GEMBOT_GOOGLE_DESKTOP_OAUTH_FILE` to the product's Google Cloud **Desktop app** client JSON outside the checkout before running `npm run desktop:build`. Electron loads the staged client on launch. Users click **Connect Google** in Connected apps and grant access in their system browser. The installed app uses a public desktop client with PKCE. User access and refresh tokens stay in the Windows credential store. Google Cloud publishing and verification apply to the OAuth project and its scopes.

## Storage and verification

Tokens and client secrets are Windows DPAPI encrypted under the current Windows account in the Prism Agent Studio app-connections directory in LOCALAPPDATA. Exported workspace connectors contain account references and tool metadata, not access tokens. Expiring OAuth tokens with refresh tokens refresh automatically.

Verified: 74 regression/runtime tests, mock OAuth state/exchanges, refresh concurrency, actual DPAPI across processes, draft MIME, disconnect, app tool dispatch in Preview, isolated white/black/narrow UI. No real account sign-in or real app data was used. Live account access still needs verification after setup. Preview only; no production build or restart.

References: [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Gmail drafts](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/create), [Notion authorization](https://developers.notion.com/guides/authorization/overview), [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).
