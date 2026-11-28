import { useId, useRef, useState } from "react";
import { maxQuestionAnswer } from "../lib/ask-user.mjs";

export function AskUserCard({ request, onAnswer }) {
  const titleId = useId();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState("");

  async function send(input) {
    if (!onAnswer || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try { await onAnswer(input); }
    catch (reason) { setError(reason.message || "The answer could not be sent. Try again."); }
    finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <section className="ask-user-card" aria-labelledby={titleId} aria-busy={busy}>
    <header className="ask-user-heading">
      <div className="ask-user-agent"><strong>{request.agentName || "Agent"}</strong><span>Waiting for your answer</span></div>
      <h3 id={titleId} dir="auto">{request.question}</h3>
    </header>
    <div className="ask-user-options">
      {request.options.map((option, index) => <button type="button" key={index} disabled={busy}
        className="ask-user-option" data-recommended={request.recommendedIndex === index}
        onClick={() => void send({ optionIndex: index })}>
        <span className="ask-user-option-title"><strong dir="auto">{option.label}</strong>
          {request.recommendedIndex === index && <small>Recommended</small>}</span>
        {option.description && <span className="ask-user-description" dir="auto">{option.description}</span>}
      </button>)}
    </div>
    <footer className="ask-user-footer">
      {custom ? <form className="ask-user-custom" onSubmit={event => {
        event.preventDefault();
        if (text.trim()) void send({ text: text.trim() });
      }}>
        <label>Your answer<textarea autoFocus dir="auto" rows={2} value={text} disabled={busy}
          onChange={event => setText(event.target.value)} maxLength={maxQuestionAnswer} /></label>
        <div>
          <button className="ask-user-type" type="button" disabled={busy} onClick={() => setCustom(false)}>Cancel</button>
          <button className="ask-user-send" type="submit" disabled={busy || !text.trim()}>Send answer</button>
        </div>
      </form> : <button type="button" className="ask-user-type" disabled={busy} onClick={() => setCustom(true)}>Type my own answer</button>}
      {busy && <small className="ask-user-description" role="status">Sending answer…</small>}
      {error && <p className="ask-user-error" role="alert">{error}</p>}
    </footer>
  </section>;
}
