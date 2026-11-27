import { useMemo, useState } from "react";
import { diffLines } from "diff";
import { Columns2, GitCompareArrows, Rows3 } from "lucide-react";

function lines(text) {
  return text ? text.replace(/\r?\n$/, "").split(/\r?\n/) : [];
}

function calculate(before, after) {
  const parts = diffLines(before, after, { timeout: 180, maxEditLength: 3000, stripTrailingCr: true });
  const rows = [];
  let left = 1, right = 1, adds = 0, removes = 0;
  if (!parts) return { rows, tooLarge: true };
  for (const part of parts) {
    for (const text of lines(part.value)) {
      if (part.added) { adds++; rows.push({ text, newLine: right++, kind: "add" }); }
      else if (part.removed) { removes++; rows.push({ text, oldLine: left++, kind: "remove" }); }
      else rows.push({ text, oldLine: left++, newLine: right++, kind: "context" });
    }
  }
  return { rows, adds, removes };
}

function withContext(rows) {
  const visible = new Set();
  rows.forEach((row, index) => {
    if (row.kind !== "context") for (let i = Math.max(0, index - 3); i <= Math.min(rows.length - 1, index + 3); i++) visible.add(i);
  });
  const result = [];
  let skipped = 0;
  rows.forEach((row, index) => {
    if (!visible.has(index)) { skipped++; return; }
    if (skipped) { result.push({ skipped }); skipped = 0; }
    result.push(row);
  });
  if (skipped) result.push({ skipped });
  return result;
}

export function PatchPreview({ text, label = "Proposed patch" }) {
  return <div className="review-scroll patch-review" tabIndex={0} aria-label={label}>
    {String(text).split("\n").map((line, index) => {
      const kind = /^(diff |index |--- |\+\+\+ )/.test(line) ? "meta" : line.startsWith("@@") ? "hunk" :
        line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "context";
      return <div className={"review-patch-line review-" + kind} key={index}>{line || "\u00a0"}</div>;
    })}
  </div>;
}

export function ChangeReview({ before, after, label }) {
  const [view, setView] = useState("diff");
  const diff = useMemo(() => calculate(before, after), [before, after]);
  const rows = useMemo(() => withContext(diff.rows), [diff.rows]);
  const split = view === "split" || diff.tooLarge;
  return <section className="change-review" aria-label={label}>
    <header className="change-review-bar">
      <span className="change-review-label"><GitCompareArrows size={15} /> Line changes</span>
      {!diff.tooLarge && <span className="change-counts"><span title="Lines added">+{diff.adds}</span><span title="Lines removed">−{diff.removes}</span></span>}
      <div className="review-view-switch" role="group" aria-label="Diff layout">
        <button type="button" aria-pressed={!split} disabled={diff.tooLarge} onClick={() => setView("diff")}><Rows3 size={13} /> Unified</button>
        <button type="button" aria-pressed={split} onClick={() => setView("split")}><Columns2 size={13} /> Split</button>
      </div>
    </header>
    {diff.tooLarge && <p className="review-note">This edit is too large for a line diff. Compare the full versions below.</p>}
    {split ? <div className="review-split">
      <section><h4>Before</h4><pre tabIndex={0} aria-label="Before">{before || "(empty)"}</pre></section>
      <section><h4>After</h4><pre tabIndex={0} aria-label="After">{after || "(empty)"}</pre></section>
    </div> : rows.some(row => row.kind === "add" || row.kind === "remove") ? <div className="review-scroll review-lines" tabIndex={0} aria-label="Unified code changes">
      {rows.slice(0, 2200).map((row, index) => row.skipped ? <div key={index} className="review-skipped">{row.skipped} unchanged lines</div> :
        <div className={"review-line review-" + row.kind} key={index}><span>{row.oldLine}</span><span>{row.newLine}</span><b aria-hidden="true">{row.kind === "add" ? "+" : row.kind === "remove" ? "−" : " "}</b><code>{row.text}</code></div>)}
      {rows.length > 2200 && <div className="review-skipped">More changed lines below. Use Split to view the full text.</div>}
    </div> : <p className="review-note">{before === after ? "No text changes." : "Whitespace or line endings changed. Use Split to inspect the full text."}</p>}
  </section>;
}
