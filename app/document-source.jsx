import { useMemo, useRef, useState } from "react";
import { highlightCode } from "../lib/code-highlight.mjs";
import { CodeCard } from "./code-card";

export function SvgPreview({ source, title }) {
  // The browser's image context treats SVG as an image and disables scripts.
  const image = useMemo(() => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source.toWellFormed()), [source]);
  const [failedImage, setFailedImage] = useState(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  return <>
    <div className="document-svg-stage">
      {source.trim() && failedImage !== image ?
        <img src={image} alt={title} onError={() => setFailedImage(image)} /> :
        <p role="status">{source.trim() ? "This SVG could not be rendered." : "This SVG is empty."}</p>}
    </div>
    <details className="document-svg-source" onToggle={event => {
      if (event.target === event.currentTarget) setSourceOpen(event.currentTarget.open);
    }}>
      <summary>SVG source</summary>
      {sourceOpen && <CodeCard source={source} language="svg" />}
    </details>
  </>;
}

export function DocumentSourceEditor({ inputRef, value, syntax, ...props }) {
  const code = useRef(null);
  const html = useMemo(() => value.length <= 75_000 ? highlightCode(value, syntax) : null, [value, syntax]);
  return <div className="syntax-editor" data-highlighted={html !== null}>
    {html !== null && <pre aria-hidden="true"><code ref={code} dangerouslySetInnerHTML={{ __html: html + "\n" }} /></pre>}
    <textarea {...props} ref={inputRef} value={value} wrap={html === null ? undefined : "off"} onScroll={event => {
      if (code.current) {
        const { scrollLeft, scrollTop } = event.currentTarget;
        code.current.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
      }
    }} />
  </div>;
}
