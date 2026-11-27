import { FencedCodeCard } from "./code-card";
import { memo } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { remarkAgentMentions } from "./mentions";
import remarkBackslashMath, { normalizeDisplayMath } from "../lib/remark-backslash-math.mjs";

const remarkPlugins = [remarkGfm, remarkMath, remarkBackslashMath];
const rehypePlugins = [[rehypeKatex, { maxExpand: 200, maxSize: 20 }]];

export const PrismMarkdown = memo(function PrismMarkdown({ children, components, mentionAgents }) {
  const plugins = mentionAgents ? [...remarkPlugins, [remarkAgentMentions, mentionAgents]] : remarkPlugins;
  return <ReactMarkdown remarkPlugins={plugins} rehypePlugins={rehypePlugins} components={{ pre:FencedCodeCard, table:({children})=><div className="chat-table-scroll" tabIndex={0} role="region" aria-label="Table"><table>{children}</table></div>, ...components }}>{normalizeDisplayMath(children)}</ReactMarkdown>;
});
