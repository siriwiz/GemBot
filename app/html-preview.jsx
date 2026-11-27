import { CodeCard, FencedCodeCard } from "./code-card";
import { createContext, isValidElement, useContext, useState } from "react";
import { Code2, Eye, FileText } from "lucide-react";
import { Button } from "./visuals";
import { StudioTheme } from "./studio-theme";

export const OpenHtmlCanvas = createContext(null);

const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export function HtmlPreview({ source, title = "HTML preview" }) {
  const theme = useContext(StudioTheme);
  const thumb = theme === "dark" ? "#564e6b" : "#cbc9d7";
  const scrollStyle = "<style>@media (forced-colors: none){:where(html, body, *){scrollbar-color:" + thumb + " transparent;scrollbar-width:thin}}</style>";
  const markup = source.replace(/^\s*<!doctype\s+html\b[^>]*>/i, "");
  return <iframe
    className="html-preview"
    title={title}
    sandbox="allow-scripts allow-forms"
    referrerPolicy="no-referrer"
    srcDoc={'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">' + scrollStyle + markup}
  />;
}

export function HtmlArtifact({ source, title = "HTML", onCanvas }) {
  const [preview, setPreview] = useState(false);
  return <section className="html-artifact pixel-card">
    <div className="html-artifact-bar">
      <strong><Code2 size={16} />{title}</strong>
      <div className="action-row">
        <Button onClick={() => setPreview(value => !value)} aria-expanded={preview}><Eye size={15} />{preview ? "Hide preview" : "Preview"}</Button>
        {onCanvas && <Button onClick={onCanvas}><FileText size={15} />Open preview</Button>}
      </div>
    </div>
    {preview && <HtmlPreview source={source} />}
    <details className="html-artifact-source"><summary>View source</summary><CodeCard source={source} language="html"/></details>
  </section>;
}

export function HtmlCodeBlock({ node, children, ...props }) {
  const openCanvas = useContext(OpenHtmlCanvas);
  if (openCanvas && isValidElement(children) && /^language-htm(l)?$/i.test(children.props.className || "") && typeof children.props.children === "string") {
    const source = children.props.children.replace(/\n$/, "");
    return <HtmlArtifact source={source} onCanvas={() => openCanvas(source)} />;
  }
  return <FencedCodeCard>{children}</FencedCodeCard>;
}