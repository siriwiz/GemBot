import "@fontsource-variable/inter";
import "@fontsource/noto-sans-thai/400.css";
import "@fontsource/noto-sans-thai/600.css";
import "katex/dist/katex.min.css";
import "./globals.css";
import "./app-connections.css";
import "./studio.css";
import "./controls.css";
import "./workspace.css";
import "./workspace-dock.css";
import "@xyflow/react/dist/style.css";
import "./insights.css";
import "./review.css";
import "./memory-library.css";
import "./run-center.css";
import "./approval-rules.css";
import "./pearl-theme.css";
import "./new-chat.css";
import "./chat-evidence.css";

export const metadata = {
  title: "GemBot",
  description: "Your personal workspace for AI agents, models and tools.",
  icons: {icon: [{url: "/favicon.ico?v=3.9.25", sizes: "any"}, {url: "/gembot-icon.svg?v=3.9.25", type: "image/svg+xml"}], apple: "/apple-touch-icon.png?v=3.9.25"},
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
import "./agent-activity.css";

import "./settings-hub.css";

import "./workspace-refresh.css";

import "./chat-refresh.css";

import "./workspace-pages.css";

import "./pixel-chart.css";

import "./agent-surfaces.css";

import "./desktop-titlebar.css";

import "./plan-workspace.css";

import "./agent-appearance.css";

import "./document-preview.css";

import "./gembot-workspace.css";
import "./drive-design.css";
import "./workspace-inline.css";
import "./code-card.css";
import "./activity-plans.css";
import "./workroom.css";
import "./chat-builtins.css";
import "./settings-frame.css";
import "./live-response-status.css";
import "./activity-timeline.css";
